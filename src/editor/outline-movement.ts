import type { Node as PMNode } from '@tiptap/pm/model'
import { AllSelection, NodeSelection, TextSelection, type EditorState, type Selection, type Transaction } from '@tiptap/pm/state'
import { cellAround } from '@tiptap/pm/tables'
import { MediaRangeSelection } from './media-range-selection'
import { DisjointTextSelection } from './disjoint-text-selection'
import { branchOffset, depthBefore, headBase, isList, isMediaHead, isMovableHead } from './list-depth'
import { capturesNext, endsAtFoldBoundary, foldedLast, foldedRows, foldedStep, type ClosedSections } from './folded-movement'
import { hiddenHeadingSections } from './heading-fold'
import { applyOutline, rowEnd, textRangeRows, type OutlineRow } from './moved-outline-blocks'

export interface OutlineLine extends OutlineRow {
  owner: OutlineLine | null
  order: number
  end: number
}

// A moved branch stays contiguous and keeps the selection in its first
// selected line. Its size survives wrapper changes during the same key hold.
export interface OutlineGesture {
  lineCount?: number
  peerRows?: number
  // One step for Alt+Down. A drag can reserve several rows, or none.
  extraRows?: number
}
type OutlineAction = 'move' | 'indent' | 'sort'

export function hasOutlineRange(selection: Selection) {
  return selection instanceof AllSelection || selection instanceof MediaRangeSelection || selection instanceof DisjointTextSelection ||
    (selection instanceof TextSelection && !selection.$from.sameParent(selection.$to))
}

