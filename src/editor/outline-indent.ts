import { closeHistory } from '@tiptap/pm/history'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { absolutePosition, applyOutline, replaceOutline, textRangeRows, type OutlineRow } from './moved-outline-blocks'
import { DisjointTextSelection } from './disjoint-text-selection'
import { foldedLast } from './fold-indent'
import { headBase, lineDepth, outlineScope } from './list-depth'
import { hasPickedMarkers, pickedLinePositions, setPickedLines } from './line-selection'
import { branchEnd, hasOutlineRange, outlineAt, type OutlineGesture } from './outline-movement'
import type { IndentTarget } from './pending-list'

function indentPickedMarkers({ state, view }: IndentTarget, direction: 1 | -1, includeDescendants: boolean, defaults: string,
  folds?: ReadonlyMap<number, number>) {
  const picks = pickedLinePositions(state).map(pos => {
    const $start = state.doc.resolve(pos)
    return { pos, level: lineDepth($start, $start.nodeAfter!), end: folds?.get(pos) }
  }).sort((a, b) => a.pos - b.pos)
  const anchor = { pos: state.selection.anchor }, head = { pos: state.selection.head }
  const points = [...picks, anchor, head].sort((a, b) => a.pos - b.pos)
  // A cell or quotation can have its own picks alongside markers in the note.
  const groups = new Map<number, { depth: number; picks: typeof picks }>()
  for (const pick of picks) {
    const $pos = state.doc.resolve(pick.pos + 1)
    const depth = outlineScope($pos)
    const start = $pos.start(depth)
    if (!groups.has(start)) groups.set(start, { depth, picks: [] })
    groups.get(start)!.picks.push(pick)
  }

  const tr = state.tr
  // Moving a parent may already shift a selected marker inside its table
  // or quotation. Reconcile each inner scope to the original target level.
  for (const group of [...groups.values()].sort((a, b) => a.depth - b.depth)) {
    const wanted = new Map(group.picks.map(pick => [pick.pos, pick]))
    const caret = TextSelection.create(tr.doc, group.picks[0].pos + 1)
    const depth = outlineScope(caret.$head)
    const outline = outlineAt(caret, undefined, 'indent', { depth, lastMarker: group.picks.at(-1)!.pos })
    if (!outline) return false
    const roots: OutlineRow[] = []
    let last = -1
    for (const line of outline.lines) {
      const pos = line.pos + Number(line.headCount > 0)
      const original = wanted.get(pos)
      if (original !== undefined) {
        wanted.delete(pos)
        if (direction < 0 && original.level <= Number(!!line.list)) return false
        if (original.level + direction !== line.level && line.order > last) {
          last = original.end !== undefined ? foldedLast(outline.lines, line.order, original.end, outline.extend)
            : includeDescendants ? branchEnd(outline.lines, line, 'indent', outline.extend) : line.order
          for (let i = line.order; i <= last; i++) outline.lines[i].shift = original.level + direction - line.level
        }
      }
      line.parent = line.owner
      if (line.parent) line.parent.children.push(line)
      else roots.push(line)
    }
    if (wanted.size) return false
    const firstStep = tr.steps.length
    if (!replaceOutline(tr, outline, roots, defaults)) return false

    // Replacing a list maps positions in it to its boundary. The rendered
    // offsets keep all picks and the caret, even on a Ctrl-deselected item.
    const end = caret.$head.posAtIndex(outline.end, depth)
    const mapping = tr.mapping.slice(firstStep)
    let index = 0
    for (const point of points) {
      while (index + 1 < outline.lines.length && outline.lines[index + 1].pos <= point.pos) index++
      const row = outline.lines[index]
      point.pos = point.pos >= row.pos && point.pos < end
        ? absolutePosition(row, outline.start) + point.pos - row.pos : mapping.map(point.pos)
    }
  }
  if (!tr.docChanged) return false
  tr.setSelection(TextSelection.create(tr.doc, anchor.pos, head.pos))
  setPickedLines(tr, picks.map(pick => pick.pos), true)
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}

/** Keep Tab's normal nesting/promotion in Markdown. Per-item margins and
 * ordinary paragraphs can extend the visual group beyond those list nodes.
 * Reconcile their columns in the same transaction as that structural edit. */
