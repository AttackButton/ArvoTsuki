import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { Mapping, StepMap } from '@tiptap/pm/transform'
import { inlineLineBreaks } from './line-selection'
import { branchOffset, isList, isMovableHead } from './list-depth'
import { gutterMeasures } from './marker-gutter'
import { relocate } from './relocate-outline'

// Each gap includes the redundant separators. Keep the separator following
// a surviving line if there is another surviving line below it.
function cleanTextblock(node: PMNode, pos: number, keepFirst: boolean, changes: number[]) {
  const text = node.textBetween(0, node.content.size, '', '\ufffc')
  let from = 0, lastEnd = -1, afterLast = 0, count = 0
  const gaps: { from: number; to: number }[] = []
  function line(end: number, width: number) {
    if (!(keepFirst && from === 0) && !text.slice(from, end).trim()) count++
    else {
      if (afterLast < from) gaps.push({ from: afterLast, to: from })
      lastEnd = end
      afterLast = end + width
    }
    from = end + width
  }
  for (const br of inlineLineBreaks(node)) line(br.offset, br.width)
  line(node.content.size, 0)
  if (!count) return { node, count }
  if (lastEnd === -1) {
    changes.push(pos, node.nodeSize, 0)
    return { node: null, count }
  }
  if (lastEnd < node.content.size) gaps.push({ from: lastEnd, to: node.content.size })
  const content: PMNode[] = []
  let index = 0
  node.forEach((child, offset) => {
    const end = offset + child.nodeSize
    let start = offset
    while (index < gaps.length && gaps[index].from < end) {
      const gap = gaps[index]
      if (start < gap.from) content.push(child.cut(start - offset, gap.from - offset))
      start = gap.to
      if (start > end) break
      index++
    }
    if (start < end) content.push(start === offset ? child : child.cut(start - offset))
  })
  for (const gap of gaps) changes.push(pos + 1 + gap.from, gap.to - gap.from, 0)
  return { node: node.copy(Fragment.fromArray(content)), count }
}

// A promoted paragraph with a negative margin (or an indented object) may
// acquire a new wrapper. Its opening and closing tokens shift the caret.
function mapWrappers(before: PMNode, after: PMNode, pos: number, ranges: number[]) {
  if (before.nodeSize === after.nodeSize) return
  if (before.type !== after.type) {
    ranges.push(pos, 0, after.nodeSize - before.nodeSize - 1, pos + before.nodeSize, 0, 1)
    return
  }
  before.forEach((child, offset, i) => mapWrappers(child, after.child(i), pos + 1 + offset, ranges))
}

/** Remove whole logical lines in one undo step. Rebuild only changed
 * containers, retaining lists and the original positions of their markers. */
export function removeBlankLinesTransaction(state: EditorState): { tr: Transaction; count: number } {
  const { doc, tr } = state
  const changes: number[] = []
  const wrappers = new Mapping()
  let count = 0

  function clean(node: PMNode, pos: number, destination: number, depth: number, keepFirst = false): PMNode[] {
    const kind = node.type.name
    if (kind === 'paragraph' || kind === 'heading') {
      const result = cleanTextblock(node, pos, keepFirst || !!node.attrs.headingId, changes)
      count += result.count
      return result.node ? [result.node] : []
    }
    if (node.isLeaf || node.isTextblock) return [node]
    const marked = kind === 'listItem' || kind === 'taskItem'
    const group = kind === 'unmarkedItem'
    const objectHead = (marked || group) && isMovableHead(node, 1)
    const base = depth + Number(isList(kind)) + branchOffset(node, depth)
    const previous = changes.length, before = count
    const children: PMNode[] = []
    let lift = false, next = destination + 1
    node.forEach((child, offset, index) => {
      // The first paragraph of a marked row or a wrapped object is required
      // even if only the marker or the object is visible.
      const required = index === 0 && (marked || objectHead)
      const blocks = clean(child, pos + 1 + offset, next, base, required)
      if (group && objectHead && index === 1 && !blocks.length) {
        // Removing an empty quotation also removes its invisible spacer.
        children.length = 0
        changes.splice(previous, 0, pos + 1, node.firstChild!.nodeSize, 0)
        lift = true
        next = destination
      }
      if (group && index === 0 && !blocks.length) {
        lift = true
        next = destination
      }
      for (const block of blocks) {
        children.push(block)
        next += block.nodeSize
      }
    })
    if (before === count) return [node]
    if (!children.length) {
      changes.length = previous
      if (kind === 'blockquote' || group) {
        changes.push(pos, node.nodeSize, 0)
        return []
      }
      // A note or table cell must have an insertion point. Running the
      // command again on that empty paragraph must be a no-op.
      const empty = state.schema.nodes.paragraph.create()
      if (node.content.content.some(child => child.eq(empty))) count--
      if (before === count) return [node]
      changes.push(pos + 1, node.content.size, empty.nodeSize)
      return [node.copy(Fragment.from(empty))]
    }
    if (lift) {
      // The owner was a blank line. Its continuations keep the indentation
      // supplied by this wrapper, including signed margins inside lists.
      changes.splice(previous, 0, pos, 1, 0)
      changes.push(pos + node.nodeSize - 1, 1, 0)
      const head = children[0]
      if (node.attrs.markerGutter && (head.type.name === 'paragraph' || head.type.name === 'heading')) {
        // A previously removed marker may have occupied more than one
        // standard step. Let the first continuation carry its measured width.
        const attrs = { markerGutter: gutterMeasures(node.attrs.markerGutter), itemIndent: base - depth - 1, lineIndent: head.attrs.indent }
        if (head.attrs.indent) children[0] = head.type.create({ ...head.attrs, indent: 0 }, head.content, head.marks)
        const row = node.type.create(attrs, children)
        wrappers.appendMap(new StepMap([destination, 0, 1, destination + row.content.size, 0, 1]))
        return [row]
      }
      const ranges: number[] = []
      const promoted = children.map(child => {
        const moved = relocate(child, base, depth, 0, true)
        mapWrappers(child, moved, destination, ranges)
        destination += child.nodeSize
        return moved
      })
      if (ranges.length) wrappers.appendMap(new StepMap(ranges))
      return promoted
    }
    const result = node.copy(Fragment.fromArray(children))
    if (marked && !objectHead && isMovableHead(result, 1)) {
      // An empty marked line followed directly by a block object normally
      // lends it the marker. Keep a previously separate object on its own row.
      const object = children[1]
      const row = state.schema.nodes.unmarkedItem.create(null, [state.schema.nodes.paragraph.create(), object])
      const ranges: number[] = []
      mapWrappers(object, row, destination + 1 + children[0].nodeSize, ranges)
      wrappers.appendMap(new StepMap(ranges))
      return [node.copy(result.content.replaceChild(1, row))]
    }
    return [result]
  }

  const [result] = clean(doc, -1, -1, 0)
  if (!count) return { tr, count }
  let left = 0, right = doc.childCount, end = result.childCount
  let from = 0, to = doc.content.size
  while (left < end && doc.child(left) === result.child(left)) from += doc.child(left++).nodeSize
  while (right > left && end > left && doc.child(right - 1) === result.child(end - 1)) {
    to -= doc.child(--right).nodeSize
    end--
  }
  tr.replaceWith(from, to, result.content.content.slice(left, end))
  const selection = state.selection.getBookmark().map(new StepMap(changes)).map(wrappers).resolve(tr.doc)
  tr.setSelection(selection)
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  return { tr: closeHistory(tr), count }
}
