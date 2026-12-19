import { closeHistory } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { currentTable } from './selected-table'

type Direction = -1 | 1

export function insertTableParagraph(view: EditorView, start: number, direction: Direction) {
  const { state } = view
  if (!view.editable || !Number.isInteger(start) || start < 0 || start >= state.doc.content.size) return false
  const table = state.doc.nodeAt(start)
  if (table?.type.spec.tableRole !== 'table') return false
  const boundary = state.doc.resolve(direction === 1 ? start + table.nodeSize : start)
  const paragraph = state.schema.nodes.paragraph
  if (!boundary.parent.canReplaceWith(boundary.index(), boundary.index(), paragraph)) return false
  const tr = closeHistory(state.tr).insert(boundary.pos, paragraph.create())
  tr.setSelection(TextSelection.create(tr.doc, boundary.pos + 1))
  view.dispatch(tr.scrollIntoView())
  return true
}

export function leaveTable(view: EditorView, direction: Direction, tablePos?: number) {
  const start = tablePos ?? currentTable(view.state)?.pos
  return start !== undefined && insertTableParagraph(view, start, direction)
}
