import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { hiddenHeadingSections, readHeadingFolds, remapClosedFolds } from './heading-fold'
import { pickedLinePositions } from './line-selection'
import { maxRowIndent, moveRight, moveStep } from './move-width'
import type { OutlineLine } from './outline-movement'

// Use the visible head of each selected fold. A list branch starts at its
// item token, whereas a heading in the very same item starts one token later.
export function selectedFolds(state: EditorState) {
  const closed = hiddenHeadingSections(state)
  if (!closed.length) return
  const picks = pickedLinePositions(state)
  const ends = new Map<number, number>()
  for (const { pos, body, end, node } of closed) {
    const head = pos + Number(node.type.name === 'listItem')
    if (picks.length ? picks.includes(head) : state.selection.ranges.some(({ $from, $to }) =>
      $from.pos < body && $to.pos > head && ($from.pos >= head || $to.pos > head + 1))) ends.set(head, end)
  }
  return ends.size ? ends : undefined
}

// Measure only the visible writing column. The hidden body may wrap after
// reopening, but all its levels still participate in indentExceedsLimit.
export function foldHeadsFit(view: EditorView, ends: ReadonlyMap<number, number>) {
  for (const head of ends.keys()) {
    const element = view.nodeDOM(head)
    if (element instanceof HTMLElement && element.getClientRects().length &&
      !maxRowIndent(element, moveStep(element), moveRight(view, element))) return false
  }
  return true
}

// A heading or a passage can include blank lines and text at its own margin.
// Conversely, a deeper line after the fold's end belongs to another section.
export function foldedLast(lines: OutlineLine[], first: number, end: number, extend: () => void) {
  let last = first
  for (;;) {
    if (last + 1 === lines.length) extend()
    if (!lines[last + 1] || lines[last + 1].pos >= end) return last
    last++
  }
}

// Indentation preserves the order of these nodes even when a list is split,
// a paragraph changes attributes or an object gains a margin wrapper. A
// ReplaceStep alone maps every inner heading to the same edge of the edit.
export function keepIndentedFolds(state: EditorState, tr: Transaction) {
  const closed = readHeadingFolds(state)
  if (!closed.length) return
  function positions(doc: PMNode) {
    const heads: number[] = []
    doc.descendants((node, pos) => {
      if (node.type.name === 'listItem' || node.type.name === 'heading' || node.attrs.foldGroup) heads.push(pos)
      return !node.isTextblock
    })
    return heads
  }
  const before = new Map(positions(tr.before).map((pos, index) => [pos, index]))
  const after = positions(tr.doc)
  remapClosedFolds(tr, closed, closed.map(pos => after[before.get(pos)!] ?? -1))
}