// Read the selected blocks, their complete visual descendants and neighboring
// blocks. An outline can continue through several ordinary paragraphs.
// Media and code using the item's required empty paragraph occupy one line.
export function outlineAt(selection: Selection, gesture?: OutlineGesture, action: OutlineAction = 'move',
  markerRange?: { depth: number; lastMarker: number }, { entireScope, closed }: {
    entireScope?: boolean; closed?: ClosedSections
  } = {}) {
  if (selection instanceof DisjointTextSelection) {
    selection = MediaRangeSelection.create(selection.$head.doc, selection.spans[0].from, selection.spans.at(-1)!.to)
  }
  const all = selection instanceof AllSelection
  if (!(all || selection instanceof MediaRangeSelection || selection instanceof TextSelection || selection instanceof NodeSelection)) return
  if (selection instanceof NodeSelection && isList(selection.node.type.name)) return
  const { $from, $to } = selection
  const explicit = hasOutlineRange(selection)
  const cell = cellAround($from)
  if (cell && cell.pos !== cellAround($to)?.pos) return
  // The outer outline may have indented paragraphs after this table. A
  // caret moving or indenting a line in a cell only affects its children.
  const floor = markerRange?.depth ?? (cell ? cell.depth + 1 : 0)
  let scope = explicit ? floor : $from.depth
  while (scope > floor && ($from.node(scope).type.name !== 'blockquote' || $to.depth < scope || $to.node(scope) !== $from.node(scope))) scope--
  const container = $from.node(scope)
  // Pointer movement can cross many rows at once, including rows above
  // the selection. Keyboard commands only need their local window.
  const first = entireScope ? 0 : Math.max(0, $from.index(scope) - (markerRange ? 0 : 2))
  const start = $from.posAtIndex(first, scope)
  const base = depthBefore($from, scope + 1)
  let model: string | null = null
  for (let d = scope; d > 0 && !model; d--) model = $from.node(d).attrs.listFormat ?? null
  const lines: OutlineLine[] = []
  function read(node: PMNode, pos: number, base: number, owner: OutlineLine | null,
    model: string | null, list: PMNode | null, listPos: number, index: number, quotes: readonly PMNode[]) {
    // Stand-alone quotations can have the same margin wrapper as block media.
    // Its empty schema paragraph does not represent a visible, selectable row.
    if (explicit && node.type.name === 'unmarkedItem' && node.childCount === 2 &&
        isMediaHead(node, 1) && node.child(1).type.name === 'blockquote') {
      read(node.child(1), pos + 1 + node.firstChild!.nodeSize, base + branchOffset(node, base),
        owner, model, null, -1, 1, [...quotes, node])
      return
    }
    if (explicit && node.type.name === 'blockquote') {
      const nested = [...quotes, node]
      node.forEach((child, offset, i) => read(child, pos + 1 + offset, base, owner, model, null, -1, i, nested))
      return
    }
    if (isList(node.type.name)) {
      node.forEach((item, offset, i) =>
        read(item, pos + 1 + offset, base + 1, owner, node.attrs.listFormat ?? model, node, pos, i, quotes))
      return
    }
    let headCount = 0
    let level = base + Number(node.attrs.indent ?? 0)
    if (list || node.type.name === 'unmarkedItem') {
      headCount = 1
      if (isMovableHead(node, 1)) headCount++
      level = Number(!!list) + Math.max(0, headBase(node, base) + Number(node.attrs.lineIndent ?? 0))
    }
    const line: OutlineLine = { node, pos, base, level, owner, list, listPos, index, model, headCount, quotes,
      children: [], parent: null, offset: 0, order: lines.length, end: lines.length }
    lines.push(line)
    if (!headCount) return
    const childBase = base + branchOffset(node, base)
    node.forEach((child, offset, i) => {
      if (i >= headCount) read(child, pos + 1 + offset, childBase, line, model, null, -1, i, quotes)
    })
    line.end = lines.length - 1
  }
  let pos = start
  let end = first
  function readNext() {
    const node = container.child(end)
    read(node, pos, base, null, model, null, -1, end, [])
    end++
    pos += node.nodeSize
  }
  const extend = () => { if (end < container.childCount) readNext() }
  while (end < container.childCount && (entireScope || end <= $to.index(scope) || (markerRange && pos <= markerRange.lastMarker))) readNext()
  const lineAt = (pos: number) => lines.findLastIndex(line => line.pos <= pos && pos < line.pos + line.node.nodeSize)
  let a = lineAt(selection.from)
  if (explicit && (a < 0 || !$from.parent.inlineContent)) {
    // A block range may start just before a list wrapper or after an item's head.
    const next = lines.findIndex(line => line.pos >= selection.from)
    if (next >= 0 && (a < 0 || selection.from >= rowEnd(lines[a]))) a = next
  }
  const upper = selection.to - Number(selection instanceof NodeSelection || (explicit && !$to.parent.inlineContent))
  let b = explicit ? lines.findLastIndex(line => line.pos <= upper) : lineAt(upper)
  const endAtNextLine = explicit && b > a && $to.parent.inlineContent && !$to.parentOffset &&
    ($to.parent.content.size > 0 || endsAtFoldBoundary(selection, closed))
  if (endAtNextLine) b--
  if (a < 0 || b < a) return

  let last = b
  if (explicit && gesture) gesture.lineCount = b - a + 1
  let structuralLast = b
  for (let i = a; i <= b; i++) {
    structuralLast = Math.max(structuralLast, lines[i].end)
    i = lines[i].end
  }
  if (selection instanceof NodeSelection && selection.node.type.spec.tableRole === 'table' && lines[a].node === selection.node) {
    // Selecting the grid moves that block. An indented paragraph following
    // the table belongs to the note and stays separate from its cells.
    if (gesture) gesture.lineCount = 1
  } else if (!explicit && gesture?.lineCount !== undefined) {
    last = Math.max(b, a + gesture.lineCount - 1)
    while (lines.length <= last + 1 && end < container.childCount) readNext()
    last = Math.min(last, lines.length - 1)
  } else if (!markerRange && (!explicit || action === 'sort')) {
    for (let i = a; i <= b; i++) {
      last = branchEnd(lines, lines[i], action, extend)
      i = last
    }
    if (gesture) gesture.lineCount = last - a + 1
  }
  // Include the block after the neighbor so newly contiguous list fragments
  // can rejoin when the user moves a separating line away.
  if (!markerRange) extend()
  if (action === 'sort') {
    // A change from bullets to tasks starts a separate Markdown list even
    // when both lists belong to the same group below an introductory line.
    while (end < container.childCount && isList(container.child(end).type.name)) readNext()
  }
  return { container, scope, first, get end() { return end }, extend, start, base, model, lines, a, b, last, explicit, endAtNextLine,
    adjustedBranch: last !== structuralLast }
}

export function blankLine(line: OutlineLine) {
  // An item's required paragraph and the block object after it share a row.
  if (line.headCount > 1) return false
  const head = line.headCount ? line.node.firstChild! : line.node
  return (head.type.name === 'paragraph' || head.type.name === 'heading') &&
    head.content.content.every(child => child.isText ? !child.text!.trim() : child.type.name === 'hardBreak')
}

