import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { canSplit } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'
import { isList } from './list-depth'

// Blank paragraphs between sections remain real editing positions. A marker,
// a soft break, a card's required empty head or a passage is still content.
export function isHeadingSeparator(node: PMNode) {
  if (node.type.name === 'unmarkedItem' && node.childCount === 1) node = node.firstChild!
  return node.type.name === 'paragraph' && !node.attrs.foldGroup &&
    node.content.content.every(child => child.isText && !child.text!.trim())
}

export interface Section {
  node: PMNode
  pos: number
  caret: number
  body: number
  end: number
}

export function foldTextStart(section: Section) {
  return section.pos + (section.node.type.name === 'listItem' ? 2 : 1)
}

export type HeadingEnds = Record<number, number>

export function bounded(section: Section, ends?: HeadingEnds): Section {
  const end = ends?.[section.pos]
  return end === undefined ? section : { ...section, end }
}

// A restored boundary must stop between blocks within the same section.
// In particular a stale position must never cut through a paragraph.
export function headingLimits(doc: PMNode, sections: Map<number, Section>, closed: readonly number[], ends?: HeadingEnds) {
  if (!ends) return
  let limits: HeadingEnds | undefined
  for (const pos of closed) {
    const end = ends[pos]
    if (!Number.isInteger(end)) continue
    const section = sections.get(pos)
    if (!section || section.node.type.name !== 'heading' || end <= section.body || end >= section.end) continue
    const boundary = doc.resolve(end)
    if (boundary.parent.inlineContent || !boundary.nodeAfter?.isBlock) continue
    limits ??= {}
    limits[pos] = end
  }
  return limits
}

// A replacement of an entire outline (move, indent, sort) has no interior
// position mapping. Follow the same body rows through any new list wrappers.
function movedEnd(tr: Transaction, before: Section, after: Section) {
  let rows = 0
  const last = tr.before.resolve(before.end).nodeBefore
  const wrapper = (node: PMNode) => isList(node.type.name) ||
    ['listItem', 'taskItem', 'unmarkedItem'].includes(node.type.name)
  tr.before.nodesBetween(before.body, before.end, (node, pos) => {
    if (pos < before.body || wrapper(node)) return true
    rows++
    return false
  })
  let end = after.end
  tr.doc.nodesBetween(after.body, after.end, (node, pos) => {
    if (pos < after.body) return true
    // Batch formatting can remove blank lines within the body while
    // retaining the last block, even when the whole document was replaced.
    if (node === last) {
      end = pos + node.nodeSize
      rows = -1
      return false
    }
    if (rows === 0) {
      end = pos
      rows = -1
    }
    if (wrapper(node)) return true
    rows--
    return false
  })
  return end
}

// A closed heading can shrink with its outline, but an edit on the far
// side of the boundary must not enlarge it. Only persist exceptions to the
// normal outline, so reopening and collapsing again needs no special reset.
export function mapLimits(tr: Transaction, previous: Map<number, Section>, closed: readonly number[],
  ends: HeadingEnds | undefined, next: Map<number, Section>, targets: number[]) {
  let limits: HeadingEnds | undefined
  closed.forEach((pos, index) => {
    const source = previous.get(pos)
    const target = next.get(targets[index])
    if (source?.node.type.name !== 'heading' || target?.node.type.name !== 'heading') return
    const before = bounded(source, ends)
    const mapped = tr.mapping.mapResult(before.end, -1)
    const end = mapped.deleted || mapped.pos <= target.body || mapped.pos > target.end
      ? movedEnd(tr, before, target) : mapped.pos
    if (end <= target.body || end >= target.end) return
    limits ??= {}
    limits[target.pos] = end
  })
  return headingLimits(tr.doc, next, targets, limits)
}

export function insertBesideHeading(view: EditorView, section: Section, before: boolean) {
  const { state } = view
  const tr = closeHistory(state.tr)
  let boundary = state.doc.resolve(before ? section.pos : section.end)
  // Insert outside a leading marker. Between siblings split the list so
  // that neither the blank line nor the heading acquires a new marker.
  while (before && !boundary.parentOffset && boundary.depth &&
      (isList(boundary.parent.type.name) || ['listItem', 'taskItem', 'unmarkedItem'].includes(boundary.parent.type.name)))
    boundary = state.doc.resolve(boundary.before())
  if (isList(boundary.parent.type.name)) {
    if (!canSplit(tr.doc, boundary.pos)) return false
    tr.split(boundary.pos)
    boundary = tr.doc.resolve(boundary.pos + 1)
  }
  const paragraph = state.schema.nodes.paragraph
  if (!boundary.parent.canReplaceWith(boundary.index(), boundary.index(), paragraph)) return false
  tr.insert(boundary.pos, paragraph.create())
  tr.setSelection(TextSelection.create(tr.doc, boundary.pos + 1))
  view.dispatch(tr.scrollIntoView())
  return true
}
