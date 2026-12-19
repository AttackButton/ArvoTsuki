import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, type EditorState } from '@tiptap/pm/state'
import { CellSelection, findTable } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { MAX_INDENT_LEVEL } from './list-depth'

export function currentTable(state: EditorState) {
  const { selection } = state
  if (selection instanceof NodeSelection && selection.node.type.spec.tableRole === 'table')
    return { pos: selection.from, node: selection.node }
  return findTable(selection.$from)
}

export function wholeTableSelected({ selection }: EditorState) {
  return selection instanceof NodeSelection && selection.node.type.spec.tableRole === 'table' ||
    selection instanceof CellSelection && selection.isRowSelection() && selection.isColSelection()
}

export function shiftSelectedTable(view: Pick<EditorView, 'state' | 'dispatch'>, delta: -1 | 1, onLimit?: () => void) {
  const { state } = view
  if (!wholeTableSelected(state)) return false
  const table = currentTable(state)!
  const level = Number(table.node.attrs.tableIndent ?? 0) + delta
  if (level > MAX_INDENT_LEVEL) onLimit?.()
  else if (level >= 0)
    view.dispatch(closeHistory(state.tr.setNodeAttribute(table.pos, 'tableIndent', level)).scrollIntoView())
  return true
}
