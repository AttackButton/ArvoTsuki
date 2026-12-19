import { t } from '../i18n'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { Selection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { validTableSize } from '../shared/table'
import { plainTable } from './copy-table'
import { minimumColumnWidth } from './table-display-widths'
import { selectedAxis, sequence, tablePick, type tableArea } from './table-ranges'
import type { TableAxis, TableReference } from './table-structure'

export type TableArea = ReturnType<typeof tableArea> & {
  /** Source column indices for each row of a left-packed copy. */
  packed?: Map<number, number[]>
}

function commit(view: EditorView, tr: Transaction) {
  if (!tr.docChanged) return
  view.dispatch(closeHistory(tr).scrollIntoView())
  view.dispatch(closeHistory(view.state.tr))
}

function enter(tr: Transaction, tablePos: number, row: number, column: number) {
  const map = TableMap.get(tr.doc.nodeAt(tablePos)!)
  const offset = map.map[Math.min(row, map.height - 1) * map.width + Math.min(column, map.width - 1)]
  tr.setMeta(tablePick, null).setSelection(Selection.near(tr.doc.resolve(tablePos + 2 + offset)))
}

export function deleteIndices(state: EditorState, ref: TableReference, axis: TableAxis) {
  const picked = tablePick.getState(state)
  const indices = picked?.axis === 'table' ? undefined : selectedAxis(state, ref.tablePos, axis)
  return indices?.includes(ref[axis]) ? indices : [ref[axis]]
}

export function hasValue(cell: PMNode) {
  if (cell.textContent.trim()) return true
  let value = false
  cell.descendants(node => {
    if (node.isText || node.type.name === 'hardBreak') return false
    if (node.isAtom || node.type.name === 'taskItem' || typeof node.attrs.taskChecked === 'boolean' || node.type.spec.tableRole) value = true
    return !value
  })
  return value
}

export function tableHasContent(table: PMNode) {
  return table.content.content.some(row => row.content.content.some(hasValue))
}

// Project the surviving slots in one pass. Removing rows one by one can
// lose a later vertical merge when an earlier merge also spans columns.
export function removeTableAxes(tr: Transaction, tablePos: number, axis: TableAxis, indices: Set<number>) {
  const table = tr.doc.nodeAt(tablePos)!
  const map = TableMap.get(table)
  const rows = sequence(map.height).filter(i => axis !== 'row' || !indices.has(i))
  const columns = sequence(map.width).filter(i => axis !== 'column' || !indices.has(i))
  const remaining = copiedGrid({ table, map, rows, columns, cells: new Set(map.map) }, true, false, rows.length, columns.length)
  if (!remaining || TableMap.get(remaining).problems) return false
  tr.replaceWith(tablePos + 1, tablePos + table.nodeSize - 1, remaining.content)
  return true
}

export function tableDeletion(state: EditorState, ref: TableReference, axis?: TableAxis) {
  const { tablePos } = ref
  const table = state.doc.nodeAt(tablePos)!
  const map = TableMap.get(table)
  const ids = axis ? deleteIndices(state, ref, axis) : []
  const limit = axis === 'row' ? map.height : map.width
  const title = !axis ? t('Excluir tabela') : axis === 'row'
    ? ids.length === 1 ? t('Excluir linha') : t('Excluir {0} linhas', ids.length)
    : ids.length === 1 ? t('Excluir coluna') : t('Excluir {0} colunas', ids.length)
  const affected = new Set<number>()
  const indices = new Set(ids)
  map.map.forEach((offset, i) => {
    const index = axis === 'row' ? Math.floor(i / map.width) : i % map.width
    if (!axis || indices.has(index)) affected.add(offset)
  })
  const filled = [...affected].filter(offset => hasValue(table.nodeAt(offset)!)).length
  return { title, filled, count: axis ? ids.length : 1, disabled: !!axis && ids.length >= limit, run(view: EditorView) {
    if (view.isDestroyed || !view.editable || view.state.doc !== state.doc || axis && ids.length >= limit) return
    const tr = view.state.tr
    if (!axis) tr.delete(tablePos, tablePos + table.nodeSize)
    else {
      if (!removeTableAxes(tr, tablePos, axis, indices)) return
      enter(tr, tablePos, ref.row, ref.column)
    }
    commit(view, tr)
  } }
}

export function replaceTableCells(view: EditorView, area: TableArea, value: string, confirmRemoval = false) {
  const { schema, tr } = view.state
  if (confirmRemoval) tr.setMeta('removeMedia', true)
  const paragraph = schema.nodes.paragraph.create(null, value ? schema.text(value) : null)
  for (const offset of [...area.cells].sort((a,b) => b - a)) {
    const from = area.tablePos + offset + 2
    const cell = area.table.nodeAt(offset)!
    if (cell.childCount !== 1 || !paragraph.eq(cell.firstChild!))
      tr.replaceWith(from, from + cell.content.size, paragraph)
  }
  commit(view, tr)
}

export function markTableCells(view: EditorView, area: TableArea, mark: string, remove: boolean) {
  const { schema, tr } = view.state
  const type = schema.marks[mark]
  for (const offset of area.cells) {
    const start = area.tablePos + offset + 2
    const end = start + area.table.nodeAt(offset)!.content.size
    if (remove) tr.removeMark(start, end, type)
    else tr.addMark(start, end, type.create())
  }
  commit(view, tr)
}

export function hasHeader(table: PMNode) {
  return !!table.firstChild?.childCount && table.firstChild.content.content.every(node => node.type.spec.tableRole === 'header_cell')
}

export type GridLayout = 'compact' | 'packed' | 'full'

export function projectTableArea(area: TableArea, layout: GridLayout): TableArea {
  if (layout === 'compact') return area
  const { map, cells } = area
  if (layout === 'full') return { ...area, rows: sequence(map.height), columns: sequence(map.width) }

  const packed = new Map<number, number[]>()
  let columns: number[] = []
  for (let row = 0; row < map.height; row++) {
    const start = row * map.width
    const kept: number[] = []
    for (let col = 0; col < map.width;) {
      const pos = map.map[start + col]
      const span = area.table.nodeAt(pos)!.attrs.colspan
      // A vertical merge can continue only at the same destination column.
      // If it would shift, end it above and pack the other cells normally.
      const continuation = map.map[start + col - map.width] === pos
      if (cells.has(pos) && (!continuation || packed.get(row - 1)?.[kept.length] === col))
        for (let i = 0; i < span; i++) kept.push(col + i)
      col += span
    }
    if (kept.length) packed.set(row, kept)
    if (kept.length > columns.length) columns = kept
  }
  return { ...area, cells, rows: [...packed.keys()], columns, packed }
}

type GridSource = Pick<TableArea, 'table' | 'map' | 'cells' | 'rows' | 'columns' | 'packed'>

export function copyRows(area: GridSource, repeat: boolean) {
  return repeat && !area.packed && hasHeader(area.table) && area.rows[0] > 0 ? [0, ...area.rows] : area.rows
}

export function copiedGrid(area: GridSource, keep: boolean, repeat: boolean, height: number, width: number) {
  const { table, map, columns } = area
  const rows = copyRows(area, repeat)
  const extraHeader = rows.length > area.rows.length
  if (!area.cells.size || !validTableSize(height, width) || rows.length > height || columns.length > width) return
  const { tableCell, tableHeader, tableRow } = table.type.schema.nodes
  const header = rows[0] === 0 && hasHeader(table)
  const originalWidths = sequence(map.width).map(col => {
    const pos = map.map[col]
    return table.nodeAt(pos)!.attrs.colwidth?.[col - map.colCount(pos)] ?? 0
  })
  const widths = Array<number>(columns.length).fill(0)
  let aligned = true
  const grid = rows.map(row => (area.packed?.get(row) ?? columns).map((col, j) => {
    // As in a vertical table merge, use the widest contributing size.
    widths[j] = Math.max(widths[j], originalWidths[col])
    if (j !== col) aligned = false
    return map.map[row * map.width + col]
  }))
  const result: PMNode[] = []
  const seen = new Set<number>()
  for (let i = 0; i < height; i++) {
    const cells: PMNode[] = []
    for (let j = 0; j < width; j++) {
      const pos = grid[i]?.[j]
      if (pos === undefined) {
        const type = header && !i ? tableHeader : tableCell
        cells.push(type.createAndFill({ colwidth: keep && widths[j] ? [widths[j]] : null })!)
        continue
      }
      if (seen.has(pos)) continue
      seen.add(pos)
      let rowspan = 1, colspan = 1
      while (grid[i + rowspan]?.[j] === pos) rowspan++
      while (grid[i][j + colspan] === pos) colspan++
      const cell = table.nodeAt(pos)!
      const sizes = widths.slice(j, j + colspan)
      const dimensions = { rowspan, colspan, colwidth: keep && sizes.some(Boolean) ? sizes : null }
      // Empty gaps retain the grid structure, including merged cells.
      cells.push(area.cells.has(pos) || (extraHeader && i === 0)
        ? cell.type.create({ ...cell.attrs, ...dimensions }, cell.content)
        : cell.type.createAndFill(dimensions)!)
    }
    result.push(tableRow.create({ rowHeight: keep && i < rows.length ? table.child(rows[i]).attrs.rowHeight : null }, cells))
  }
  const tableWidth = keep && aligned && map.width === width && columns.length === width ? table.attrs.tableWidth : null
  return table.type.create({ ...table.attrs, tableWidth, tableId: null }, result)
}

export function copyTableRange(view: EditorView, area: TableArea, clipboard: DataTransfer) {
  const grid = copiedGrid(area, true, false, area.rows.length, area.columns.length)
  if (!grid) return false
  const { dom } = view.serializeForClipboard(new Slice(Fragment.from(grid), 0, 0))
  clipboard.setData('text/html', dom.innerHTML)
  clipboard.setData('text/plain', plainTable(grid))
  return true
}

export function insertGridCopy(view: EditorView, area: TableArea, copy: PMNode) {
  const pos = area.tablePos + area.table.nodeSize
  const tr = view.state.tr.insert(pos, [view.state.schema.nodes.paragraph.create(), copy])
  enter(tr, pos + 2, 0, 0)
  commit(view, tr)
}

function setAxisSize(tr: Transaction, area: TableArea, axis: TableAxis, indices: number[],
  value: number | null, originalWidths?: number[]) {
  const start = area.tablePos + 1
  if (axis === 'row') {
    const $table = tr.doc.resolve(start)
    for (const index of indices) {
      if (area.table.child(index).attrs.rowHeight !== value)
        tr.setNodeAttribute($table.posAtIndex(index), 'rowHeight', value)
    }
  } else {
    const columns = new Set(indices)
    if (area.table.attrs.tableWidth) tr.setNodeAttribute(area.tablePos, 'tableWidth', null)
    for (const offset of new Set(area.map.map)) {
      const cell = area.table.nodeAt(offset)!
      const left = area.map.colCount(offset)
      const sizes: number[] = Array.from({ length: cell.attrs.colspan }, (_, i) => {
        if (columns.has(left + i)) return value ? Math.max(minimumColumnWidth, value) : 0
        return originalWidths?.[left + i] ?? cell.attrs.colwidth?.[i] ?? 0
      })
      if (sizes.some((v, i) => v !== (cell.attrs.colwidth?.[i] ?? 0)))
        tr.setNodeAttribute(start + offset, 'colwidth', sizes.some(Boolean) ? sizes : null)
    }
  }
}

export function sizeAxes(view: EditorView, area: TableArea, axis: TableAxis, value: number | null,
  originalWidths?: number[]) {
  const { tr } = view.state
  setAxisSize(tr, area, axis, area.axes[axis], value, originalWidths)
  commit(view, tr)
}

export function resetTableSize(view: EditorView, area: TableArea) {
  const { tr } = view.state
  setAxisSize(tr, area, 'row', sequence(area.map.height), null)
  setAxisSize(tr, area, 'column', sequence(area.map.width), null)
  commit(view, tr)
}

export type SortKey = { column: number; kind: 'text' | 'number' | 'date'; descending: boolean }
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })
function sortValue(text: string, kind: SortKey['kind']) {
  if (!text) return null
  if (kind === 'text') return text
  const date = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text)
  const value = kind === 'date' ? Date.parse(date ? date[3] + '-' + date[2].padStart(2, '0') + '-' + date[1].padStart(2, '0') : text) :
    Number(text.includes(',') ? text.replaceAll('.', '').replace(',', '.') : text)
  return Number.isFinite(value) ? value : null
}

