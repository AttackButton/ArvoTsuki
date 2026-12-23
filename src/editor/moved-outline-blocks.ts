import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { AllSelection, NodeSelection, TextSelection, type Transaction } from '@tiptap/pm/state'
import { MediaRangeSelection } from './media-range-selection'
import { DisjointTextSelection } from './disjoint-text-selection'
import { branchOffset } from './list-depth'
import { consecutiveLists } from './list-ordinals'
import { inheritListFormat, relocate } from './relocate-outline'

export interface OutlineRow {
  node: PMNode
  pos: number
  // Inherited column of the original item and visible column of its head.
  base: number
  level: number
  owner: OutlineRow | null
  list: PMNode | null
  listPos: number
  index: number
  model: string | null
  // Quotes and their optional margin wrappers, outermost first.
  quotes: readonly PMNode[]
  headCount: number
  // Additional visual indentation requested for this line during a horizontal move.
  shift?: number
  // Ownership after the move. The renderer fills the position in this parent's content.
  children: OutlineRow[]
  parent: OutlineRow | null
  offset: number
}

/** End of the row itself, before any continuation blocks or nested lists. */
export function rowEnd(row: OutlineRow) {
  if (!row.headCount) return row.pos + row.node.nodeSize
  let end = row.pos + 1
  for (let i = 0; i < row.headCount; i++) end += row.node.child(i).nodeSize
  return end
}

// A selection ending immediately before the first character of the next
// paragraph moves only the preceding rows. A selected empty paragraph has
// one possible offset, so that boundary does include the empty paragraph.
export function textRangeRows(lines: readonly OutlineRow[], selection: DisjointTextSelection) {
  return selection.spans.map(({ from, to }) => {
    const first = lines.findLastIndex(line => line.pos <= from)
    const $to = selection.$head.doc.resolve(to)
    // A block ends at the position where the next row begins. Ctrl-picking
    // a card must not move that next row with it.
    const upper = to - Number(!$to.parent.inlineContent)
    let last = lines.findLastIndex(line => line.pos <= upper)
    let end = to
    if (last > first && $to.parent.inlineContent && $to.parentOffset === 0 && $to.parent.content.size > 0) {
      const row = lines[--last]
      const tail = row.headCount ? row.node.child(row.headCount - 1) : row.node
      end = rowEnd(row) - Number(tail.isTextblock)
    }
    return { first, last, from, to, end }
  })
}

function renderRow(row: OutlineRow, base: number, inherited: string | null, defaults: string): PMNode {
  const source = row.node
  const shift = row.shift ?? 0
  if (!row.headCount) {
    const sourceModel = row.model ?? defaults
    const node = sourceModel === (inherited ?? defaults) ? source : inheritListFormat(source, sourceModel)
    if (row.base + shift === base) return node
    const textLine = node.type.name === 'paragraph' || node.type.name === 'heading'
    if (textLine && row.level + shift >= base) return relocate(node, row.base, base, shift)
    // An object cannot store its own margin, and paragraphs cannot store a
    // negative one. The same unmarked wrapper used by the indent command
    // carries the missing margin when that line leaves its original owner.
    const { paragraph, unmarkedItem } = source.type.schema.nodes
    const content = textLine ? [node] : [paragraph.create(), node]
    row.offset += 1 + (textLine ? 0 : content[0].nodeSize)
    return unmarkedItem.create({ itemIndent: row.base + shift - base }, content)
  }
  const head = source.childCount === row.headCount ? source
    : source.copy(Fragment.fromArray(source.content.content.slice(0, row.headCount)))
  const item = relocate(head, row.base, base, shift)
  const childBase = base + branchOffset(item, base)
  const tail = renderOutline(row.children, childBase, inherited, defaults, item.content.size, row.quotes.length)
  const content = item.content.append(tail)
  if (source.sameMarkup(item) && source.content.eq(content)) return source
  return item.copy(content)
}

/** Build consecutive siblings into list segments at their new depth. Row
 * offsets point just before each node in its owner's content, including the
 * opening token of any list wrapper and the head of a containing item. */
