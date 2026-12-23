import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model'
import { hasHeadGutter } from './marker-gutter'

export type ListKind = 'orderedList' | 'bulletList' | 'taskList'
export const MAX_INDENT_LEVEL = 16
export const isList = (name: string): name is ListKind =>
  name === 'orderedList' || name === 'bulletList' || name === 'taskList'

// Items require a leading textblock. An empty head followed by a block atom
// represents one marked (or previously unmarked) object line.
export function isMediaHead(parent: PMNode, index: number): boolean {
  if (index !== 1 || !['listItem', 'taskItem', 'unmarkedItem'].includes(parent.type.name)) return false
  const head = parent.firstChild
  const object = parent.maybeChild(index)
  if (!head?.isTextblock || head.content.size || !object?.isBlock) return false
  return object.isAtom || (parent.type.name === 'unmarkedItem' &&
    (object.type.name === 'codeBlock' || object.type.name === 'blockquote'))
}

// The schema also inserts an empty paragraph before a leading table or code
// block. A vertical swap moves the marker and that content together.
export function isMovableHead(parent: PMNode, index: number) {
  return isMediaHead(parent, index) || (index === 1 && parent.firstChild?.isTextblock && !parent.firstChild.content.size &&
    ['table', 'codeBlock'].includes(parent.maybeChild(1)?.type.name ?? ''))
}

// A continuation can spend inherited indentation while staying between its
// siblings. Clamp that deduction if its parent later moves toward the margin.
export function itemOffset(node: PMNode, containingDepth: number) {
  const offset = Number(node.attrs.itemIndent ?? 0)
  return node.type.name === 'unmarkedItem' ? Math.max(-containingDepth, offset) : offset
}

// Width in indentation steps carried by the entire item. A list gutter
// already supplies the first step of a previously indented leading paragraph.
export function branchOffset(node: PMNode, containingDepth = 0) {
  const local = itemOffset(node, containingDepth)
  if (node.type.name !== 'listItem' && node.type.name !== 'taskItem' && !node.attrs.markerGutter) return local
  return local + Number(!!node.attrs.markerGutter) + Math.max(0, Number(node.firstChild?.attrs.indent ?? 0) - 1)
}

export function headBase(node: PMNode, containingDepth: number) {
  if (node.type.name === 'unmarkedItem') {
    if (hasHeadGutter(node.attrs.markerGutter)) return containingDepth + branchOffset(node, containingDepth)
    return containingDepth + itemOffset(node, containingDepth) + Number(node.firstChild?.attrs.indent ?? 0)
  }
  return containingDepth - 1 + branchOffset(node, containingDepth)
}

function childDepth(parent: PMNode, inherited: number) {
  return inherited + Number(isList(parent.type.name)) + branchOffset(parent, inherited)
}

export function depthBefore($pos: ResolvedPos, depth: number) {
  let level = 0
  for (let d = 0; d < depth; d++) level = childDepth($pos.node(d), level)
  return level
}

// A numbered or bulleted line has one gutter before its text. Count that step
// for comparisons with unmarked paragraphs (whose root level is zero).
function blockLineDepth(parent: PMNode, index: number, inherited: number, node: PMNode) {
  const marked = parent.type.name === 'listItem' || parent.type.name === 'taskItem'
  if ((index === 0 || isMediaHead(parent, index)) && (marked || parent.type.name === 'unmarkedItem')) {
    const base = headBase(parent, inherited)
    return Number(marked) + Math.max(0, base + Number(parent.attrs.lineIndent ?? 0))
  }
  return childDepth(parent, inherited) + Number(node.attrs.indent ?? 0)
}

export function lineDepth($start: ResolvedPos, node: PMNode) {
  return blockLineDepth($start.parent, $start.index(), depthBefore($start, $start.depth), node)
}

export function hasUnmarkedIndent($before: ResolvedPos) {
  const line = $before.nodeAfter
  if (!line || !['paragraph', 'heading'].includes(line.type.name)) return false
  const marked = $before.index() === 0 && ['listItem', 'taskItem'].includes($before.parent.type.name)
  return !marked && lineDepth($before, line) > 0
}

function forEachLineDepth(doc: PMNode, first: number, until: number,
  read: (level: number, row: number, node: PMNode, marked: boolean) => void, skipTables = false) {
  let row = 0
  function visit(parent: PMNode, inherited: number, start = 0, end = parent.childCount) {
    const next = childDepth(parent, inherited)
    for (let i = start; i < end; i++) {
      const node = parent.child(i)
      if (skipTables && node.type.spec.tableRole === 'table') continue
      // A margin wrapper adds an empty head before a block object. Comparing
      // that placeholder as a second row offsets every later depth check.
      if (!skipTables && !i && parent.type.name === 'unmarkedItem' && isMovableHead(parent, 1)) continue
      if (node.isTextblock || node.isLeaf) {
        const marked = (i === 0 || isMediaHead(parent, i)) &&
          (parent.type.name === 'listItem' || parent.type.name === 'taskItem')
        read(blockLineDepth(parent, i, inherited, node), row++, node, marked)
      } else visit(node, next)
    }
  }
  visit(doc, 0, first, until)
}