export function sortGrid(view: EditorView, area: TableArea, keys: SortKey[], header: boolean) {
  const { table, map, tablePos } = area
  if (table.content.content.some(row => row.content.content.some(cell => cell.attrs.rowspan > 1))) return false
  const rows = table.content.content.map((node, i) => ({ node, values: keys.map(key =>
    sortValue(table.nodeAt(map.map[map.width * i + key.column])!.textContent.trim(), key.kind)) }))
  const sorted = rows.slice(Number(header)).sort((a, b) => {
    for (const [i, key] of keys.entries()) {
      const x = a.values[i], y = b.values[i]
      if (x === y) continue
      if (x === null || y === null) return x === null ? 1 : -1
      const result = typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y))
      if (result) return key.descending ? -result : result
    }
    return 0
  })
  if (header) sorted.unshift(rows[0])
  const tr = view.state.tr.replaceWith(tablePos + 1, tablePos + table.nodeSize - 1, sorted.map(row => row.node))
  enter(tr, tablePos, header && map.height > 1 ? 1 : 0, keys[0].column)
  commit(view, tr)
  return true
}

export function insertionReference(map: TableMap, ref: TableReference, axis: TableAxis, where: string) {
  if (where !== 'after') return ref
  const rect = map.findCell(map.map[ref.row * map.width + ref.column])
  return { ...ref, [axis]: (axis === 'row' ? rect.bottom : rect.right) - 1 }
}