export function branchEnd(lines: OutlineLine[], line: OutlineLine, action: OutlineAction = 'move', extend?: () => void) {
  if (blankLine(line)) return line.order
  let end = line.end
  // Once a deeper child starts a structural branch, its descendants can
  // have local outdents. A same-column continuation is part of the item.
  for (let i = line.order + 1; i <= line.end; i = lines[i].end + 1) {
    const next = lines[i]
    if (next.level > line.level) break
    if (next.level < line.level || next.list) {
      end = i - 1
      break
    }
  }
  const margin = line.level - Number(!!line.list)
  for (let i = line.order + 1; ; i++) {
    if (i > end) {
      if (end < line.end) return end
      if (i === lines.length) extend?.()
      const sibling = lines[i]
      // A list marker alone does not indent a sibling below a paragraph.
      if (!sibling || sibling.level - Number(!!sibling.list) <= margin) return end
      end = sibling.end
    }
    const next = lines[i]
    // A local outdent can put a marker back at the head's column even
    // inside a nested list. Indenting stops before that sibling's branch.
    if (blankLine(next) || (action === 'indent' && next.list && next.level <= line.level)) return i - 1
  }
}

function fitsBelow(line: OutlineLine, owner: OutlineLine) {
  const newBase = owner.base + branchOffset(owner.node, owner.base) + Number(!!line.list)
  return owner.level < line.level && newBase <= line.base + branchOffset(line.node, line.base)
}

// Insert above the whole source, so a closed heading can't absorb the new
// paragraphs. Mapping through the insertion keeps the original selection,
// including its direction, node selections and the positions of nested folds.
function movePastEnd(tr: Transaction, outline: NonNullable<ReturnType<typeof outlineAt>>, gesture?: OutlineGesture) {
  const count = gesture?.extraRows ?? 1
  const { scope, container, end, lines, a } = outline
  const source = lines[a]
  if (count <= 0 || scope !== 0 || end !== container.childCount) return false
  // A continuation can gain space inside its own item, but never move
  // the item itself or pull an unrelated sibling into that branch.
  if (source.owner && (source.owner.end < lines.length - 1 || source.quotes.length)) return false
  const selection = tr.selection
  if (selection instanceof DisjointTextSelection) {
    const runs = textRangeRows(lines, selection)
    if (runs.some((run, i) => i && run.first > runs[i - 1].last + 1)) return false
  }
  let at = source.pos
  if (source.quotes.length) {
    if (lines[a - 1]?.quotes[0] === source.quotes[0]) return false
    at = tr.doc.resolve(at).before(1)
  } else if (source.list) {
    at = source.listPos
    if (source.index > 0) {
      // A blank item would introduce a marker. Split at the item boundary
      // and retain the ordinal of the first item in the moved suffix.
      const { type, attrs } = source.list
      const next = type.name === 'orderedList' ? { ...attrs, start: Number(attrs.start) + source.index } : attrs
      tr.split(source.pos, 1, [{ type, attrs: next }])
      at = source.pos + 1
    }
  }
  const blank = tr.doc.type.schema.nodes.paragraph.create()
  tr.insert(at, Array(count).fill(blank))
  if (selection instanceof AllSelection)
    tr.setSelection(MediaRangeSelection.create(tr.doc, count * blank.nodeSize, tr.doc.content.size))
  // Ctrl-picked cards normally include edits at the left edge. Keep the
  // new blanks outside that edge on every subsequent move of the group.
  if (selection instanceof DisjointTextSelection)
    tr.setSelection(selection.mapPositions(tr.doc, pos => tr.mapping.map(pos, 1)))
  if (gesture) gesture.peerRows = count
  return true
}

/** Return undefined for an ordinary sibling swap, handled by moveLine.
 * Crossing an outline boundary requires changing ownership independently of
 * screen indentation. Each unselected line keeps its original parent while
 * that parent is still open in the new document order. */
