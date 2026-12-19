import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { branchOffset, headBase, isList, isMediaHead } from './list-depth'

// Keep the previous model on the first descendant lists that would otherwise
// inherit a different one when an intervening block leaves its original owner.
export function inheritListFormat(node: PMNode, listFormat: string): PMNode {
  if (node.isLeaf || node.isTextblock || node.type.spec.tableRole === 'table') return node
  if (node.type.name === 'orderedList' || node.type.name === 'bulletList') {
    return node.attrs.listFormat ? node : node.type.create({ ...node.attrs, listFormat }, node.content, node.marks)
  }
  const children = node.content.content.map(child => inheritListFormat(child, listFormat))
  return children.every((child, index) => child === node.child(index)) ? node : node.copy(Fragment.fromArray(children))
}

function setIndent(node: PMNode, indent: number) {
  return node.attrs.indent === indent ? node : node.type.create({ ...node.attrs, indent }, node.content, node.marks)
}

// Shift an entire branch once. If an item runs into its parent when moving
// left, apply the remaining displacement to its leading line and children.
export function relocate(node: PMNode, oldDepth: number, newDepth: number, delta: number, preserveMargins = false): PMNode {
  // A table has its own indentation. Moving an outline around it must
  // never translate the paragraphs and lists in its cells.
  if (node.type.spec.tableRole === 'table') return node
  const offset = oldDepth + delta - newDepth
  // Even a shift fully supplied by the new parent can expose negative item
  // offsets that used to be clipped at the margin. Rebase those descendants
  // from the columns they actually occupied before the paste.
  if (!offset && (!preserveMargins || !delta)) return node
  const text = node.type.name === 'paragraph' || node.type.name === 'heading'
  if (text && (!preserveMargins || node.attrs.indent + offset >= 0))
    return setIndent(node, Math.max(0, node.attrs.indent + offset))
  // Promoted continuations may start to the left of their new owner. Only
  // an unmarked wrapper can carry a negative margin, or the margin of media.
  if (offset && preserveMargins && (text || node.isLeaf || node.isTextblock || node.type.name === 'blockquote')) {
    const { paragraph, unmarkedItem } = node.type.schema.nodes
    const margin = Math.max(-newDepth, offset)
    return unmarkedItem.create({ itemIndent: margin },
      text ? setIndent(node, node.attrs.indent + offset - margin) : [paragraph.create(), node])
  }
  if (node.isLeaf || node.isTextblock) return node
  if (['listItem', 'taskItem', 'unmarkedItem'].includes(node.type.name)) {
    const head = node.firstChild!
    const marked = node.type.name !== 'unmarkedItem'
    const gutter = Number(Boolean(node.attrs.markerGutter))
    const oldBranch = oldDepth + branchOffset(node, oldDepth)
    const desired = oldBranch + delta
    const floor = marked ? newDepth : 0
    const extra = marked || gutter ? Math.max(0, head.attrs.indent - 1) : 0
    const kept = Math.min(extra, Math.max(0, desired - floor - gutter))
    const newHead = setIndent(head, head.attrs.indent - extra + kept)
    const itemIndent = Math.max(floor, desired - gutter - kept) - newDepth
    const attrs = { ...node.attrs, itemIndent, lineIndent: Number(node.attrs.lineIndent) }
    const item = node.type.create(attrs, node.content.replaceChild(0, newHead))
    const newBranch = newDepth + branchOffset(item, newDepth)
    const oldLevel = Math.max(0, headBase(node, oldDepth) + node.attrs.lineIndent)
    const level = Math.max(0, oldLevel + delta)
    const base = headBase(item, newDepth)
    if (Math.max(0, base + attrs.lineIndent) !== level) attrs.lineIndent = level - base
    const children = node.content.content.slice(1).map((child, i) =>
      preserveMargins && isMediaHead(node, i + 1) ? child : relocate(child, oldBranch, newBranch, delta, preserveMargins))
    return node.type.create(attrs, [newHead, ...children])
  }
  const step = Number(isList(node.type.name))
  return node.copy(Fragment.from(node.content.content.map(child =>
    relocate(child, oldDepth + step, newDepth + step, delta, preserveMargins))))
}
