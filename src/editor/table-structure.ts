import type { Command } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, Selection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { cellAround, CellSelection, findCell, rowIsHeader, selectedRect, TableMap } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { validTableSize } from '../shared/table'

export type TableAxis = 'row' | 'column'
export type TableWhere = 'before' | 'after' | 'end'
export type TableReference = { tablePos: number; row: number; column: number }

export function removeTableAt(tr: Transaction, pos: number) {
  const $pos = tr.doc.resolve(pos)
  const end = pos + $pos.nodeAfter!.nodeSize
  if ($pos.parent.canReplace($pos.index(), $pos.index() + 1)) tr.delete(pos, end)
  else {
    // A blockquote or cell needs at least one block of its own.
    const paragraph = tr.doc.type.schema.nodes.paragraph
    if (!$pos.parent.canReplaceWith($pos.index(), $pos.index() + 1, paragraph)) return false
    tr.replaceWith(pos, end, paragraph.create())
  }
  return true
}

export function tableReference(state: Pick<EditorState, 'selection'>): TableReference | undefined {
  const { selection } = state
  const cell = selection instanceof CellSelection ? selection.$headCell : cellAround(selection.$head)
  if (!cell) return
  const { top, left } = findCell(cell)
  return { tablePos: cell.before(-1), row: top, column: left }
}

export function tableAt(state: EditorState, { tablePos, row, column }: TableReference) {
  if (!Number.isInteger(tablePos) || tablePos < 0 || tablePos >= state.doc.content.size) return
  const table = state.doc.nodeAt(tablePos)
  if (table?.type.spec.tableRole !== 'table') return
  const map = TableMap.get(table)
  if (map.problems?.some(problem => problem.type !== 'colwidth mismatch') ||
    !Number.isInteger(row) || row < 0 || row >= map.height ||
    !Number.isInteger(column) || column < 0 || column >= map.width) return
  return { table, map }
}

// Separate the structural edit from both the preceding input and text typed
// immediately into the new cell, including when run in a TipTap command chain.
const insertion = 'folioTableInsertion'
export function tableInsertionHistory() {
  return new Plugin({
    appendTransaction(transactions, _before, state) {
      return transactions.some(tr => tr.getMeta(insertion)) ? closeHistory(state.tr) : null
    },
  })
}

export function selectInsertedCell(tr: Transaction, { tablePos, row, column }: TableReference) {
  const map = TableMap.get(tr.doc.nodeAt(tablePos)!)
  const pos = tablePos + 1 + map.map[row * map.width + column]
  const selection = Selection.near(tr.doc.resolve(pos + 1))
  closeHistory(tr).setSelection(selection).setMeta(insertion, true).scrollIntoView()
  return pos
}

export function dispatchTableInsertion(view: EditorView, tr: Transaction, cellPos: number) {
  view.dispatch(tr)
  view.focus()
  // When a dialog still owns focus, ProseMirror skips its normal scrolling.
  const cell = view.nodeDOM(cellPos)
  if (cell instanceof HTMLElement) cell.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  return true
}

function plan(state: EditorState, axis: TableAxis, where: TableWhere, count: number,
  reference: TableReference | undefined, duplicate: boolean, first = false) {
  const active = reference ?? tableReference(state)
  if (!active || !Number.isInteger(count) || count < 1) return
  const grid = tableAt(state, active)
  if (!grid) return
  const { table, map } = grid
  const rows = axis === 'row'
  if (!validTableSize(map.height + (rows ? count : 0), map.width + (rows ? 0 : count))) return
  const length = rows ? map.height : map.width
  const cross = rows ? map.width : map.height
  let source = active[axis]
  if (where === 'end') source = length - 1
  else if (!reference && !duplicate) {
    // Inside a merged cell or a rectangle, insert outside its full extent.
    // Explicit margin controls, on the other hand, target an exact divider.
    const rect = selectedRect(state)
    source = where === 'before' ? (rows ? rect.top : rect.left) : (rows ? rect.bottom : rect.right) - 1
  }
  const at = where === 'before' ? source : source + 1
  function slot(index: number, i: number) {
    return map.map[rows ? index * map.width + i : i * map.width + index]
  }
  const crossed = new Set<number>()
  const open: number[] = []
  for (let i = 0; i < cross; i++) {
    const pos = slot(source, i)
    if (duplicate && table.nodeAt(pos)!.attrs[rows ? 'rowspan' : 'colspan'] > 1) return
    if (at > 0 && at < length && slot(at - 1, i) === slot(at, i)) crossed.add(pos)
    else open.push(i)
  }
  // No new editable cell would be created underneath a full-width merge.
  if (!open.length) return
  const target = first ? 0 : rows ? active.column : active.row
  const other = open.includes(target) ? target : open.find(i => i > target) ?? open[open.length - 1]
  const focus = { tablePos: active.tablePos, row: rows ? at : other, column: rows ? other : at }
  return { table, map, count, source, at, rows, duplicate, crossed, open, focus, slot }
}

type Insertion = NonNullable<ReturnType<typeof plan>>

