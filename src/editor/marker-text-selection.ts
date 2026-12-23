import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model'
import { Selection, TextSelection, type EditorState } from '@tiptap/pm/state'
import type { Mappable } from '@tiptap/pm/transform'
import { Decoration, type EditorView } from '@tiptap/pm/view'
import { taskCheckboxBefore, taskReplacesMarker } from './list-task-checkbox'
import { MediaRangeSelection } from './media-range-selection'
import { hasUnmarkedIndent } from './list-depth'
import { DisjointTextSelection, sameMarkerParts, startsTextLine, type MarkerParts, type TextSpan } from './disjoint-text-selection'
export type { MarkerParts } from './disjoint-text-selection'

export function textSelectionForSpan(doc: PMNode, { from, to, fromParts, toParts, wholeBlock }: TextSpan): Selection {
  if (wholeBlock && (!doc.resolve(from).parent.isTextblock || !doc.resolve(to).parent.isTextblock))
    return new BlockTextSpan(doc.resolve(from), doc.resolve(to), fromParts, toParts)
  if (from === to && fromParts) return new MarkerTextSelection(doc.resolve(from), doc.resolve(to), undefined, fromParts)
  return fromParts || toParts ? new MarkerTextSelection(doc.resolve(from), doc.resolve(to), fromParts, toParts)
    : TextSelection.create(doc, from, to)
}

export function spanForTextSelection(selection: TextSelection): TextSpan {
  const { from, to } = selection
  if (!(selection instanceof MarkerTextSelection)) return { from, to }
  const forward = selection.anchor < selection.head
  return { from, to, fromParts: forward ? selection.anchorParts : selection.headParts,
    toParts: forward ? selection.headParts : selection.anchorParts }
}

// Reconstructed for copying an interval that merges a picked block and a
// dragged text range. The outer text endpoint keeps its own marker policy.
export class BlockTextSpan extends MediaRangeSelection {
  constructor($anchor: ResolvedPos, $head: ResolvedPos,
    readonly anchorParts?: MarkerParts, readonly headParts?: MarkerParts) { super($anchor, $head) }
}

/** A native text offset cannot distinguish the checkbox, the number and the
 * start of the text: all three precede the first character. */
export class MarkerTextSelection extends TextSelection {
  constructor($anchor: ResolvedPos, $head: ResolvedPos,
    readonly anchorParts?: MarkerParts, readonly headParts?: MarkerParts) {
    super($anchor, $head)
  }

  // A keyboard selection can cover just the gutter. Its DOM range still
  // collapses before the first character, but copy/cut must see a selection.
  get empty() {
    return super.empty && !(this.headParts?.marker || this.headParts?.task || this.headParts?.indent)
  }
  get $cursor() { return this.empty ? this.$head : null }

  eq(other: Selection) {
    return other instanceof MarkerTextSelection && super.eq(other) &&
      sameMarkerParts(this.anchorParts, other.anchorParts) && sameMarkerParts(this.headParts, other.headParts)
  }

  getBookmark() {
    return new MarkerTextBookmark(this.anchor, this.head, this.anchorParts, this.headParts)
  }
  map(doc: PMNode, mapping: Mappable): Selection { return this.getBookmark().map(mapping).resolve(doc) }
}

class MarkerTextBookmark {
  constructor(readonly anchor: number, readonly head: number,
    readonly anchorParts?: MarkerParts, readonly headParts?: MarkerParts) {}
  map(mapping: Mappable) {
    const anchor = mapping.mapResult(this.anchor), head = mapping.mapResult(this.head)
    return new MarkerTextBookmark(anchor.pos, head.pos,
      anchor.deleted ? undefined : this.anchorParts, head.deleted ? undefined : this.headParts)
  }
  resolve(doc: PMNode): Selection {
    const range = TextSelection.between(doc.resolve(this.anchor), doc.resolve(this.head))
    if (!(range instanceof TextSelection) || (range.empty && this.anchor !== this.head)) return range
    const anchor = startsTextLine(range.$anchor) || !range.$anchor.sameParent(range.$head) ? this.anchorParts : undefined
    const head = startsTextLine(range.$head) ? this.headParts : undefined
    return anchor || head ? new MarkerTextSelection(range.$anchor, range.$head, anchor, head) : range
  }
}

