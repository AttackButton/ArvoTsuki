import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { AllSelection, NodeSelection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { DisjointTextSelection, type TextSpan } from './disjoint-text-selection'
import { inlineLineBreaks, pickedLinePositions } from './line-selection'
import { sortLines, type LineSortCriterion } from './line-sort-criteria'

interface InlineLine extends TextSpan {
  node: PMNode
  headCount: 0
  separator?: PMNode
  destination: number
}

// Split once across inline nodes, preserving the original separator at each slot
// (hardBreak with marks, LF, CR, or CRLF). Inline marks and atoms travel with the text.
function inlineRows(block: PMNode, start: number) {
  const breaks = inlineLineBreaks(block)
  let next = breaks.next()
  if (next.done) return []
  const rows: InlineLine[] = []
  let content: PMNode[] = [], from = start
  function finish(to: number, separator?: PMNode) {
    rows.push({ node: block.copy(Fragment.fromArray(content)), headCount: 0, from, to, separator, destination: from })
    content = []
    from = to + (separator?.nodeSize ?? 0)
  }
  block.forEach((child, offset) => {
    let keptFrom = 0
    while (!next.done && next.value.offset < offset + child.nodeSize) {
      const cut = next.value.offset - offset
      const end = cut + next.value.width
      if (cut > keptFrom) content.push(child.cut(keptFrom, cut))
      finish(start + next.value.offset, child.isText ? child.cut(cut, end) : child)
      keptFrom = end
      next = breaks.next()
    }
    if (keptFrom < child.nodeSize) content.push(keptFrom ? child.cut(keptFrom) : child)
  })
  finish(start + block.content.size)
  return rows
}

function inlineScope(state: EditorState, wholePage: boolean) {
  const { selection, doc } = state
  const all = wholePage || selection instanceof AllSelection
  const block = all ? doc.firstChild : selection.$from.parent
  if (!block || !['paragraph', 'heading'].includes(block.type.name)) return
  if (all && doc.childCount !== 1) return
  if (!all && (selection.empty || pickedLinePositions(state).length ||
    !(selection instanceof TextSelection || selection instanceof DisjointTextSelection) ||
    selection.ranges.some(({ $from, $to }) => !$from.sameParent(selection.$from) || !$to.sameParent(selection.$from)))) return

  const start = all ? 1 : selection.$from.start()
  const rows = inlineRows(block, start)
  const spans = selection instanceof DisjointTextSelection ? selection.spans : [selection]
  let range = 0
  const selected = all ? rows : rows.filter(row => {
    while (range < spans.length && spans[range].to <= row.from) range++
    return range < spans.length && spans[range].from <= row.to
  })
  if (selected.length >= 2) return { block, start, rows, selected }
}

export function canOrganizeInlineLines(state: EditorState, wholePage = false) {
  return !!inlineScope(state, wholePage)
}

function restoreInlineSelection(tr: Transaction, state: EditorState, rows: readonly InlineLine[]) {
  const { selection } = state
  const relocate = (row: InlineLine, pos: number) => row.destination + pos - row.from
  const movePoint = (pos: number) => {
    const row = rows.findLast(candidate => candidate.from <= pos) ?? rows[0]
    return relocate(row, Math.min(row.to, pos))
  }
  if (selection instanceof AllSelection) return tr.setSelection(new AllSelection(tr.doc))
  if (selection instanceof NodeSelection) {
    const pos = selection.from < rows[0].from ? selection.from : movePoint(selection.from)
    return tr.setSelection(NodeSelection.create(tr.doc, pos))
  }
  if (selection.empty) return tr.setSelection(TextSelection.create(tr.doc, movePoint(selection.head)))

  const spans = selection instanceof DisjointTextSelection ? selection.spans : [selection]
  const moved: TextSpan[] = []
  let index = 0
  for (const row of rows) {
    while (index < spans.length && spans[index].to <= row.from) index++
    for (let i = index; i < spans.length && spans[i].from <= row.to; i++) {
      const from = relocate(row, Math.max(row.from, spans[i].from))
      const to = relocate(row, Math.min(row.to, spans[i].to))
      moved.push({ from, to })
    }
  }
  if (!moved.length) return tr.setSelection(TextSelection.create(tr.doc, movePoint(selection.head)))
  const forward = selection.anchor <= selection.head
  if (selection instanceof DisjointTextSelection)
    return tr.setSelection(DisjointTextSelection.create(tr.doc, moved, movePoint(selection.head), forward))
  let from = moved[0].from, to = moved[0].to
  for (const span of moved) {
    from = Math.min(from, span.from)
    to = Math.max(to, span.to)
  }
  return tr.setSelection(TextSelection.create(tr.doc, forward ? from : to, forward ? to : from))
}

export function organizeInlineLines(state: EditorState, criterion: LineSortCriterion,
  dispatch: (tr: Transaction) => void, wholePage = false) {
  const scope = inlineScope(state, wholePage)
  if (!scope) return false
  const { rows, selected, block, start } = scope
  const ordered = sortLines(selected, criterion)
  const content: PMNode[] = []
  let next = 0, pos = start
  for (const slot of rows) {
    const line = slot === selected[next] ? ordered[next++] : slot
    line.destination = pos
    for (const node of line.node.content.content) content.push(node)
    pos += line.node.content.size
    if (slot.separator) {
      content.push(slot.separator)
      pos += slot.separator.nodeSize
    }
  }
  const replacement = Fragment.fromArray(content)
  if (block.content.eq(replacement)) return true
  const tr = state.tr.replaceWith(start, start + block.content.size, replacement)
  restoreInlineSelection(tr, state, rows)
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  dispatch(closeHistory(tr).scrollIntoView())
  return true
}
