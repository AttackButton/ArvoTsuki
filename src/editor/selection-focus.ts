import type { EditorView } from '@tiptap/pm/view'
import { focusMarkdownPreview } from './markdown-session'

// A navigation target outside the enlarged document must be visible again.
// Each split has its own editor view, even for two copies of the same note.
export function restoreExpandedCard(view: EditorView, target?: number) {
  const card = view.dom.querySelector('[data-preview-expanded]')
  if (card && (target === undefined || !card.contains(view.nodeDOM(target))))
    card.dispatchEvent(new Event('preview-restore'))
}

// Returning to a tab or split should put the caret in the visible document.
export function focusPaneSelection(view: EditorView) {
  if (view.isDestroyed) return
  const preview = view.dom.querySelector<HTMLElement>('.markdown-card[data-preview-expanded] > .document-preview')
  if (!preview) return focusSelection(view)
  focusMarkdownPreview(preview)
}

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