export function renderOutline(rows: OutlineRow[], base: number, inherited: string | null, defaults: string,
  headSize = 0, quoteDepth = 0): Fragment {
  const blocks: PMNode[] = []
  let pos = headSize
  for (let i = 0; i < rows.length;) {
    const first = rows[i]
    const quote = first.quotes[quoteDepth]
    if (quote) {
      let end = i + 1
      while (end < rows.length && rows[end].quotes[quoteDepth] === quote) end++
      const quoted = rows.slice(i, end)
      const prefix = quote.type.name === 'unmarkedItem' ? Fragment.from(quote.firstChild) : Fragment.empty
      const children = renderOutline(quoted, base + branchOffset(quote, base), inherited, defaults, prefix.size, quoteDepth + 1)
      const block = quote.copy(prefix.append(children))
      for (const row of quoted) row.offset += pos + 1
      blocks.push(quote.eq(block) ? quote : block)
      pos += block.nodeSize
      i = end
      continue
    }
    const list = first.list
    if (!list) {
      first.offset = pos
      const node = renderRow(first, base, inherited, defaults)
      pos += node.nodeSize
      blocks.push(node)
      i++
      continue
    }

    // If nesting changes the inherited model, carry the previous model on
    // the list. Tasks have no list model of their own.
    const attrs = { ...list.attrs }
    if (list.type.name !== 'taskList' && !attrs.listFormat &&
      (first.model ?? defaults) !== (inherited ?? defaults)) attrs.listFormat = first.model ?? defaults
    const model = attrs.listFormat ?? inherited
    let end = i
    let firstIndex = first.index
    const items: PMNode[] = []
    while (end < rows.length && !rows[end].quotes[quoteDepth] && rows[end].listPos === first.listPos && rows[end].list) {
      firstIndex = Math.min(firstIndex, rows[end].index)
      items.push(renderRow(rows[end], base + 1, model, defaults))
      end++
    }
    if (list.type.name === 'orderedList') attrs.start += firstIndex
    const run = list.type.create(attrs, items, list.marks)
    const left = blocks.at(-1)
    const previous = rows[i - 1]
    const join = left && previous.list && previous.level === first.level &&
      previous.pos + previous.node.nodeSize + 2 !== first.pos &&
      consecutiveLists(left, run) && left.attrs.markerWidth === run.attrs.markerWidth
    if (join) {
      blocks[blocks.length - 1] = left.copy(left.content.append(run.content))
      pos--
    } else {
      blocks.push(list.eq(run) ? list : run)
      pos++
    }
    for (let n = 0; i < end; i++, n++) {
      rows[i].offset = pos
      pos += items[n].nodeSize
    }
    pos++
  }
  return Fragment.fromArray(blocks)
}

interface OutlineWindow {
  container: PMNode
  scope: number
  first: number
  end: number
  start: number
  base: number
  model: string | null
  explicit: boolean
  endAtNextLine: boolean
  lines: OutlineRow[]
}

export function absolutePosition(line: OutlineRow, start: number) {
  let pos = start + line.offset
  for (let owner = line.parent; owner; owner = owner.parent) pos += owner.offset + 1
  return pos
}

/** Replace only the changed blocks. Rendering records each row's new offset. */
export function replaceOutline(tr: Transaction, outline: OutlineWindow, roots: OutlineRow[], defaults: string) {
  const { container, first, end, start } = outline
  const content = renderOutline(roots, outline.base, outline.model, defaults)
  if (!container.canReplace(first, end, content)) return false
  let left = 0, right = end - first, outputEnd = content.childCount
  let from = start
  // A heading can have the same text and attributes as its neighbor.
  // Keep its identity with its body so fold mapping also works on undo.
  while (left < right && left < outputEnd && container.child(first + left) === content.child(left)) {
    from += container.child(first + left).nodeSize
    left++
  }
  while (right > left && outputEnd > left && container.child(first + right - 1) === content.child(outputEnd - 1)) {
    right--
    outputEnd--
  }
  if (left < right || left < outputEnd) {
    let to = from
    for (let index = left; index < right; index++) to += container.child(first + index).nodeSize
    tr.replaceWith(from, to, content.content.slice(left, outputEnd))
  }
  return true
}

/** Preserve the offset inside each selected line, including through wrapper changes. */
export function applyOutline(tr: Transaction, outline: OutlineWindow, roots: OutlineRow[], defaults: string,
  source: OutlineRow, endpoint: OutlineRow): boolean {
  const { start } = outline
  const selection = tr.selection
  if (!replaceOutline(tr, outline, roots, defaults)) return false
  if (selection instanceof AllSelection) {
    tr.setSelection(new AllSelection(tr.doc))
    return true
  }
  if (selection instanceof DisjointTextSelection) {
    const positions = new Map<number, number>()
    for (const { first, last, from, to, end } of textRangeRows(outline.lines, selection)) {
      const a = outline.lines[first], b = outline.lines[last]
      positions.set(from, absolutePosition(a, start) + from - a.pos)
      positions.set(to, absolutePosition(b, start) + end - b.pos)
    }
    tr.setSelection(selection.mapPositions(tr.doc, pos => positions.get(pos)!))
    return true
  }
  const startPos = outline.explicit ? Math.max(source.pos, selection.from) : selection.from
  let endPos = selection.to
  if (outline.endAtNextLine) {
    // The range stops at column zero of the next, unselected row.
    const last = endpoint.headCount ? endpoint.node.child(endpoint.headCount - 1) : endpoint.node
    endPos = rowEnd(endpoint) - Number(last.isTextblock)
  } else if (outline.explicit) {
    endPos = Math.min(endPos, rowEnd(endpoint))
  }
  const from = absolutePosition(source, start) + startPos - source.pos
  const to = absolutePosition(endpoint, start) + endPos - endpoint.pos
  const forward = selection.anchor <= selection.head
  const anchor = forward ? from : to, head = forward ? to : from
  if (selection instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, from))
  else if (selection instanceof MediaRangeSelection || !tr.doc.resolve(head).parent.inlineContent ||
    !tr.doc.resolve(anchor).parent.inlineContent) tr.setSelection(MediaRangeSelection.create(tr.doc, anchor, head))
  else tr.setSelection(TextSelection.create(tr.doc, anchor, head))
  return true
}
