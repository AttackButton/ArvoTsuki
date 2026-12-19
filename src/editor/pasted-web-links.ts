import { Fragment, Slice, type MarkType, type Node as PMNode } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { findTextLinks } from '../shared/web-links'
import { libraryDestination } from '../shared/note-link'
import { findInlineLinks } from './plain-web-links'

function linkInline(content: Fragment, link: MarkType, inheritedLink: boolean, autoLinkWebUrls: boolean) {
  // Plain text inherits marks at the caret. An old link is useful for words
  // pasted into its label, but a new address needs its own destination.
  const scanned = inheritedLink ? Fragment.fromArray(content.content.map(node => node.mark(link.removeFromSet(node.marks)))) : content
  const ranges = findInlineLinks(scanned, autoLinkWebUrls ? 'all' : 'internal')
  if (!ranges.length) return content
  const result: PMNode[] = []
  let index = 0
  // A single address may span several text nodes with different formatting.
  content.forEach((node, start) => {
    const end = start + node.nodeSize
    let from = start
    while (index < ranges.length && ranges[index].from < end) {
      const range = ranges[index]
      if (from < range.from) result.push(node.cut(from - start, range.from - start))
      const to = Math.min(end, range.to)
      result.push(node.cut(Math.max(from, range.from) - start, to - start)
        .mark(link.create({ href: range.href }).addToSet(node.marks)))
      from = to
      if (range.to > end) break
      index++
    }
    if (from < end) result.push(from === start ? node : node.cut(from - start))
  })
  return Fragment.fromArray(result)
}

export function linkPastedWebAddresses(slice: Slice, link: MarkType, inheritedLink = false, autoLinkWebUrls = true) {
  function walk(content: Fragment): Fragment {
    if (content.firstChild?.isInline) return linkInline(content, link, inheritedLink, autoLinkWebUrls)
    const children = content.content.map(child => {
      if (child.isLeaf || child.type.spec.code || (child.isTextblock && !child.type.allowsMarkType(link))) return child
      return child.copy(walk(child.content))
    })
    return children.every((child, i) => child === content.child(i)) ? content : Fragment.fromArray(children)
  }
  const content = walk(slice.content)
  return content === slice.content ? slice : new Slice(content, slice.openStart, slice.openEnd)
}

/** Paste one address over a text selection to use the selection as its label. */
export function linkSelectedLabel(view: EditorView, slice: Slice) {
  const { selection, tr, schema } = view.state
  if (!(selection instanceof TextSelection) || selection.empty || !selection.$from.sameParent(selection.$to)) return false
  if (slice.content.childCount !== 1) return false
  const first = slice.content.firstChild!
  const text = first.type === schema.nodes.paragraph && first.childCount === 1 ? first.firstChild : first
  if (!text?.isText) return false
  const mark = schema.marks.link.isInSet(text.marks)
  if (!mark) return false
  // A link copied from the library carries the note title as its HTML label.
  if (!libraryDestination(mark.attrs.href)) {
    const [address] = findTextLinks(text.text!)
    if (!address || address.from || address.to !== text.nodeSize || address.href !== mark.attrs.href) return false
  }
  const selected = selection.$from.parent.content.cut(selection.$from.parentOffset, selection.$to.parentOffset)
  if (!selected.content.every(node => node.isText && !node.marks.some(m => m.type !== mark.type && m.type.excludes(mark.type)))) return false
  view.dispatch(closeHistory(tr).addMark(selection.from, selection.to, mark)
    .setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
  return true
}
