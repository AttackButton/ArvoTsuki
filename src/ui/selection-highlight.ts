import type { Editor } from '@tiptap/core'
import { AllSelection, TextSelection } from '@tiptap/pm/state'
import { MediaRangeSelection } from '../editor/media-range-selection'

// A newly mounted note has no native text highlight while the tree owns
// keyboard focus. Paint just the active page without moving the DOM selection.
export function showUnfocusedSelection(editor: Editor) {
  if (!globalThis.CSS?.highlights) return
  const name = 'note-selection'
  const update = () => {
    CSS.highlights.delete(name)
    if (editor.isDestroyed || editor.view.hasFocus()) return
    const { view } = editor
    const selection = view.state.selection
    // Cells, individual nodes and disjoint ranges have their own decorations.
    if (selection.empty || !(selection instanceof TextSelection || selection instanceof AllSelection ||
      selection instanceof MediaRangeSelection)) return
    const start = view.domAtPos(selection.from, 1)
    const end = view.domAtPos(selection.to, -1)
    const range = view.dom.ownerDocument.createRange()
    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.offset)
    CSS.highlights.set(name, new Highlight(range))
  }
  update()
  editor.on('transaction', update)
  return () => {
    editor.off('transaction', update)
    CSS.highlights.delete(name)
  }
}
