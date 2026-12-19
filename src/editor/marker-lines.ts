import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { ReplaceStep, StepMap } from '@tiptap/pm/transform'
import { hasPickedMarkers, inlineLineBreaks, pickedLinePositions, setPickedLines } from './line-selection'

/** Boundaries to promote to paragraphs for this marker edit. Consecutive
 * untouched lines can keep their original inline breaks and Markdown. */
export function markerLineBreaks(state: Pick<EditorState, 'doc' | 'selection'>) {
  const picked = pickedLinePositions(state)
  if (hasPickedMarkers(state)) return { breaks: [], hasContinuation: false, multiple: picked.length > 1 }

  const breaks = new Set<number>()
  let first: number | undefined
  let multiple = false
  let hasContinuation = false
  function inspect(block: PMNode, pos: number, from: number, to: number) {
    if (block.type.name !== 'paragraph' && block.type.name !== 'heading') return
    const start = pos + 1
    let lineStart = start
    let previousBreak: number | undefined
    function line(end: number, nextBreak?: number) {
      // A caret immediately before a break belongs to the ending line. A
      // range ending just after that break excludes the following line.
      if (from > end || (from === to ? to < lineStart : to <= lineStart)) return
      if (first === undefined) first = lineStart
      else if (first !== lineStart) multiple = true
      if (previousBreak !== undefined) {
        breaks.add(previousBreak)
        hasContinuation = true
      }
      if (nextBreak !== undefined) breaks.add(nextBreak)
    }
    for (const { offset, width } of inlineLineBreaks(block)) {
      const at = start + offset
      // A DOM offset between CR and LF belongs after the displayed newline.
      if (width === 2) {
        if (from === at + 1) from++
        if (to === at + 1) to++
      }
      line(at, at)
      previousBreak = at
      lineStart = at + width
      if (lineStart > to) return
    }
    line(start + block.content.size)
  }
  if (picked.length) {
    for (const pos of picked) {
      const block = state.doc.nodeAt(pos)
      if (block) inspect(block, pos, pos, pos + block.nodeSize)
    }
  } else {
    for (const { $from, $to } of state.selection.ranges) {
      if ($from.sameParent($to) && $from.parent.isTextblock) {
        inspect($from.parent, $from.before(), $from.pos, $to.pos)
      } else {
        state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
          if (!node.isTextblock) return true
          inspect(node, pos, $from.pos, $to.pos)
          return false
        })
      }
    }
  }
  return { breaks: [...breaks].sort((a, b) => a - b), hasContinuation, multiple }
}

export function splitMarkerLines(tr: Transaction, breaks: readonly number[], picked: readonly number[] = []) {
  if (!breaks.length) return StepMap.empty
  const { doc, selection, storedMarks } = tr
  const ranges: number[] = []
  const newPicks: number[] = []
  let delta = 0
  function record(at: number, width: number) {
    ranges.push(at, 1, 2)
    if (width === 2) ranges.push(at + 1, 1, 0)
    if (picked.length) newPicks.push(at + delta + 1)
    delta += 2 - width
  }
  if (breaks.length <= 2) {
    // A single line requires at most two splits. Keep the surrounding
    // paragraph content outside the edit, also for other editor plugins.
    for (const at of breaks) record(at, doc.resolve(at).nodeAfter?.text?.startsWith('\r\n') ? 2 : 1)
    for (let i = breaks.length - 1; i >= 0; i--) {
      const at = breaks[i]
      const $at = tr.doc.resolve(at)
      const shell = $at.parent.copy(Fragment.empty)
      const split = new Slice(Fragment.fromArray([shell, shell]), 1, 1)
      if ($at.nodeAfter?.text?.startsWith('\r\n')) tr.delete(at + 1, at + 2)
      tr.step(new ReplaceStep(at, at + 1, split))
    }
  } else {
    // Thousands of individual steps would retain thousands of progressively
    // larger document fragments in the transaction. Build the replacement
    // in one pass, reusing nodes outside the selected inline boundaries.
    let next = 0
    function append(node: PMNode, pos: number, output: PMNode[]) {
      if (next === breaks.length || breaks[next] >= pos + node.nodeSize) {
        output.push(node)
        return
      }
      if (!node.isTextblock) {
        const children: PMNode[] = []
        node.forEach((child, offset) => append(child, pos + 1 + offset, children))
        output.push(node.copy(Fragment.fromArray(children)))
        return
      }
      let inline: PMNode[] = []
      node.forEach((child, offset) => {
        const start = pos + 1 + offset
        let keptFrom = 0
        while (next < breaks.length && breaks[next] < start + child.nodeSize) {
          const at = breaks[next++]
          const cut = at - start
          if (cut > keptFrom) inline.push(child.cut(keptFrom, cut))
          const width = child.text?.startsWith('\r\n', cut) ? 2 : 1
          record(at, width)
          output.push(node.copy(Fragment.fromArray(inline)))
          inline = []
          keptFrom = cut + width
        }
        if (keptFrom < child.nodeSize) inline.push(keptFrom ? child.cut(keptFrom) : child)
      })
      output.push(node.copy(Fragment.fromArray(inline)))
    }
    const first = doc.resolve(breaks[0])
    const last = doc.resolve(breaks[breaks.length - 1])
    const depth = Math.min(first.depth - 1, first.sharedDepth(last.pos))
    const parent = first.node(depth)
    const from = first.before(depth + 1)
    const output: PMNode[] = []
    let pos = from
    for (let i = first.index(depth); i <= last.index(depth); i++) {
      const child = parent.child(i)
      append(child, pos, output)
      pos += child.nodeSize
    }
    tr.replaceWith(from, pos, output)
  }
  // Preserve character offsets through the batch replacement. Only separators
  // change size, and each one becomes the end and start tokens of two blocks.
  const mapping = new StepMap(ranges)
  tr.setSelection(selection.map(tr.doc, mapping))
  if (picked.length) {
    for (const pos of picked) newPicks.push(mapping.map(pos))
    setPickedLines(tr, newPicks.sort((a, b) => a - b))
  }
  if (storedMarks) tr.setStoredMarks(storedMarks)
  return mapping
}