export function outlineDepthBounds(doc: PMNode): { firstTextLevel: number | null; leftRoom: number; deepest: number } {
  let firstTextLevel: number | null = null
  let leftRoom = Infinity
  let deepest = 0
  forEachLineDepth(doc, 0, doc.childCount, (level, _row, node, marked) => {
    deepest = Math.max(deepest, level)
    if (node.type.name === 'paragraph' || node.type.name === 'heading') {
      firstTextLevel ??= level
      leftRoom = Math.min(leftRoom, level - Number(marked))
    }
  }, true)
  return { firstTextLevel, leftRoom, deepest }
}

/** Indenting may change parents and wrappers, but keeps the same logical lines
 * in order. Compare the proposed positions so an untouched legacy branch above
 * the limit cannot block another item. Skip unchanged top-level siblings. */
export function indentExceedsLimit(before: PMNode, after: PMNode) {
  let first = 0
  while (first < before.childCount && before.child(first) === after.maybeChild(first)) first++
  let oldEnd = before.childCount
  let newEnd = after.childCount
  while (oldEnd > first && newEnd > first && before.child(oldEnd - 1) === after.child(newEnd - 1)) {
    oldEnd--
    newEnd--
  }
  const beyond = new Map<number, number>()
  forEachLineDepth(after, first, newEnd, (level, row) => {
    if (level > MAX_INDENT_LEVEL) beyond.set(row, level)
  })
  if (!beyond.size) return false
  let increased = false
  forEachLineDepth(before, first, oldEnd, (level, row) => {
    if ((beyond.get(row) ?? 0) > level) increased = true
  })
  return increased
}

export function outlineScope($pos: ResolvedPos) {
  let depth = $pos.depth
  while (depth > 0 && !$pos.node(depth).type.spec.isolating && $pos.node(depth).type.name !== 'blockquote') depth--
  return depth
}

export function firstBlankOutlineLine(node: PMNode, parent: PMNode, index: number, countEmptyNumber = false) {
  if (!node.isTextblock) return -1
  if (index === 0 && ['listItem', 'taskItem', 'unmarkedItem'].includes(parent.type.name) && isMovableHead(parent, 1))
    return -1
  const text = node.textBetween(0, node.content.size, '', child => child.type.name === 'hardBreak' ? '\n' : '\ufffc')
  // A number occupies a slot even before the user types text.
  // Additional blank lines still interrupt the sequence.
  if (countEmptyNumber && /^[^\S\r\n]*$/.test(text)) return -1
  return text.split(/\r\n?|\n/).findIndex(line => !line.trim())
}

export interface OutlineMarker { list: PMNode; listPos: number; index: number; model: string | null }

/** Visit visible outline rows in reading order. Blank lines at any indent and
 * independent outlines (e.g. a quotation or table cell) interrupt a sequence. */
export function visitMarkerLines(doc: PMNode, from: number, to: number,
  read: (pos: number, level: number, marker?: OutlineMarker) => void | false, interrupt: () => void,
  countEmptyNumbers = false) {
  let stopped = false
  function walk(parent: PMNode, start: number, inherited: number, model: string | null, marker?: OutlineMarker) {
    const nextLevel = childDepth(parent, inherited)
    const format = parent.attrs.listFormat ?? model
    let pos = start
    for (let i = 0; i < parent.childCount && pos < to && !stopped; i++) {
      const node = parent.child(i)
      const end = pos + node.nodeSize
      // A marked video or code block shares the row of its required paragraph.
      const row = node.isTextblock || node.isLeaf
      if (end > from && !(row && marker && isMovableHead(parent, i))) {
        if (row) {
          const numbered = countEmptyNumbers && i === 0 && marker?.list.type.name === 'orderedList'
          const blank = firstBlankOutlineLine(node, parent, i, numbered)
          if (blank === 0) interrupt()
          stopped = read(pos, blockLineDepth(parent, i, inherited, node), i === 0 ? marker : undefined) === false
          if (blank !== -1) interrupt()
        } else {
          const boundary = node.type.spec.isolating || node.type.name === 'blockquote'
          if (boundary) interrupt()
          const item = node.type.name === 'listItem' || node.type.name === 'taskItem'
          walk(node, pos + 1, nextLevel, format, item ? { list: parent, listPos: start - 1, index: i, model: format } : undefined)
          if (boundary) interrupt()
        }
      }
      pos = end
    }
  }
  walk(doc, 0, 0, null)
}

/** Find matching markers on both sides of a list item's leading textblock. */
export function markerPeers(doc: PMNode, lineStart: number, includeTasks = false) {
  const $start = doc.resolve(lineStart)
  const level = lineDepth($start, $start.nodeAfter!)
  const scope = outlineScope($start)
  const peers: number[] = []
  let passed = false
  let done = false
  function interrupt() {
    if (passed) done = true
    else peers.length = 0
  }
  visitMarkerLines(doc, $start.start(scope), $start.end(scope), (pos, depth, marker) => {
    if (done) return false
    if (depth < level) interrupt()
    else if (depth === level && marker && (includeTasks || marker.list.type.name !== 'taskList')) peers.push(pos)
    if (pos === lineStart) passed = true
  }, interrupt)
  return peers
}
