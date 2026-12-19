import { closeHistory } from '@tiptap/pm/history'
import type { EditorView } from '@tiptap/pm/view'
import { pickedLinePositions } from './line-selection'

export function canCutNoteSelection(view: EditorView): boolean {
  // Marker picks describe whole lines outside the native caret's range.
  return !view.isDestroyed && view.editable && !view.state.selection.empty && !pickedLinePositions(view.state).length
}

export function cutNoteSelection(view: EditorView): boolean {
  if (!canCutNoteSelection(view)) return false
  view.focus()
  view.dispatch(closeHistory(view.state.tr))
  // The native cut reaches image, heading and table handlers before PM removes
  // the ranges. Keep clipboard access and deletion in the same user gesture.
  return view.dom.ownerDocument.execCommand('cut')
}