function blankCell(cell: PMNode, header: boolean, width: number, align: string | null = cell.attrs.align) {
  const nodes = cell.type.schema.nodes
  return (header ? nodes.tableHeader : nodes.tableCell).createAndFill({
    colwidth: width ? [width] : null, align,
  })!
}

function insert(tr: Transaction, operation: Insertion, keep: boolean) {
  const { table, map, source, at, count, crossed, open, slot, focus, rows, duplicate } = operation
  const start = focus.tablePos + 1
  // A complete title gets its own group in the duplicate. An isolated
  // piece copied across the group axis is an ordinary independent cell.
  const copies = new Map<string, string>()
  function duplicateCell(cell: PMNode) {
    const id = cell.attrs.visualGroup
    if (!id) return cell
    if (id.startsWith(rows ? 'h-' : 'v-') && !copies.has(id)) copies.set(id, id.slice(0, 2) + crypto.randomUUID())
    return cell.type.create({ ...cell.attrs, visualGroup: copies.get(id) ?? null }, cell.content, cell.marks)
  }
  // Use stored logical widths, never measurements of rendered content or
  // proportions temporarily fitted into a narrow or zoomed note.
  function widthAt(column: number) {
    const pos = map.map[column]
    return table.nodeAt(pos)!.attrs.colwidth?.[column - map.colCount(pos)] ?? 0
  }
  if (rows) {
    for (const pos of crossed)
      tr.setNodeAttribute(start + pos, 'rowspan', table.nodeAt(pos)!.attrs.rowspan + count)
    const example = table.child(source)
    const header = rowIsHeader(map, table, source)
    // A title can be centered independently of its column. Take the nearest
    // body cell's alignment (including the default) across headers and spans.
    function bodyAlignment(column: number) {
      for (let distance = 1; distance < map.height; distance++) {
        const offset = at > source ? distance : -distance
        for (const row of [source + offset, source - offset]) {
          if (row < 0 || row >= map.height) continue
          const cell = table.nodeAt(slot(row, column))!
          if (cell.type.spec.tableRole === 'cell') return cell.attrs.align
        }
      }
      return null
    }
    function newCell(column: number) {
      const cell = table.nodeAt(slot(source, column))!
      if (header) return blankCell(cell, false, widthAt(column), bodyAlignment(column))
      // A separate label column may still use header cells in the body.
      return blankCell(cell, cell.type.spec.tableRole === 'header_cell', widthAt(column))
    }
    const row = duplicate ? example.type.create(example.attrs, example.content.content.map(duplicateCell), example.marks) :
      example.type.create({ rowHeight: keep ? example.attrs.rowHeight : null }, open.map(newCell))
    tr.insert(tr.doc.resolve(start).posAtIndex(at), Array<PMNode>(count).fill(row))
  } else {
    const width = keep ? widthAt(source) : 0
    for (const pos of crossed) {
      const attrs = table.nodeAt(pos)!.attrs
      tr.setNodeAttribute(start + pos, 'colspan', attrs.colspan + count)
      if (attrs.colwidth || width) {
        const widths = attrs.colwidth ? [...attrs.colwidth] : Array(attrs.colspan).fill(0)
        widths.splice(at - map.colCount(pos), 0, ...Array(count).fill(width))
        tr.setNodeAttribute(start + pos, 'colwidth', widths)
      }
    }
    // Work from the bottom so every offset still addresses the original
    // table. A vertical merge is duplicated once, at its topmost slot.
    for (const row of open.reverse()) {
      const pos = slot(source, row)
      if (duplicate && row && pos === slot(source, row - 1)) continue
      const example = table.nodeAt(pos)!
      const header = rowIsHeader(map, table, row)
      const cells = Array.from({ length: count }, () => duplicate ? duplicateCell(example) : blankCell(example, header, width))
      tr.insert(start + map.positionAt(row, at, table), cells)
    }
  }
  return selectInsertedCell(tr, focus)
}

export function insertAxisCommand(axis: TableAxis, where: TableWhere): Command {
  return ({ state, tr, dispatch }) => {
    const operation = plan(state, axis, where, 1, undefined, false)
    if (!operation) return false
    if (dispatch) insert(tr, operation, true)
    return true
  }
}

export function insertAxis(view: EditorView, axis: TableAxis, where: TableWhere, count = 1,
  keep = true, reference?: TableReference, first = false) {
  if (view.isDestroyed || !view.editable) return false
  const operation = plan(view.state, axis, where, count, reference, false, first)
  if (!operation) return false
  const tr = view.state.tr
  return dispatchTableInsertion(view, tr, insert(tr, operation, keep))
}

export function canDuplicateAxis(state: EditorState, axis: TableAxis, reference?: TableReference) {
  return !!plan(state, axis, 'after', 1, reference, true)
}

export function duplicateAxis(view: EditorView, axis: TableAxis, reference?: TableReference) {
  if (view.isDestroyed || !view.editable) return false
  const operation = plan(view.state, axis, 'after', 1, reference, true)
  if (!operation) return false
  const tr = view.state.tr
  return dispatchTableInsertion(view, tr, insert(tr, operation, true))
}
