import type { Node as PMNode } from '@tiptap/pm/model'
import { rowIsHeader, TableMap } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { validTableSize } from '../shared/table'
import { minimumColumnWidth } from './table-display-widths'
import { tableArea } from './table-ranges'
import { dispatchTableInsertion, selectInsertedCell, tableAt, type TableReference } from './table-structure'

export function splitTable(view: EditorView, ref: TableReference, repeatHeader: boolean) {
  if (view.isDestroyed || !view.editable || ref.row < 1) return false
  const grid = tableAt(view.state, ref)
  if (!grid) return false
  const { map, table } = grid
  const header = repeatHeader && rowIsHeader(map, table, 0)
  for (let c = 0; c < map.width; c++) {
    const i = ref.row * map.width + c
    if (map.map[i] === map.map[i - map.width]) return false
    if (header && map.map[c] === map.map[c + map.width]) return false
  }
  const { tr } = view.state
  const cut = tr.doc.resolve(ref.tablePos + 1).posAtIndex(ref.row)
  // Links to the original table must still resolve to the first half.
  tr.split(cut, 1, [{ type: table.type, attrs: { ...table.attrs, tableId: null } }])
  const tablePos = cut + 1
  if (header) tr.insert(tablePos + 1, table.firstChild!)
  const cell = selectInsertedCell(tr, { ...ref, tablePos, row: Number(header) })
  return dispatchTableInsertion(view, tr, cell)
}

export function mergedCellCount(table: PMNode) {
  let count = 0
  table.forEach(row => row.forEach(cell => {
    if (cell.attrs.rowspan > 1 || cell.attrs.colspan > 1) count++
  }))
  return count
}

// Keep automatic sizes automatic and share any rounding remainder between
// the first pieces. A manual minimum can only grow when it cannot be divided.
function pieces(size: number, count: number, minimum: number) {
  if (count === 1) return [size]
  return Array.from({ length: count }, (_, i) => size ?
    Math.max(minimum, Math.floor(size / count) + Number(i < size % count)) : 0)
}

type Subdivision = { top: number; bottom: number; left: number; right: number; rows: number; cols: number }

// Each original grid slot produces at least one independent cell, including
// slots beneath an imported rowspan/colspan. Only the leading slot keeps the
// original blocks, so nested tables, marks and media remain intact and unique.
export function regularGrid(table: PMNode, divide?: Subdivision) {
  const map = TableMap.get(table)
  const { top, bottom, left, right, rows, cols } = divide ??
    { top: 0, bottom: map.height, left: 0, right: map.width, rows: 1, cols: 1 }
  const height = map.height + (bottom - top) * (rows - 1)
  const width = map.width + (right - left) * (cols - 1)
  if (!validTableSize(height, width)) return
  // Imported HTML may specify a width on just one row. Use the same
  // corrections as ProseMirror's table repair before splitting the widths.
  const corrections = new Map<number, number[]>()
  for (const problem of map.problems ?? []) {
    if (problem.type !== 'colwidth mismatch') return
    corrections.set(problem.pos, problem.colwidth)
  }
  const content: PMNode[] = []
  const seen = new Map<number, { cell: PMNode; column: number }>()
  for (let r = 0; r < map.height; r++) {
    const row = table.child(r)
    const heights = pieces(row.attrs.rowHeight ?? 0, r >= top && r < bottom ? rows : 1, 20)
    const lines = heights.map(() => [] as PMNode[])
    for (let c = 0; c < map.width; c++) {
      const pos = map.map[r * map.width + c]
      const previous = seen.get(pos)
      const cell = previous?.cell ?? table.nodeAt(pos)!
      if (!previous) {
        const endRow = r + cell.attrs.rowspan, endCol = c + cell.attrs.colspan
        const intersects = r < bottom && endRow > top && c < right && endCol > left
        if (intersects && (r < top || endRow > bottom || c < left || endCol > right)) return
        seen.set(pos, { cell, column: c })
      }
      const original = (corrections.get(pos) ?? cell.attrs.colwidth)?.[c - (previous?.column ?? c)] ?? 0
      const widths = pieces(original, c >= left && c < right ? cols : 1, minimumColumnWidth)
      for (const [i, line] of lines.entries()) {
        for (const [j, size] of widths.entries()) {
          const attrs = { ...cell.attrs, rowspan: 1, colspan: 1, colwidth: size ? [size] : null }
          line.push(!previous && !i && !j ? cell.type.create(attrs, cell.content, cell.marks) :
            cell.type.createAndFill({ ...attrs, visualGroup: null })!)
        }
      }
    }
    lines.forEach((cells, i) =>
      content.push(row.type.create({ ...row.attrs, rowHeight: heights[i] || null }, cells, row.marks)))
  }
  return table.type.create(table.attrs, content, table.marks)
}

function replaceGrid(view: EditorView, ref: TableReference, table: PMNode, replacement: PMNode) {
  const { tablePos } = ref
  const tr = view.state.tr.replaceWith(tablePos, tablePos + table.nodeSize, replacement)
  return dispatchTableInsertion(view, tr, selectInsertedCell(tr, ref))
}

export function convertToRegularGrid(view: EditorView, ref: TableReference, source: PMNode) {
  if (view.isDestroyed || !view.editable || tableAt(view.state, ref)?.table !== source || !mergedCellCount(source)) return false
  const replacement = regularGrid(source)
  return !!replacement && replaceGrid(view, ref, source, replacement)
}

export function subdivideTable(view: EditorView, ref: TableReference, rows: number, cols: number, whole: boolean) {
  if (view.isDestroyed || !view.editable || !validTableSize(rows, cols) || rows * cols === 1) return false
  const grid = tableAt(view.state, ref)
  if (!grid) return false
  const { map, table } = grid
  const area = whole ? null : tableArea(view.state, ref)
  if (area?.mixed) return false
  const top = area?.rows[0] ?? 0, left = area?.columns[0] ?? 0
  const bottom = area ? area.rows.at(-1)! + 1 : map.height
  const right = area ? area.columns.at(-1)! + 1 : map.width
  if (area && (bottom - top !== area.rows.length || right - left !== area.columns.length)) return false
  const replacement = regularGrid(table, { top, bottom, left, right, rows, cols })
  return !!replacement && replaceGrid(view, { ...ref, row: top, column: left }, table, replacement)
}
