import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { EditorState, NodeSelection, type Selection, type Transaction } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { StepMap } from '@tiptap/pm/transform'
import { hiddenHeadingSections, mapFoldPositions, movementState, remapClosedFolds } from './heading-fold'
import { changeIndent, moveLine, replaceChangedBlocks } from './lists'
import { isMediaHead, MAX_INDENT_LEVEL } from './list-depth'
import { isMedia } from './media-range-selection'
import { outlineAt, type OutlineGesture } from './outline-movement'
import { shiftSelectedTable, wholeTableSelected } from './selected-table'

interface Destination {
  rows: number
  state: EditorState
  lineCount?: number
  closed: readonly number[]
}

// A media handle picks its own line, even when that line heads an item
// containing more paragraphs. Explicit ranges already describe their extent.
export function dragLineCount(selection: Selection) {
  return selection instanceof NodeSelection && isMedia(selection.node) ? 1 : undefined
}

// A large jump over plain sibling paragraphs or items of one flat list is
// just a permutation. Avoid rebuilding the entire list once per crossed row.
// Leave the hierarchy, wrappers and clipping of partial ranges to moveLine.
function jumpSiblings(current: Destination, rows: number) {
  const { state } = current
  const { selection } = state
  if (selection.ranges.length !== 1 || selection instanceof CellSelection) return
  const gesture = { lineCount: current.lineCount }
  const outline = outlineAt(selection, gesture, 'move', undefined, { entireScope: true })
  if (!outline || outline.endAtNextLine) return
  const { lines, a, last } = outline
  const left = Math.max(0, Math.min(a, a + rows))
  const right = Math.min(lines.length - 1, Math.max(last, last + rows))
  const group = lines.slice(left, right + 1)
  if (group.some(line => line.owner || line.end !== line.order || line.quotes.length ||
      line.listPos !== lines[a].listPos)) return
  const start = lines[left].pos, end = lines[right].pos + lines[right].node.nodeSize
  if (current.closed.length && hiddenHeadingSections(state).some(fold => fold.pos < end && fold.end >= start)) return
  const rangeEnd = lines[last].pos + lines[last].node.nodeSize
  if (selection.from < lines[a].pos || selection.to > rangeEnd) return
  const delta = rows < 0 ? start - lines[a].pos : end - rangeEnd
  if (!delta) return
  const taken = group.splice(a - left, last - a + 1)
  const ordered = rows < 0 ? taken.concat(group) : group.concat(taken)
  const tr = state.tr.replaceWith(start, end, ordered.map(line => line.node))
  tr.setSelection(selection.map(tr.doc, StepMap.offset(delta))).setStoredMarks(state.storedMarks)
  return { rows: current.rows + (rows < 0 ? -group.length : group.length), state: state.apply(tr),
    lineCount: gesture.lineCount, closed: current.closed }
}

/** Rehearse a held Alt gesture without running the view, selection, history
 * or autosave plugins. Keep only nearby vertical destinations so reversing
 * direction restores the original ownership and never adopts new children. */
export function createDragMovement(editor: Editor, selection: Selection, includeDescendants: boolean,
  limits?: { minRows: number; maxRows: number; extraRows?: number }) {
  const initial = editor.state
  const closed = hiddenHeadingSections(initial).map(section => section.pos)
  const storedMarks = selection.eq(initial.selection) ? initial.storedMarks : null
  const state = closed.length
    ? movementState(initial).apply(initial.tr.setSelection(selection).setStoredMarks(storedMarks))
    : EditorState.create({ doc: initial.doc, selection, storedMarks })
  const source: Destination = { rows: 0, state, lineCount: dragLineCount(selection), closed }
  // Use the existing head-only margin for an item's first media line.
  // Shifting its wrapper would require compensating every continuation.
  const { $from } = selection
  const headOnly = source.lineCount === 1 && ($from.parent.inlineContent
    ? $from.index(-1) === 0 && $from.node(-1).childCount > 1 &&
      ['listItem', 'taskItem', 'unmarkedItem'].includes($from.node(-1).type.name)
    : isMediaHead($from.parent, $from.index()) && $from.parent.childCount > 2)
  const cache = new Map<number, Destination>()
  const existing = limits?.extraRows ? limits.maxRows - limits.extraRows : Infinity

  function vertical(rows: number) {
    const sign = rows < 0 ? -1 : 1
    let current = source
    for (const saved of cache.values()) {
      if (sign * saved.rows <= Math.abs(rows) && sign * saved.rows > sign * current.rows) current = saved
    }
    if (Math.abs(rows - current.rows) > 4 && (rows < 0 || current.rows < existing)) {
      const jump = jumpSiblings(current, rows - current.rows)
      if (jump) {
        remember(jump)
        if (rows <= existing) return jump
        current = jump
      }
    }
    while (Math.abs(current.rows) < Math.abs(rows)) {
      // Only fill the remaining distance after reaching the actual last
      // row. An intervening structural boundary must still stop the drag.
      const gesture: OutlineGesture = { lineCount: current.lineCount,
        extraRows: current.rows >= existing ? rows - current.rows : 0 }
      let next = current.state
      let positions = current.closed
      const view = { dispatch(tr: Transaction) {
        next = next.apply(tr)
        if (positions.length) positions = mapFoldPositions(tr, positions)
      } }
      if (!moveLine(editor, sign, gesture, { state: next, view })) break
      // A whole branch may cross a folded boundary in a single step.
      // Keep the last reachable position instead of discarding the gesture.
      const nextRows = current.rows + sign * (gesture.peerRows ?? 1)
      if (limits && (nextRows < limits.minRows || nextRows > limits.maxRows)) break
      current = { state: next, rows: nextRows, lineCount: gesture.lineCount, closed: positions }
      remember(current)
    }
    return current
  }

  function remember(destination: Destination) {
    cache.set(destination.rows, destination)
    if (cache.size > 32) cache.delete(cache.keys().next().value!)
  }

  function plan(rows: number, indent: number) {
    const transaction = initial.tr
    if (!editor.isEditable || editor.state.doc !== initial.doc || selection.$from.doc !== initial.doc ||
        selection instanceof CellSelection && !wholeTableSelected(state))
      return { transaction, rows: 0, indent: 0 }
    const safeRows = limits ? Math.max(limits.minRows, Math.min(rows, limits.maxRows)) : rows
    const moved = vertical(Math.trunc(safeRows))
    const gesture: OutlineGesture = { lineCount: moved.lineCount }
    let next = moved.state
    let positions = moved.closed
    let shifted = 0
    const direction = indent < 0 ? -1 : 1
    while (Math.abs(shifted) < Math.min(MAX_INDENT_LEVEL, Math.abs(Math.trunc(indent)))) {
      const before = next
      const dispatch = (tr: Transaction) => {
        next = before.apply(tr)
        if (positions.length) positions = mapFoldPositions(tr, positions)
      }
      if (!shiftSelectedTable({ state: before, dispatch }, direction))
        changeIndent(editor, direction, includeDescendants && !headOnly, undefined, gesture,
          { state: before, view: { dispatch } })
      if (next.doc === before.doc) break
      shifted += direction
    }
    // Retain the moved model nodes for active players. Only the final change
    // enters the document and a single undo returns to the pre-drag selection.
    replaceChangedBlocks(transaction, next.doc)
    if (transaction.docChanged) {
      transaction.setSelection(next.selection.getBookmark().resolve(transaction.doc)).setStoredMarks(next.storedMarks)
      remapClosedFolds(transaction, closed, positions)
      closeHistory(transaction)
    }
    return { transaction, rows: moved.rows, indent: shifted }
  }
  return { plan }
}
