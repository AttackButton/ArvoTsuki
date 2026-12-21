import type { ResolvedPos } from '@tiptap/pm/model'
import { Selection, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { startsTextLine } from './disjoint-text-selection'
import { hasUnmarkedIndent } from './list-depth'
import { taskCheckboxBefore, taskReplacesMarker } from './list-task-checkbox'
import { MarkerTextSelection, type MarkerParts } from './marker-text-selection'

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const textOnly = { marker: false, task: false }
const marker = { marker: true, task: false }
const box = { marker: false, task: true }
const both = { marker: true, task: true }

// Positions before the first character, in order from the text outward.
// A hidden bullet or number does not consume a keystroke.
function steps(view: EditorView, start: ResolvedPos): MarkerParts[] {
  if (start.parentOffset || !start.parent.isTextblock) return []
  const owner = start.node(-1)
  if (start.index(-1) === 0) {
    if (owner.type.name === 'taskItem') return [textOnly, box]
    if (owner.type.name === 'listItem') {
      if (typeof owner.attrs.taskChecked !== 'boolean') return [textOnly, marker]
      if (taskReplacesMarker(view.dom, start.node(-2).type.name === 'bulletList')) return [textOnly, box]
      return [textOnly, taskCheckboxBefore(view.dom) ? marker : box, both]
    }
  }
  return hasUnmarkedIndent(start.doc.resolve(start.before()))
    ? [{ ...textOnly, indent: false }, { ...textOnly, indent: true }] : []
}

function atPrefix(selection: TextSelection, parts: MarkerParts) {
  const { $anchor, $head } = selection
  if ($anchor.pos === $head.pos && !(parts.marker || parts.task || parts.indent)) return new TextSelection($head)
  const anchorParts = selection instanceof MarkerTextSelection ? selection.anchorParts : undefined
  return new MarkerTextSelection($anchor, $head, anchorParts, parts)
}

function textBoundary(view: EditorView, pos: ResolvedPos) {
  // A Shift+Enter continuation shares the paragraph's column, but has no
  // marker of its own. A keyboard range should not copy the inherited space.
  if (pos.parentOffset) return startsTextLine(pos) ? { ...textOnly, indent: false } : undefined
  return steps(view, pos)[0]
}

// A pending focus sync can undo a return to document start before
// selectionchange. Commit it during keydown, including after Home and →.
function handleFirstLineKey(view: EditorView, cursor: ResolvedPos, key: 'Home' | 'ArrowLeft') {
  const start = cursor.start()
  if (start !== Selection.atStart(cursor.doc).head) return false
  if (key === 'Home') {
    if (!view.endOfTextblock('up')) return false
  } else {
    const first = cursor.parent.firstChild?.text
    if (!first || graphemes.segment(first).containing(0)?.segment.length !== cursor.parentOffset) return false
    // Let Chromium choose the visual direction in bidirectional text.
    // Once it has moved, consume the key even if the destination differs.
    const native = view.dom.ownerDocument.getSelection()
    if (!native?.isCollapsed || !native.focusNode || !view.dom.contains(native.focusNode)) return false
    native.modify('move', 'left', 'character')
    if (!native.focusNode || view.posAtDOM(native.focusNode, native.focusOffset) !== start) return true
  }
  view.dispatch(view.state.tr.setSelection(TextSelection.create(cursor.doc, start)).scrollIntoView())
  return true
}

// Intercept only the movements the browser cannot represent. In particular,
// Chromium still determines wrapped line boundaries and grapheme clusters.
export function stepMarkerSelection(view: EditorView, event: KeyboardEvent, selection: TextSelection) {
  const { key, shiftKey } = event
  const isolated = selection.from === selection.to && !selection.empty
  const move = (next: TextSelection) => {
    view.dispatch(view.state.tr.setSelection(next).scrollIntoView())
    return true
  }
  if (isolated && ((!shiftKey && ['Home', 'ArrowLeft', 'ArrowRight'].includes(key)) ||
      (key === 'End' && !selection.$head.parent.content.size))) return move(new TextSelection(selection.$head))
  if ((key === 'Home' || key === 'ArrowLeft') && !shiftKey && selection.$cursor?.parentOffset &&
      event.target === view.dom && view.hasFocus() && !view.composing)
    return handleFirstLineKey(view, selection.$cursor, key)
  if (!shiftKey) return false
  if (selection.head > selection.anchor || selection.$head.parentOffset) return false
  const parts = selection instanceof MarkerTextSelection ? selection.headParts : undefined
  const index = Number(!!parts?.marker) + Number(!!parts?.task) + Number(!!parts?.indent)
  if (key !== 'ArrowLeft' && !(index && (key === 'ArrowRight' || key === 'Home'))) return false
  const next = steps(view, selection.$head)[key === 'Home' ? 0 : index + (key === 'ArrowLeft' ? 1 : -1)]
  return next ? move(atPrefix(selection, next)) : false
}

export function keyboardTextRange(view: EditorView, anchor: ResolvedPos, head: ResolvedPos, key: string) {
  // Right after focus ProseMirror treats a native caret at document start
  // as a spurious reset. Home can reach it even on an unmarked first line.
  if (key === 'Home' && anchor.pos === head.pos && head.parent.isTextblock &&
      (steps(view, head).length || head.pos === Selection.atStart(head.doc).head))
    return new MarkerTextSelection(anchor, head)
  const previous = view.state.selection
  if (!(previous instanceof TextSelection) || previous.anchor !== anchor.pos ||
      !anchor.parent.isTextblock || !head.parent.isTextblock) return null
  const prior = previous instanceof MarkerTextSelection ? previous : undefined
  if (anchor.pos < head.pos) {
    const parts = textBoundary(view, anchor)
    return parts ? new MarkerTextSelection(anchor, head, parts) : null
  }
  const wasAcross = !previous.$anchor.sameParent(previous.$head)
  // When extending a prefix past the paragraph boundary, keep that prefix
  // on the anchor line. Traversing the break back restores the last step.
  let anchorParts: MarkerParts | undefined
  let headParts = head.pos < anchor.pos ? textBoundary(view, head) : undefined
  if (!anchor.sameParent(head)) {
    if (wasAcross) anchorParts = prior?.anchorParts
    else if (key === 'ArrowLeft') anchorParts = prior?.headParts
  } else if (wasAcross && key === 'ArrowRight' && !head.parentOffset && prior?.anchorParts) {
    headParts = prior.anchorParts
  }
  return anchorParts || headParts ? new MarkerTextSelection(anchor, head, anchorParts, headParts) : null
}