export function indentOutline(target: IndentTarget, direction: 1 | -1, includeDescendants: boolean,
  gesture: OutlineGesture | undefined, defaults: () => string, indent: (target: IndentTarget) => boolean,
  folds?: ReadonlyMap<number, number>) {
  const { state, view } = target
  if (hasPickedMarkers(state)) return indentPickedMarkers(target, direction, includeDescendants, defaults(), folds)
  if (!folds && !includeDescendants && !hasOutlineRange(state.selection)) return indent(target)
  const before = outlineAt(state.selection, folds ? { lineCount: 1 } : gesture, 'indent')
  if (!before) return indent(target)
  const head = before.lines[before.a]
  const selected = state.selection instanceof DisjointTextSelection
    ? new Set(textRangeRows(before.lines, state.selection).flatMap(({ first, last }) =>
        before.lines.slice(first, last + 1).map(line => line.order))) : null
  if (folds) {
    for (let i = before.a; i <= before.b; i++) {
      const row = before.lines[i]
      const end = folds.get(row.pos + Number(!!row.headCount))
      if (end === undefined) continue
      const last = foldedLast(before.lines, i, end, before.extend)
      before.last = Math.max(before.last, last)
      if (selected) for (let j = i; j <= last; j++) selected.add(j)
    }
    before.adjustedBranch = true
    if (gesture) gesture.lineCount = before.last - before.a + 1
  }
  const count = before.last - before.a + 1
  const inSelection = (i: number) => selected ? selected.has(i) : i >= before.a && i <= before.last
  if ((before.explicit || folds) && direction < 0 && before.lines.some(line =>
    inSelection(line.order) && line.level <= Number(!!line.list))) return false
  let tr: Transaction = state.tr
  // Native list promotion works on text endpoints in the same list. For an
  // object boundary, transform the chosen rows without inventing a caret.
  const listRange = state.selection instanceof TextSelection && !before.endAtNextLine &&
    head.list && before.lines[before.b].list === head.list
  if ((!before.explicit || listRange) && (!folds || state.selection instanceof TextSelection))
    indent({ state, view: { dispatch(transaction) { tr = transaction } } })
  if (direction > 0 && tr.docChanged) {
    // Moving a former parent left can push a stored head margin past the
    // visible left edge. Start this Tab at the displayed column. Adjust the
    // head only: the native list step already moved its structural children.
    let moved: ReturnType<typeof outlineAt>
    for (let i = before.a; i <= before.last; i++) {
      const source = before.lines[i]
      const raw = Number(source.node.attrs.lineIndent ?? 0)
      if (raw >= 0 || !inSelection(i)) continue
      const minimum = -headBase(source.node, source.base)
      if (raw >= minimum) continue
      moved ??= outlineAt(tr.selection, { lineCount: count })
      const row = moved?.lines[moved.a + i - before.a]
      if (row && row.node.attrs.lineIndent === raw) tr.setNodeAttribute(row.pos, 'lineIndent', minimum)
    }
  }
  if (!before.explicit && !before.adjustedBranch && tr.docChanged) {
    view.dispatch(tr)
    return true
  }
  // Text inside a stand-alone code block retains its editor-specific keys.
  // A marked line may have only a local head offset, which has no native
  // list promotion at the root, but can still spend one visual step.
  if (!before.explicit && !tr.docChanged && !head.headCount && !['paragraph', 'heading'].includes(head.node.type.name)) return false
  if (!tr.docChanged && direction < 0 && before.a === before.b && head.level <= Number(!!head.list)) return false
  const after = tr.docChanged ? outlineAt(tr.selection, { lineCount: count }) : before
  if (!after) return false
  let adjusted = false
  const roots: OutlineRow[] = []
  for (const line of after.lines) {
    // Tab preserves the order of logical lines even when it splits or joins
    // lists. Anchor the two local windows to the cursor, including duplicates
    // and empty paragraphs without relying on their text or object identity.
    const i = before.a + line.order - after.a
    const original = before.lines[i]
    if (original) {
      const inGroup = inSelection(i)
      const level = Math.max(Number(!!line.list), original.level + (inGroup ? direction : 0))
      line.shift = level - line.level
      adjusted ||= line.shift !== 0
    }
    line.parent = line.owner
    if (line.parent) line.parent.children.push(line)
    else roots.push(line)
  }
  if (adjusted && !applyOutline(tr, after, roots, defaults(), after.lines[after.a], after.lines[after.b])) return false
  if (!tr.docChanged) return false
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}