export function selectedMarkerParts(selection: Selection, headPos: number) {
  if (!(selection instanceof MarkerTextSelection || selection instanceof BlockTextSpan)) return undefined
  // Crossing into the previous paragraph keeps the prefix already reached
  // on the anchor line, even if only part of that line's text was selected.
  if (headPos + 1 === selection.$anchor.start() && selection.anchorParts) return selection.anchorParts
  if (headPos + 1 === selection.$head.start()) return selection.headParts
}

export function textMarkerDecoration(node: PMNode, pos: number, selection: Selection) {
  if (node.type.name !== 'listItem' && node.type.name !== 'taskItem') return
  const start = pos + 2
  const explicit = selectedMarkerParts(selection, pos + 1)
  const full = selection.from <= start && selection.to > start && selection.to >= start + node.firstChild!.content.size
  const marker = (explicit?.marker ?? full) && node.type.name === 'listItem'
  const task = (explicit?.task ?? full) && (node.type.name === 'taskItem' || typeof node.attrs.taskChecked === 'boolean')
  if (marker || task) return Decoration.node(pos, pos + node.nodeSize, {
    class: [marker && 'text-marker-selected', task && 'text-task-selected'].filter(Boolean).join(' '),
  })
}

type PointerBoundary = { pos: number; parts?: MarkerParts; affinity?: -1 | 0 | 1 }
const itemSelector = 'li[data-list-marker], li[data-type="taskItem"], li[data-checked]'

/** The last empty space before the text works like the gutter of a list.
 * Resolve it from the rendered caret so zoom, fonts and nested margins agree. */
function indentBoundaryAt(view: EditorView, event: MouseEvent, hit: { pos: number } | null) {
  const target = event.target
  if (!(target instanceof Element) || !view.dom.contains(target)) return
  let element = target.closest('p,h1,h2,h3,h4,h5,h6')
  if (!element && hit) {
    const $hit = view.state.doc.resolve(hit.pos)
    if (!$hit.parent.isTextblock) return
    const dom = view.nodeDOM($hit.before())
    if (dom instanceof Element) element = dom
  }
  if (!element || !view.dom.contains(element)) return
  const pos = view.posAtDOM(element, 0)
  if (pos < 1 || !hasUnmarkedIndent(view.state.doc.resolve(pos - 1))) return
  const caret = view.coordsAtPos(pos)
  if (event.clientY < caret.top || event.clientY > caret.bottom) return
  if (event.clientX >= caret.left && hit?.pos !== pos) return
  const fontSize = parseFloat(getComputedStyle(element).fontSize) * ((element as HTMLElement).currentCSSZoom || 1)
  return { pos, parts: { marker: false as const, task: false as const, indent: event.clientX <= caret.left - fontSize * .2 } }
}

export function markerBoundaryAt(view: EditorView, event: MouseEvent): PointerBoundary | undefined {
  const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
  if (!view.dom.ownerDocument.elementFromPoint) return hit ?? undefined
  const indent = indentBoundaryAt(view, event, hit)
  if (indent) return indent
  const textPoint = hit && { pos: hit.pos, affinity: hit.affinity }
  if (!(event.target instanceof Element)) return textPoint ?? undefined
  let item = event.target.closest<HTMLElement>(itemSelector)
  // The gap between a short label and its text can target the list itself.
  if (!item && hit && view.dom.contains(event.target)) {
    const dom = view.domAtPos(hit.pos).node
    item = (dom instanceof Element ? dom : dom.parentElement)?.closest<HTMLElement>(itemSelector) ?? null
  }
  if (!item || !view.dom.contains(item)) return textPoint ?? undefined
  const first = item.firstElementChild
  const line = first?.matches('label') ? first.nextElementSibling?.firstElementChild : first
  if (!line?.matches('p, h1, h2, h3, h4, h5, h6')) return textPoint ?? undefined
  const box = item.getBoundingClientRect(), head = line.getBoundingClientRect()
  const zoom = item.currentCSSZoom || 1
  const long = item.hasAttribute('data-long-list-marker')
  const aboveText = long && event.clientY >= box.top && event.clientY < head.top
  const checkbox = item.querySelector(':scope > .list-task-checkbox, :scope > label input[type=checkbox]')
  const showMarker = item.hasAttribute('data-list-marker') && !(checkbox && taskReplacesMarker(item))
  const narrow = item.classList.contains('text-marker-selected') || item.querySelector(':scope > .marker-line-picked')
  const markerStyle = showMarker && getComputedStyle(item, !long && narrow ? '::after' : '::before')
  // A media head can be an empty zero-height paragraph. Follow the painted
  // label (or replacement checkbox) when dragging a selection into its column.
  const lineHeight = parseFloat(getComputedStyle(line).lineHeight) * zoom || head.height
  let top = head.top
  if (!long && markerStyle) top = box.top + (parseFloat(markerStyle.top) || 0) * zoom
  else if (checkbox && !long) {
    const rect = checkbox.getBoundingClientRect()
    top = rect.top + (rect.height - lineHeight) / 2
  }
  if (!aboveText && (event.clientY < top || event.clientY >= top + lineHeight))
    return textPoint ?? undefined

  const pos = view.posAtDOM(line, 0)
  if (!aboveText && event.clientX >= view.coordsAtPos(pos).left) {
    return hit?.pos === pos ? { pos, parts: { marker: false, task: false } } : textPoint ?? undefined
  }
  const marker = !!markerStyle && (long ? aboveText && event.clientX <= box.left + parseFloat(markerStyle.width) * zoom
    : event.clientX <= box.right - parseFloat(markerStyle.right) * zoom)
  const task = !!checkbox && (event.clientX <= checkbox.getBoundingClientRect().right ||
    (aboveText && marker && !taskCheckboxBefore(item)))
  return { pos, parts: { marker, task } }
}

