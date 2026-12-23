import type { Selection } from '@tiptap/pm/state'
import { foldTextStart } from './heading-boundary'
import type { hiddenHeadingSections } from './heading-fold'
import type { OutlineLine } from './outline-movement'

export type ClosedSections = ReturnType<typeof hiddenHeadingSections>
type Run = { first: number; last: number; heading: boolean }
type FoldedRows = (Run | undefined)[]

// Shift+Down stops at offset zero of the next line. If that line is blank,
// moving this one heading must leave it available as the first destination.
export function endsAtFoldBoundary(selection: Selection, closed: ClosedSections = []) {
  return closed.some(section => section.node.type.name === 'heading' &&
    selection.from === foldTextStart(section) && selection.$to.before() === section.end)
}

export function containsFoldedHeading(folds: FoldedRows, first: number, last: number) {
  for (let i = first; i <= last && i < folds.length; i++) {
    const run = folds[i]
    if (run?.heading) return true
    if (run) i = run.last
  }
  return false
}

// Give every hidden row the same visible representative. Section positions
// can refer to either the item or its leading heading. Nested controls move
// with their outer section and do not count as additional drop targets.
export function foldedRows(lines: OutlineLine[], closed: ClosedSections) {
  const rows: FoldedRows = []
  let first = 0
  for (const { pos, end, node } of closed) {
    while (first < lines.length && lines[first].pos + Number(!!lines[first].headCount) < pos) first++
    if (first === lines.length) break
    if (lines[first].pos > pos) continue
    let last = first
    while (last + 1 < lines.length && lines[last + 1].pos < end) last++
    const run = { first, last, heading: node.type.name === 'heading' }
    for (; first <= last; first++) rows[first] = run
  }
  return rows
}

export function foldedLast({ a, last, explicit }: { a: number; last: number; explicit: boolean }, folds: FoldedRows) {
  if (!explicit && folds[a]) return folds[a].last
  return folds[last]?.last ?? last
}

// List branches still depend on the indentation of the next row. Headings
// have a saved end (mapLimits), so moving next to one cannot adopt that row.
export function capturesNext(root: OutlineLine, next: OutlineLine, blank: boolean) {
  if (root.owner && (next.order <= root.owner.order || next.order > root.owner.end)) return false
  return root.list && !blank && root.quotes.length === next.quotes.length && !next.node.type.spec.isolating &&
    next.level - Number(!!next.list) >= root.level
}

// A section may stop inside a list branch or extend beyond its own parent.
// Moving it in either case would silently detach subitems from their owner.
function keepsParents(lines: OutlineLine[], first: number, last: number) {
  const owner = lines[first].owner
  const nextOwner = lines[last + 1]?.owner
  return (!owner || last <= owner.end) && (!nextOwner || nextOwner.order < first)
}

export function foldedStep(lines: OutlineLine[], folds: FoldedRows,
  first: number, last: number, direction: -1 | 1, branchEnd: (lines: OutlineLine[], line: OutlineLine) => number) {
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
  if (adjacent?.heading || containsFoldedHeading(folds, first, last)) {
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
  } else if (source.list && folds[first] && (!adjacent || direction < 0)) {
    // A sibling's visible continuations can be outside its list wrapper.
    // Leaving them behind would make them part of the closed branch.
    let start = next
    while (direction < 0 && start > 0 && lines[start].level - Number(!!lines[start].list) >= source.level) start--
    const other = lines[start]
    if (other.list && other.level === source.level && !folds[start]) {
      const end = branchEnd(lines, other)
      if (direction > 0 || end === next) peer = { first: start, last: end }
    }
  }
  return { last, peer }
}
