import type { Selection } from '@tiptap/pm/state'
import { foldTextStart } from './heading-boundary'
import type { hiddenHeadingSections } from './heading-fold'
import type { OutlineLine } from './outline-movement'

export type ClosedSections = ReturnType<typeof hiddenHeadingSections>
type Run = { first: number; last: number }
type FoldedRows = (Run | undefined)[]

// Shift+Down stops at offset zero of the next line. If that line is blank,
// moving this one heading must leave it available as the first destination.
export function endsAtFoldBoundary(selection: Selection, closed: ClosedSections = []) {
  return closed.some(section => selection.from === foldTextStart(section) && selection.$to.before() === section.end)
}

export function containsFoldedHeading(folds: FoldedRows, first: number, last: number) {
  for (let i = first; i <= last && i < folds.length; i++) {
    if (folds[i]) return true
  }
  return false
}

// Nested headings move with the outer section and share its drop target.
export function foldedRows(lines: OutlineLine[], closed: ClosedSections) {
  const rows: FoldedRows = []
  let first = 0
  for (const { pos, end } of closed) {
    while (first < lines.length && lines[first].pos + Number(!!lines[first].headCount) < pos) first++
    if (first === lines.length) break
    if (lines[first].pos > pos) continue
    let last = first
    while (last + 1 < lines.length && lines[last + 1].pos < end) last++
    const run = { first, last }
    for (; first <= last; first++) rows[first] = run
  }
  return rows
}

export function foldedLast({ a, last, explicit }: { a: number; last: number; explicit: boolean }, folds: FoldedRows) {
  if (!explicit && folds[a]) return folds[a].last
  return folds[last]?.last ?? last
}

// A section may stop inside a list branch or extend beyond its own parent.
// Moving it in either case would silently detach subitems from their owner.
function keepsParents(lines: OutlineLine[], first: number, last: number) {
  const owner = lines[first].owner
  const nextOwner = lines[last + 1]?.owner
  return (!owner || last <= owner.end) && (!nextOwner || nextOwner.order < first)
}

export function foldedStep(lines: OutlineLine[], folds: FoldedRows,
  first: number, last: number, direction: -1 | 1) {
  const source = lines[first]
  last = folds[last]?.last ?? last
  const next = direction < 0 ? first - 1 : last + 1
  const adjacent = folds[next]
  if (!lines[next]) return
  let peer = adjacent ?? { first: next, last: next }
  if (!folds.length) return { last, peer }
  // Cross exactly the adjacent visible row. A closed heading carries its
  // hidden body, but an open heading contributes just its selected rows.
  // Keep real list owners and their children together at a list boundary.
  if (adjacent || containsFoldedHeading(folds, first, last)) {
    if (!keepsParents(lines, first, last)) return
    if (!adjacent) {
      let other = lines[next]
      if (direction < 0) {
        while (other.owner && other.owner !== source.owner) other = other.owner
        if (other.end !== next) return
      }
      peer = { first: other.order, last: other.end }
    }
    const other = lines[peer.first]
    if (other.owner !== source.owner || other.quotes.at(-1) !== source.quotes.at(-1) ||
        !keepsParents(lines, peer.first, peer.last) ||
        (folds[peer.last]?.last ?? peer.last) > peer.last) return
    // Crossing an open list must not turn the section into a child,
    // otherwise the next step could no longer move it out again.
    return { last, peer, keepOwner: true }
  }
  return { last, peer }
}
