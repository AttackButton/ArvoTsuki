import { NodeSelection, Selection, TextSelection, type EditorState, type SelectionBookmark } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { foldTextStart, type Section } from './heading-boundary'
import { stepMarkerSelection } from './keyboard-marker-selection'
import { pickedLinePositions } from './line-selection'
import { logicalLineAt } from './text-lines'

// A click below the last visible heading can land on the first hidden
// paragraph or object. Dragging reuses that original anchor on every move.
// Map both ends to the outermost visible line, preserving the direction.
export function foldPointerSelection(state: EditorState, sections: readonly Section[]) {
  const { doc, selection } = state
  if (!(selection instanceof TextSelection || selection instanceof NodeSelection) || pickedLinePositions(state).length) return
  function visible(pos: number) {
    const owner = sections.find(({ body, end }) => pos >= body && pos < end)
    return owner?.caret ?? pos
  }
  let anchor = visible(selection.anchor)
  let head = selection.empty || selection instanceof NodeSelection && anchor !== selection.anchor
    ? anchor : visible(selection.head)
  // A drag confined to the label can edit a substring. Once it crosses
  // the hidden body, highlight the complete label in either direction.
  const first = Math.min(anchor, head)
  const crossing = sections.find(s => first > foldTextStart(s) && first <= s.caret && Math.max(anchor, head) >= s.end)
  if (crossing) {
    if (anchor < head) anchor = foldTextStart(crossing)
    else head = foldTextStart(crossing)
  }
  if (anchor !== selection.anchor || head !== selection.head)
    return state.tr.setSelection(TextSelection.between(doc.resolve(anchor), doc.resolve(head))).setMeta('addToHistory', false)
}

// Crossing can snap the anchor to the beginning of a heading or stop at
// the last visible character of the note. The opposite arrow can restore
// the exact previous column only while this selection is still current.
const reverseStep = new WeakMap<Selection, { pos: number; key: string; before: SelectionBookmark }>()

// Leave character selection and wrapped lines to Chromium. At a hidden
// boundary one step takes in the whole branch, including its visible head.
export function extendAcrossFold(view: EditorView, event: KeyboardEvent, sections: readonly Section[]) {
  if (!sections.length || !event.shiftKey || event.altKey || event.ctrlKey || event.metaKey ||
      event.isComposing || view.composing || event.defaultPrevented || event.target !== view.dom) return false
  const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight'
  const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
  const { selection, doc } = view.state
  if (pickedLinePositions(view.state).length) return false
  const back = reverseStep.get(selection)
  if (back?.key === event.key && sections.some(s => s.pos === back.pos)) {
    view.dispatch(view.state.tr.setSelection(back.before.resolve(doc)).scrollIntoView())
    return true
  }
  if (!(selection instanceof TextSelection)) return false
  const { $head } = selection
  const previous = !forward && Selection.findFrom(doc.resolve($head.before()), -1)
  const section = sections.find(s => forward ? s.caret === $head.end()
    : previous && previous.from >= s.body && previous.from < s.end)
  if (!section) return false
  const start = foldTextStart(section)
  const reverse = forward && selection.head === start && selection.anchor >= section.end
  const limit = forward ? $head.end() : $head.start()
  if (!reverse && $head.pos !== limit) {
    if (horizontal) return false
    if (typeof view.dom.ownerDocument.createRange().getClientRects === 'function') {
      const caret = view.coordsAtPos($head.pos)
      const last = view.coordsAtPos(limit)
      if (forward ? last.top >= caret.bottom : last.bottom <= caret.top) return false
    } else if (logicalLineAt($head)[forward ? 'after' : 'before'] !== undefined) return false
  }
  if (event.key === 'ArrowLeft' && stepMarkerSelection(view, event, selection)) return true

  // Stop before any text on the next row. On the way back, a partial
  // selection on that row should end at its original anchor.
  const next = forward && Selection.findFrom(doc.resolve(section.end), 1)
  const anchor = selection.anchor >= start && selection.anchor <= section.caret ? start : selection.anchor
  const head = !forward ? start : next instanceof TextSelection
    ? reverse && selection.$anchor.sameParent(next.$head) ? anchor : next.head
    : section.caret
  const range = head === anchor && section.caret === start && selection.empty
    ? NodeSelection.create(doc, start - 1) : TextSelection.create(doc, anchor, head)
  // After selecting the entire label, let a subsequent arrow pass any
  // visible block object beyond the fold instead of trapping the range.
  if (range.eq(selection)) return !next
  const key = horizontal ? (forward ? 'ArrowLeft' : 'ArrowRight') : (forward ? 'ArrowUp' : 'ArrowDown')
  reverseStep.set(range, { pos: section.pos, key, before: selection.getBookmark() })
  view.dispatch(view.state.tr.setSelection(range).scrollIntoView())
  return true
}
