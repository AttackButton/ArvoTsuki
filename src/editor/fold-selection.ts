import type { Node as PMNode } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { cellAround } from '@tiptap/pm/tables'
import { DisjointTextSelection, type TextSpan } from './disjoint-text-selection'
import { foldTextStart, type Section } from './heading-boundary'
import { hiddenHeadingSections, readHeadingFolds } from './heading-fold'
import { pickedLinePositions, pickedLineSpan } from './line-selection'
import { isList, outlineScope } from './list-depth'
import { MarkerTextSelection, spanForTextSelection } from './marker-text-selection'
import { MediaRangeSelection } from './media-range-selection'

// The visible head is protected only when fully selected. A partial edit of
// its name cannot replace the hidden body and should keep the branch closed.
export function protectedSelection(state: EditorState) {
  const picks = pickedLinePositions(state)
  if (state.selection.empty && !picks.length) return
  const closed = hiddenHeadingSections(state)
  if (!closed.length) return
  const selection = completeFoldSelection(state)
  const reveal = closed.filter(({ node, pos, body, end }) => {
    const line = node.type.name === 'listItem' ? pos + 1 : pos
    if (picks.length && selection === state.selection) return picks.some(p => p === line || p >= body && p < end)
    return selection.ranges.some(({ $from, $to }) => $from.pos < end && $to.pos > body)
  })
  if (!reveal.length) return
  // Disabled controls can still have remembered folds outside this selection.
  const opened = new Set(reveal.map(section => section.pos))
  return { keep: readHeadingFolds(state).filter(pos => !opened.has(pos)), selection }
}

// Only the range left by a protected command should delete complete
// rows on confirmation. Moving the caret creates a different selection.
export const revealedFoldSelections = new WeakSet<Selection>()

// A quote, table or card can't be rebuilt as a list of text rows. Remove
// whole blocks only when both ends reach their outer boundaries. A section
// can also start or end between two items of the same list.
export function deleteFoldBlocks(tr: Transaction) {
  const { selection } = tr
  if (!(selection instanceof TextSelection || selection instanceof MediaRangeSelection)) return
  const { $from, $to } = selection
  const scope = $from.sharedDepth($to.pos)
  const floor = outlineScope($from)
  if (!$from.parent.isTextblock || $from.depth === scope || scope < floor || pickedLinePositions(tr).length) return
  let start = $from.pos, end = $to.pos
  for (let depth = $from.depth; depth > scope; depth--) {
    if (start !== $from.start(depth) && isList($from.node(depth).type.name)) break
    if (start !== $from.start(depth)) return
    start = $from.before(depth)
  }
  for (let depth = $to.depth; depth > scope; depth--) {
    if (end !== $to.end(depth) && isList($to.node(depth).type.name)) break
    if (end !== $to.end(depth)) return
    end = $to.after(depth)
  }
  // If the whole section lives inside a list item, remove the empty
  // wrappers as well, but never remove the enclosing quote or table cell.
  for (let depth = scope; depth > floor && start === $from.start(depth) && end === $to.end(depth); depth--) {
    start = $from.before(depth)
    end = $to.after(depth)
  }
  return closeHistory(tr.delete(start, end)).scrollIntoView()
}

// The visible range stays on screen. Clipboard operations and the first
// protected edit share a second range that includes the entire hidden body.
function completeSpan(doc: PMNode, span: TextSpan, sections: readonly Section[]) {
  let { from, to, fromParts, toParts, wholeBlock } = span
  for (const section of sections) {
    const start = foldTextStart(section)
    if (from >= section.end || to < section.caret) continue
    const full = from <= start && to > start
    if (!full && to <= section.body) continue
    if (from >= start || from === start - 1 && wholeBlock) {
      from = start
      // A full branch owns its original marker and indentation, even if
      // the drag began exactly at the first letter instead of in the gutter.
      fromParts = undefined
    }
    // Shift+Down can stop at offset zero in the next heading. Its opening
    // tag would otherwise turn into an empty heading on paste.
    const boundary = doc.resolve(section.end)
    const adjacent = to > section.end && !toParts && !doc.resolve(to).parentOffset &&
      Selection.findFrom(boundary, 1)?.from === to
    if (to < section.end || adjacent) {
      const last = Selection.findFrom(boundary, -1)
      // The only text offset in an empty heading or item looks like the
      // start of an unselected next line. Include its whole block instead.
      const text = last instanceof TextSelection && last.$head.parentOffset > 0 &&
        cellAround(last.$head)?.pos === cellAround(doc.resolve(start))?.pos
      to = text ? last.to : section.end
      if (!text) wholeBlock = true
      toParts = undefined
    }
  }
  return from === span.from && to === span.to && fromParts === span.fromParts && toParts === span.toParts &&
    wholeBlock === span.wholeBlock ? span : { from, to, fromParts, toParts, wholeBlock }
}

export function completeFoldSelection(state: EditorState, selection = state.selection, copyLine = false): Selection {
  const { doc } = state
  const sections = hiddenHeadingSections(state)
  if (!sections.length || selection.$from.doc !== doc) return selection
  const picks = pickedLinePositions({ selection })
  const forward = selection.anchor <= selection.head
  if (picks.length || selection instanceof DisjointTextSelection) {
    const source = selection instanceof DisjointTextSelection ? selection.spans : picks.map(pos => pickedLineSpan(doc, pos))
    const spans = source.map(span => completeSpan(doc, span, sections))
    if (source.every((span, i) => span === spans[i])) return selection
    if (spans.length > 1) return DisjointTextSelection.create(doc, spans, selection.head, forward)
    return range(doc, spans[0], forward)
  }
  if (selection.empty) {
    if (!copyLine || !selection.$from.parent.isTextblock) return selection
    const section = sections.find(section => foldTextStart(section) === selection.$from.start())
    if (!section) return selection
    const start = foldTextStart(section)
    return range(doc, completeSpan(doc, { from: start, to: section.body }, sections), true)
  }
  if (!(selection instanceof TextSelection || selection instanceof MediaRangeSelection ||
      selection instanceof NodeSelection && selection.node.isTextblock)) return selection
  const span = selection instanceof TextSelection ? spanForTextSelection(selection) :
    { from: selection.from, to: selection.to, wholeBlock: true }
  const complete = completeSpan(doc, span, sections)
  return complete === span ? selection : range(doc, complete, forward)
}

function range(doc: PMNode, span: TextSpan, forward: boolean) {
  const { from, to, fromParts, toParts } = span
  const anchor = doc.resolve(forward ? from : to)
  const head = doc.resolve(forward ? to : from)
  if (!anchor.parent.inlineContent || !head.parent.inlineContent) return new MediaRangeSelection(anchor, head)
  return fromParts || toParts
    ? new MarkerTextSelection(anchor, head, forward ? fromParts : toParts, forward ? toParts : fromParts)
    : new TextSelection(anchor, head)
}
