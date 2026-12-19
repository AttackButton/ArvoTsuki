import { pageImageRoot } from './sized-image-view'
import { focusSelection } from './selection-focus'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, PluginKey, Selection, TextSelection } from '@tiptap/pm/state'
import type { Mappable } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'
import { DisjointTextSelection, type TextSpan } from './disjoint-text-selection'

const type = 'folio-media-range'
export const lastMediaPick = new PluginKey<number | null>('folio-last-media-pick')
export const blockMediaSelector = 'figure.youtube-card, figure.media-file, figure.document-file, figure.website-card'
export const isBlockMedia = (node: PMNode | null) =>
  node?.type.name === 'mediaFile' || node?.type.name === 'youtubeCard' ||
  node?.type.name === 'documentFile' || node?.type.name === 'websiteCard'
export const isMedia = (node: PMNode | null) => node?.type.name === 'image' || isBlockMedia(node)

// A range may start before or end after a block video. TextSelection would
// pull that endpoint into a neighboring editable paragraph, dropping the video.
export class MediaRangeSelection extends Selection {
  static create(doc: PMNode, anchor: number, head: number) {
    return new MediaRangeSelection(doc.resolve(anchor), doc.resolve(head))
  }
  eq(other: Selection) {
    return other instanceof MediaRangeSelection && other.anchor === this.anchor && other.head === this.head
  }
  getBookmark() { return new MediaRangeBookmark(this.anchor, this.head) }
  map(doc: PMNode, mapping: Mappable) { return this.getBookmark().map(mapping).resolve(doc) }
  toJSON() { return { type, anchor: this.anchor, head: this.head } }
  static fromJSON(doc: PMNode, json: { anchor: number; head: number }) {
    return MediaRangeSelection.create(doc, json.anchor, json.head)
  }
}
Selection.jsonID(type, MediaRangeSelection)

class MediaRangeBookmark {
  constructor(private anchor: number, private head: number) {}

  map(mapping: Mappable) {
    const forward = this.anchor <= this.head
    const from = mapping.map(Math.min(this.anchor, this.head), 1)
    const to = Math.max(from, mapping.map(Math.max(this.anchor, this.head), -1))
    return new MediaRangeBookmark(forward ? from : to, forward ? to : from)
  }
  resolve(doc: PMNode): Selection {
    if (this.anchor === this.head) return Selection.near(doc.resolve(this.head))
    return MediaRangeSelection.create(doc, this.anchor, this.head)
  }
}

export function mediaAtTarget(view: EditorView, target?: EventTarget | null) {
  if (target === undefined) {
    const selection = view.state.selection
    if (selection instanceof NodeSelection && isMedia(selection.node)) return selection
  } else if (target instanceof Element && view.dom.contains(target)) {
    const root = target.closest(blockMediaSelector) ?? pageImageRoot(target)
    if (!root?.parentNode) return
    const index = Array.prototype.indexOf.call(root.parentNode.childNodes, root)
    const pos = view.posAtDOM(root.parentNode, index)
    if (pos >= 0 && isMedia(view.state.doc.nodeAt(pos))) return NodeSelection.create(view.state.doc, pos)
  }
}

export function caretNear(selection: Selection) {
  const { $head } = selection
  const caret = TextSelection.between($head, $head)
  // A note consisting only of block media has no text cursor. Do not
  // accidentally select a different card when the last pick is removed.
  return caret instanceof NodeSelection ? MediaRangeSelection.create($head.doc, $head.pos, $head.pos) : caret
}

// Use exact node boundaries, not the surrounding paragraph or the source URL.
// Removing a card from a range must keep both sides, including any text.
export function toggleMediaSelection(media: NodeSelection, previous: readonly TextSpan[]): Selection {
  const { from, to } = media
  const doc = media.$from.doc
  if (!previous.length) return media
  const spans: TextSpan[] = []
  let removed = false
  for (const span of previous) {
    if (span.from > from || span.to < to) {
      spans.push(span)
      continue
    }
    removed = true
    const wholeBlock = span.wholeBlock || media.node.isBlock
    if (span.from < from) spans.push({ from: span.from, to: from, fromParts: span.fromParts, wholeBlock })
    if (to < span.to) spans.push({ from: to, to: span.to, toParts: span.toParts, wholeBlock })
  }
  if (!removed) spans.push({ from, to, wholeBlock: media.node.isBlock })
  if (!spans.length) return caretNear(media)
  if (spans.length === 1) {
    const [only] = spans
    const node = doc.nodeAt(only.from)
    if (node && isMedia(node) && only.from + node.nodeSize === only.to) return NodeSelection.create(doc, only.from)
  }
  return DisjointTextSelection.create(doc, spans, to, true)
}

export function extendMediaSelection(view: EditorView, event: MouseEvent, media?: NodeSelection): boolean {
  if (!event.shiftKey || event.altKey || !(event.target instanceof Element)) return false
  if (!media && (event.ctrlKey || event.metaKey ||
    event.target.closest('button,input,iframe,audio,video,a,figure,.animation-card'))) return false
  const { selection, doc } = view.state
  let anchorFrom = selection.anchor, anchorTo = selection.anchor
  const forward = selection.anchor <= selection.head
  if (selection instanceof NodeSelection && isMedia(selection.node)) {
    anchorFrom = selection.from
    anchorTo = selection.to
  } else if (selection instanceof MediaRangeSelection || selection instanceof DisjointTextSelection) {
    const adjacent = forward ? selection.$anchor.nodeAfter : selection.$anchor.nodeBefore
    if (adjacent && isMedia(adjacent)) {
      if (forward) anchorTo += adjacent.nodeSize
      else anchorFrom -= adjacent.nodeSize
    }
  }
  let from: number, to: number
  if (media) {
    from = media.from
    to = media.to
  } else {
    if (anchorFrom === anchorTo) return false
    const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
    if (!hit) return false
    from = to = hit.pos
  }
  let range: Selection
  if (anchorFrom === from && anchorTo === to && media) range = media
  else if (to <= anchorFrom) range = MediaRangeSelection.create(doc, anchorTo, from)
  else range = MediaRangeSelection.create(doc, anchorFrom, to)
  if (selection instanceof DisjointTextSelection) {
    // Shift extends the active interval without losing earlier Ctrl picks.
    const others = selection.spans.filter(span => span.from !== selection.from || span.to !== selection.to)
    range = DisjointTextSelection.create(doc, [...others, { from: range.from, to: range.to, wholeBlock: true }],
      range.head, range.anchor <= range.head)
  }
  event.preventDefault()
  view.dispatch(view.state.tr.setSelection(range).setMeta('pointer', true))
  focusSelection(view)
  return true
}
