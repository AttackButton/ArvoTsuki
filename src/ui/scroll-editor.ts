import { Extension } from '@tiptap/core'
import { isHistoryTransaction } from '@tiptap/pm/history'
import { NodeSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'
import { hasSelection } from '../editor/line-selection'
import { keepPassageInView, visiblePassage } from './reading-position'

const preserving = new WeakSet<EditorView>()

function editingSelection(state: EditorState, tr: Transaction) {
  if (tr.getMeta('preserveReadingPosition') || tr.getMeta('removeMedia') || tr.getMeta('uiEvent') === 'cut') return true
  if (!tr.docChanged || tr.getMeta('composition') !== undefined || tr.getMeta('paste') ||
      tr.getMeta('uiEvent') === 'drop' || tr.getMeta('folioTableInsertion')) return false
  if (isHistoryTransaction(tr)) return hasSelection(state) || hasSelection(tr)
  if (!hasSelection(state)) return false
  // Keep following the caret when the reader types over a selection.
  return hasSelection(tr) || !tr.steps.some(step => step instanceof ReplaceStep && step.slice.size > 0)
}

function passageAfterEdit(tr: Transaction, pos: number) {
  const mapped = tr.mapping.mapResult(pos)
  if (!mapped.deleted) return mapped.pos
  // An outline command can replace a whole range just to change its margins.
  // A paragraph at the same offset with the same inline content survives
  // this rewrite even when the mapping marks the entire range as deleted.
  if (pos > tr.doc.content.size) return
  const before = tr.before.resolve(pos), after = tr.doc.resolve(pos)
  if (before.parent.isTextblock && after.parent.isTextblock && before.start() === after.start() &&
      before.parent.content.eq(after.parent.content)) return pos
}

// Capture after any removal confirmation and before the media views move.
export const PreserveSelectionView = Extension.create({
  name: 'preserveSelectionView',
  priority: 1500,
  addStorage: () => ({ stop: undefined as (() => void) | undefined }),
  onDestroy() { this.storage.stop?.() },
  dispatchTransaction({ transaction: tr, next }) {
    const { view, state } = this.editor
    if (preserving.has(view)) return next(tr)
    if (tr.docChanged || tr.selectionSet) {
      this.storage.stop?.()
      this.storage.stop = undefined
    }
    // Tiptap focus() can send a second scroll-only transaction one frame
    // after a toolbar action. Explicit navigation sets a new selection.
    const refocus = tr.scrolledIntoView && !tr.docChanged && !tr.selectionSet && hasSelection(state)
    if (!refocus && !editingSelection(state, tr)) return next(tr)
    const area = view.dom.closest<HTMLElement>('.paper-scroll')
    if (!area?.clientHeight) return next(tr)
    const top = area.scrollTop
    const left = view.dom.scrollLeft
    // Restoring a selection can add an image caption above the reader even
    // though the Markdown itself has not changed.
    const passage = top && (tr.docChanged || tr.selectionSet) ? visiblePassage(area, view) : undefined
    const pos = passage && passageAfterEdit(tr, passage.pos)
    preserving.add(view)
    try { next(tr) } finally { preserving.delete(view) }
    if (view.isDestroyed || !area.clientHeight) return
    view.dom.scrollLeft = left
    if (!passage || pos === undefined || pos > view.state.doc.content.size) {
      area.scrollTop = top
      return
    }
    // Font changes, wrapping, removed rows and restored images can change the
    // height above the viewport. Hold the visible line, not just scrollTop.
    this.storage.stop = keepPassageInView(area, view, () => {
      area.scrollTop += view.coordsAtPos(pos).top - area.getBoundingClientRect().top - passage.offset
    })
  },
})

/** Keep the writing column visible when indenting, even at a soft wrap where
 * Chromium and ProseMirror can place the same caret on opposite line ends. */
export function scrollWritingColumn(view: EditorView) {
  if (preserving.has(view)) return true
  const editor = view.dom
  if (editor.scrollWidth <= editor.clientWidth) return false
  const selection = view.state.selection
  const { $head } = selection
  const block = selection instanceof NodeSelection ? view.nodeDOM(selection.from)
    : $head.parent.isTextblock ? view.nodeDOM($head.before()) : null
  if (!(block instanceof HTMLElement)) return false

  const viewport = editor.getBoundingClientRect()
  const scale = viewport.width / editor.offsetWidth
  const box = block.getBoundingClientRect()
  const left = box.left + parseFloat(getComputedStyle(block).paddingInlineStart) * scale
  if (box.right - left <= viewport.width + 1) {
    if (left < viewport.left) editor.scrollLeft += (left - viewport.left) / scale
    else if (box.right > viewport.right) editor.scrollLeft += (box.right - viewport.right) / scale
  }
  // ProseMirror still reveals the selection vertically and inside code blocks.
  return false
}
