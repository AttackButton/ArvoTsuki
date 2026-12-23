import type { ResolvedPos } from '@tiptap/pm/model'
import { AllSelection, NodeSelection, Selection, TextSelection, type EditorState } from '@tiptap/pm/state'
import { cellAround, CellSelection, TableMap } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { headingSectionEnd } from './heading-fold'
import { pickedLinePositions } from './line-selection'
import { textSelectionForSpan } from './marker-text-selection'
import { MediaRangeSelection } from './media-range-selection'
import { rowEnd } from './moved-outline-blocks'
import { outlineAt } from './outline-movement'
import { wholeTableSelected } from './selected-table'
import { pickAxis, selectTableObject, tablePick, tableSelectionGesture } from './table-ranges'
import { tableReference, type TableAxis } from './table-structure'
import { logicalLineAt, textOnly } from './text-lines'

function expandCells(view: EditorView, cells: CellSelection, axis: TableAxis) {
  const { state } = view
  const ref = tableReference(state)!
  const row = axis === 'row'
  if (!tablePick.getState(state) && cells.ranges.length === 1 &&
      !(row ? cells.isRowSelection() : cells.isColSelection())) {
    const map = TableMap.get(cells.$headCell.node(-1))
    const stride = row ? map.width : 1
    // A rectangular CellSelection would extend into adjacent tracks if a
    // merged cell crosses this edge. Use the same exact pick as the margin.
    for (let i = 0; i < (row ? map.width : map.height); i++) {
      const slot = row ? ref.row * map.width + i : i * map.width + ref.column
      if (map.map[slot] === map.map[slot - stride] || map.map[slot] === map.map[slot + stride]) {
        pickAxis(view, ref, axis, [ref[axis]])
        return
      }
    }
    const next = row ? CellSelection.rowSelection(cells.$headCell) : CellSelection.colSelection(cells.$headCell)
    if (!(next.isRowSelection() && next.isColSelection())) {
      view.dispatch(state.tr.setSelection(next))
      return
    }
  }
  selectTableObject(view, ref.tablePos)
}

function expandLine(selection: Selection) {
  const { $from } = selection
  const { doc } = $from
  const { from, to, before, after } = logicalLineAt($from)
  if (selection.to <= to && (selection.empty || selection.from > from || selection.to < to)) {
    // Only the first logical line owns the item's marker and checkbox.
    const owner = $from.node(-1)
    if (from === $from.start() && !$from.index(-1) && ['listItem', 'taskItem'].includes(owner.type.name))
      return textSelectionForSpan(doc, { from, to, fromParts: {
        marker: owner.type.name === 'listItem', task: owner.type.name === 'taskItem' || owner.attrs.taskChecked != null,
      } })
    if (from < to) return textSelectionForSpan(doc, { from, to, fromParts: from === $from.start() ? undefined : textOnly })
    // Keep the first press local even on an empty line.
    if (after !== undefined) return TextSelection.create(doc, from, after)
    if (before !== undefined) return TextSelection.create(doc, before, to)
    return NodeSelection.create(doc, $from.before())
  }
}

function expandCellText(state: EditorState, cell: ResolvedPos) {
  const { selection, doc } = state
  const node = cell.nodeAfter!
  if (node.childCount === 1 && node.firstChild!.isTextblock && !node.firstChild!.content.size) return
  if (selection.$from.parent.isTextblock && !pickedLinePositions(state).length) {
    const line = expandLine(selection)
    if (line) return line
  }
  // The cell, not the item's indentation, bounds the second step. Include
  // earlier siblings and preserve block attachments at either end.
  const start = cell.pos + 1, end = start + node.content.size
  const first = Selection.findFrom(doc.resolve(start), 1)
  const last = Selection.findFrom(doc.resolve(end), -1)
  if (!first || !last || first.from >= last.to || (selection.from <= first.from && selection.to >= last.to)) return
  return first instanceof TextSelection && last instanceof TextSelection
    ? TextSelection.create(doc, first.from, last.to)
    : MediaRangeSelection.create(doc, first.from, last.to)
}

function expandText(state: EditorState) {
  const { selection, doc } = state
  // The first press on an empty heading selected its block. Its parent is
  // now the document, but the next stop is still the section, not the note.
  if (selection instanceof NodeSelection && selection.node.isTextblock) {
    const end = headingSectionEnd(state, selection.from)
    if (end !== undefined) {
      const last = Selection.findFrom(doc.resolve(end), -1)
      return last instanceof TextSelection ? TextSelection.create(doc, selection.from + 1, last.to)
        : MediaRangeSelection.create(doc, selection.from + 1, end)
    }
  }
  const { $from } = selection
  if (!$from.parent.isTextblock || selection.ranges.length !== 1 || pickedLinePositions(state).length > 1) return
  const line = expandLine(selection)
  if (line) return line

  // Use the same branch boundaries as Alt+Up/Down, even if the indentation
  // lives on separate paragraphs rather than in a nested list.
  const start = $from.start()
  let end = headingSectionEnd(state, $from.before())
  if (end === undefined) {
    const outline = outlineAt(TextSelection.create(doc, start))
    if (!outline) return
    end = rowEnd(outline.lines[outline.last])
  }
  const last = Selection.findFrom(doc.resolve(end), -1)
  const textEnd = last instanceof TextSelection && !cellAround(last.$head)
  const stop = textEnd ? last.to : end
  if (selection.to > stop || (selection.from === start && selection.to === stop)) return
  return textEnd ? TextSelection.create(doc, start, stop) : MediaRangeSelection.create(doc, start, stop)
}

// Derive the next range from the live selection so a click, a tab change
// or a manual adjustment never inherits a keystroke counter.
export function expandSelection(view: EditorView, axis: TableAxis = 'row'): boolean {
  const { state } = view
  const { selection, doc } = state
  if (selection instanceof AllSelection) return axis === 'row'
  if (!wholeTableSelected(state)) {
    if (selection instanceof CellSelection) {
      expandCells(view, selection, axis)
      return true
    }
    const cell = cellAround(selection.$from)
    if (cell && selection.ranges.length === 1 && cellAround(selection.$to)?.pos === cell.pos) {
      const text = axis === 'row' && expandCellText(state, cell)
      view.dispatch(text ? state.tr.setSelection(text).setMeta(tableSelectionGesture, {})
        : state.tr.setSelection(new CellSelection(cell)))
      return true
    }
    if (axis === 'column') return false
    const range = expandText(state)
    if (range) {
      view.dispatch(state.tr.setSelection(range))
      return true
    }
  }
  view.dispatch(state.tr.setSelection(new AllSelection(doc)))
  return true
}
