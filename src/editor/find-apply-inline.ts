import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { ReplaceStep, StepMap } from '@tiptap/pm/transform'
import { hasPickedMarkers, pickedLinePositions, setPickedLines } from './line-selection'

/** Nonoverlapping inline changes in original document order. */
export interface InlineEdit { from: number; to: number; content: Fragment; changesText: boolean }

// A batch of marks rebuilds the fragment but keeps every character in place.
// A normal replacement map would move the other panes' cursors to its end,
// including on undo. Use the same identity map as individual mark steps.
class InlineFormatStep extends ReplaceStep {
  override getMap() { return StepMap.empty }
  override invert(doc: PMNode): InlineFormatStep {
    return new InlineFormatStep(this.from, this.to, doc.slice(this.from, this.to))
  }
  override merge() { return null }
}

/** A transaction retains every intermediate document. For a large batch,
 * rebuild touched paragraphs in one pass instead of retaining a copy of a
 * multi-megabyte paragraph for every individual replacement or added mark. */
export function applyInlineBatch(state: EditorState, tr: Transaction, edits: InlineEdit[]) {
  if (!edits.length) return
  let editIndex = 0
  const ranges: number[] = []

  function rebuild(node: PMNode, start: number): PMNode {
    if (!node.isTextblock) {
      const children: PMNode[] = []
      node.forEach((child, offset) => {
        const pos = start + offset
        const edit = edits[editIndex]
        children.push(edit && edit.from < pos + child.nodeSize ? rebuild(child, pos + 1) : child)
      })
      return node.copy(Fragment.fromArray(children))
    }
    const children: PMNode[] = []
    let index = 0, pos = start, childStart = start
    function read(until: number, keep: boolean) {
      while (pos < until) {
        const child = node.child(index), end = childStart + child.nodeSize, next = Math.min(end, until)
        if (keep) children.push(pos === childStart && next === end ? child : child.cut(pos - childStart, next - childStart))
        pos = next
        if (pos === end) { index++; childStart = end }
      }
    }
    const end = start + node.content.size
    for (; editIndex < edits.length && edits[editIndex].from <= end; editIndex++) {
      const edit = edits[editIndex]
      read(edit.from, true)
      read(edit.to, false)
      for (const child of edit.content.content) children.push(child)
      if (edit.changesText) ranges.push(edit.from, edit.to - edit.from, edit.content.size)
    }
    read(end, true)
    return node.copy(Fragment.fromArray(children))
  }

  const { doc } = state
  const from = doc.resolve(edits[0].from).before(1)
  const to = doc.resolve(edits.at(-1)!.to).after(1)
  const content: PMNode[] = []
  doc.forEach((node, pos) => {
    if (pos < from || pos >= to) return
    const edit = edits[editIndex]
    const changed = edit && edit.from < pos + node.nodeSize ? rebuild(node, pos + 1) : node
    content.push(changed)
  })
  const synthetic = new Slice(Fragment.fromArray(content), 0, 0)
  const BatchStep = !ranges.length && synthetic.size === to - from ? InlineFormatStep : ReplaceStep
  tr.step(new BatchStep(from, to, synthetic))
  const mapping = new StepMap(ranges)
  tr.setSelection(state.selection.map(tr.doc, mapping))
  const picked = pickedLinePositions(state)
  if (picked.length) setPickedLines(tr, picked.map(pos => mapping.map(pos)), hasPickedMarkers(state))
}