export function moveAcrossOutline(state: EditorState, tr: Transaction, direction: -1 | 1, defaults: () => string,
  gesture?: OutlineGesture): boolean | undefined {
  const selection = tr.selection
  const closed = hiddenHeadingSections(state)
  if (gesture) gesture.peerRows = 1
  const outline = outlineAt(selection, gesture, 'move', undefined, { entireScope: closed.length > 0, closed })
  if (!outline) return
  const { lines, a, b } = outline
  const folds = foldedRows(lines, closed)
  const last = foldedLast(outline, folds)
  const source = lines[a]
  const endpoint = lines[b]
  const next = direction < 0 ? a - 1 : last + 1
  const neighbor = lines[next]
  if (!neighbor) return direction > 0 && movePastEnd(tr, outline, gesture)
  // A block object below a written caption can be reordered among the
  // continuations of its item. The caption remains its leading paragraph.
  if (direction < 0 && selection instanceof NodeSelection && source.owner === neighbor && !source.headCount &&
    source.node.isBlock && (source.node.isAtom || source.node.type.spec.tableRole === 'table')) return false
  // Two complete sibling branches already move as units. A leaf at the
  // edge of its own branch, in contrast, must be able to cross that edge.
  const simple = !outline.explicit && !outline.adjustedBranch && !folds[next] && !folds[last] && !folds[Math.min(a, next) - 1]
  if (simple && source.end > a && source.owner === endpoint.owner) {
    let peer = neighbor
    while (peer.owner && peer.owner !== source.owner) peer = peer.owner
    if (peer.owner === source.owner && peer.level === source.level && peer.end > peer.order &&
        branchEnd(lines, peer) === peer.end && (direction < 0 ? peer.end === next : peer === neighbor)) {
      if (gesture) gesture.peerRows = peer.end - peer.order + 1
      return
    }
  }
  const enters = (source: OutlineLine, neighbor: OutlineLine) => direction > 0 && neighbor.headCount > 0 &&
    neighbor.level < source.level && !blankLine(source) && !blankLine(neighbor) &&
    (source.owner !== neighbor.owner || source.list !== neighbor.list)
  if (simple && source.owner === lines[b].owner && source.owner === neighbor.owner &&
      !(direction > 0 && neighbor.end > next) && !enters(source, neighbor)) return

  const spans = selection instanceof DisjointTextSelection ? textRangeRows(lines, selection) : [{ first: a, last }]
  const group = new Set<OutlineLine>()
  for (const { first, last } of spans) for (let i = first; i <= (folds[last]?.last ?? last); i++) group.add(lines[i])
  // Each contiguous run crosses one visible neighbor. Keep the source
  // order available for reconstructing every character selection afterwards.
  const moved = lines.slice()
  const destinations = new Map<OutlineLine, OutlineLine | null>()
  for (let i = a; i <= last; i++) {
    if (!group.has(lines[i])) continue
    const first = i
    while (i < last && group.has(lines[i + 1])) i++
    const step = foldedStep(lines, folds, first, i, direction, branchEnd)
    if (!step) return false
    for (; i < step.last; i++) group.add(lines[i + 1])
    const peer = lines[step.peer.first]
    const count = step.peer.last - step.peer.first + 1
    if (gesture) {
      gesture.peerRows = count
      if (!outline.explicit) gesture.lineCount = i - first + 1
    }
    moved.copyWithin(first + direction * count, first, i + 1)
    const offset = direction < 0 ? i + 1 - count : first
    for (let j = 0; j < count; j++) moved[offset + j] = lines[step.peer.first + j]
    const destination = !step.keepOwner && !folds[step.peer.first] && enters(lines[first], peer) ? peer : peer.owner
    for (let j = first; j <= i; j++) destinations.set(lines[j], destination)
  }
  if (folds.length) {
    for (let i = 1; i < moved.length; i++) {
      const previous = moved[i - 1].order, next = moved[i]
      const fold = folds[previous]
      if (fold?.last === previous && !fold.heading && next.order !== previous + 1 &&
          capturesNext(lines[fold.first], next, blankLine(next))) return false
    }
  }
  const roots: OutlineLine[] = []
  const stack: OutlineLine[] = []
  const open = new Set<OutlineLine>()
  for (const line of moved) {
    const movingRoot = group.has(line) && (!line.owner || !group.has(line.owner))
    let owner = movingRoot ? destinations.get(line)! : line.owner
    while (owner && (!open.has(owner) || (owner.quotes.length && line.quotes[owner.quotes.length - 1] !== owner.quotes.at(-1)) ||
        (!group.has(line) && group.has(owner)) ||
        (movingRoot && (group.has(owner) || !fitsBelow(line, owner))))) {
      owner = owner.owner
    }
    while (stack.length && stack.at(-1) !== owner) open.delete(stack.pop()!)
    line.parent = owner
    if (owner) owner.children.push(line)
    else roots.push(line)
    if (line.headCount) {
      stack.push(line)
      open.add(line)
    }
  }
  return applyOutline(tr, outline, roots, defaults(), source, endpoint)
}