export function addDraggedSpan(doc: PMNode, spans: readonly TextSpan[], anchor: PointerBoundary, head: PointerBoundary) {
  const range = TextSelection.between(doc.resolve(anchor.pos), doc.resolve(head.pos))
  if (!(range instanceof TextSelection)) return
  const forward = range.anchor <= range.head
  return DisjointTextSelection.create(doc, [...spans, { from: range.from, to: range.to,
    fromParts: forward ? anchor.parts : head.parts, toParts: forward ? head.parts : anchor.parts,
  }], range.head, forward)
}

/** Keep ordinary prose dragging native. Only a text boundary that reaches
 * the marker column needs more information than the DOM range can hold. */
export function trackMarkerTextDrag(view: EditorView, previousSpans: (state: EditorState) => readonly TextSpan[]) {
  if (!view.dom.ownerDocument.elementFromPoint) return () => {}
  const win = view.dom.ownerDocument.defaultView!
  let cancel = () => {}
  const down = (event: MouseEvent) => {
    cancel()
    if (event.button !== 0 || event.detail > 1 || event.altKey || event.shiftKey ||
        !(event.target instanceof Element) || event.target.closest('button, figure, img, [draggable=true]')) return
    const additive = event.ctrlKey || event.metaKey
    // Ctrl+drags starting in text are already tracked by the Ctrl+click
    // gesture. Native checkbox widgets and generated labels bypass that path.
    if (additive && event.target.closest('p, h1, h2, h3, h4, h5, h6')) return
    const anchor = markerBoundaryAt(view, event)
    if (!anchor || !view.state.doc.resolve(anchor.pos).parent.isTextblock) return
    const spans = additive ? previousSpans(view.state) : undefined
    const original = view.state.doc
    let dragged = false
    const move = (e: MouseEvent) => {
      if (view.state.doc !== original) { cancel(); return }
      if (!dragged && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 4) return
      dragged = true
      const head = markerBoundaryAt(view, e)
      if (!head || (!anchor.parts && !head.parts && !(view.state.selection instanceof MarkerTextSelection))) return
      const $anchor = original.resolve(anchor.pos), $head = original.resolve(head.pos)
      if (!$head.parent.isTextblock || $anchor.pos === $head.pos) return
      const range = spans ? addDraggedSpan(original, spans, anchor, head)
        : anchor.parts || head.parts ? new MarkerTextSelection($anchor, $head, anchor.parts, head.parts)
        : new TextSelection($anchor, $head)
      if (range && (!range.eq(view.state.selection) || !view.state.selection.eq(range))) {
        view.focus()
        view.dispatch(view.state.tr.setSelection(range).setMeta('pointer', true))
      }
    }
    const up = (e: MouseEvent) => { move(e); cancel() }
    cancel = () => {
      win.removeEventListener('mousemove', move)
      win.removeEventListener('mouseup', up)
      win.removeEventListener('blur', cancel)
      win.removeEventListener('dragstart', cancel)
    }
    win.addEventListener('mousemove', move)
    win.addEventListener('mouseup', up)
    win.addEventListener('blur', cancel)
    win.addEventListener('dragstart', cancel)
  }
  view.dom.addEventListener('mousedown', down, true)
  return () => { cancel(); view.dom.removeEventListener('mousedown', down, true) }
}
