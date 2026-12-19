import type { EditorView } from '@tiptap/pm/view'

// A note can also be temporarily non-editable while a tab is being saved.
// Only the explicit reading mode keeps selection gestures active.
export function canSelect(view: EditorView) {
  return view.editable || view.dom.getAttribute('aria-readonly') === 'true'
}

// ProseMirror only moves keyboard focus itself in an editable view. In a
// reader it also needs a DOM selection inside the note to sync its selection.
export function focusSelection(view: EditorView) {
  if (view.isDestroyed) return
  if (!view.editable) {
    view.dom.focus({ preventScroll: true })
    const selection = view.dom.ownerDocument.getSelection()
    if (selection && (!view.dom.contains(selection.anchorNode) || !view.dom.contains(selection.focusNode)))
      selection.collapse(view.dom, 0)
  }
  view.focus()
}
