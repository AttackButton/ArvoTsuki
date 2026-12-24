import { NodeSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { ReadingPosition } from '../shared/api'

// A reader can switch tabs or close the window while the first frame is
// still loading. Keep the intended anchor only at the provisional scrollTop.
const waitingForFrame = new WeakMap<HTMLElement, { top: number; anchor: NonNullable<ReadingPosition['anchor']> }>()

export function captureReadingPosition(area: HTMLElement, view: EditorView, revision: string | null): ReadingPosition {
  const top = Math.max(0, area.scrollTop)
  const left = Math.max(0, view.dom.scrollLeft)
  const pending = waitingForFrame.get(area)
  if (pending && pending.top === top && pending.anchor.revision === revision)
    return { top, left, anchor: pending.anchor }
  waitingForFrame.delete(area)
  const anchor = top && revision ? visiblePassage(area, view) : undefined
  return anchor && revision ? { top, left, anchor: { ...anchor, revision } } : { top, left }
}

export function visiblePassage(area: HTMLElement, view: EditorView) {
  const visible = area.getBoundingClientRect()
  const text = view.dom.getBoundingClientRect()
  const y = visible.top + 1
  if (y < text.top || y >= text.bottom) return
  const x = (Math.max(visible.left, text.left) + Math.min(visible.right, text.right)) / 2
  const hit = view.posAtCoords({ left: x, top: y })
  if (!hit) return
  // The midpoint can be to the right of a narrow video. ProseMirror then
  // returns the boundary after it, whose coordinates follow the next line.
  // Use the actual card under the top edge, including between adjacent videos.
  const at = view.state.doc.resolve(hit.pos)
  if (!at.parent.inlineContent) {
    for (const before of [true, false]) {
      const node = before ? at.nodeBefore : at.nodeAfter
      if (node?.type.name !== 'mediaFile') continue
      const pos = before ? hit.pos - node.nodeSize : hit.pos
      const card = view.nodeDOM(pos)
      if (!(card instanceof Element)) continue
      const box = card.getBoundingClientRect()
      if (box.top <= y && y < box.bottom) return { pos, offset: box.top - visible.top }
    }
  }
  const offset = view.coordsAtPos(hit.pos).top - visible.top
  return { pos: hit.pos, offset }
}

export function restoreReadingPosition(area: HTMLElement, view: EditorView, revision: string | null, saved?: ReadingPosition) {
  const text = view.dom
  waitingForFrame.delete(area)
  text.scrollLeft = saved?.left ?? 0
  area.scrollTop = saved?.top ?? 0
  if (!saved) return () => {}
  const { top, left, anchor } = saved
  return keepPassageInView(area, view, () => {
    text.scrollLeft = left
    waitingForFrame.delete(area)
    if (anchor && anchor.revision === revision && anchor.pos <= view.state.doc.content.size) {
      const card = view.state.doc.nodeAt(anchor.pos)?.type.name === 'mediaFile' && view.nodeDOM(anchor.pos)
      if (card instanceof Element) {
        // A video starts as a short caption. Leave it in the viewport so
        // IntersectionObserver can request its frame. On resize, align the
        // original pixel inside the card as soon as it exists.
        const box = card.getBoundingClientRect()
        const offset = Math.max(anchor.offset, 2 - box.height)
        area.scrollTop += box.top - area.getBoundingClientRect().top - offset
        if (offset !== anchor.offset) waitingForFrame.set(area, { top: area.scrollTop, anchor })
      } else {
        const lineTop = view.coordsAtPos(anchor.pos).top
        area.scrollTop += lineTop - area.getBoundingClientRect().top - anchor.offset
      }
    } else area.scrollTop = top
  })
}

export function positionLinkOccurrence(area: HTMLElement, view: EditorView) {
  const selection = view.state.selection
  return keepPassageInView(area, view, () => {
    if (!view.state.selection.eq(selection)) return
    const card = selection instanceof NodeSelection ? view.nodeDOM(selection.from) : null
    const target = card instanceof Element ? card.getBoundingClientRect() : view.coordsAtPos(selection.from, 1)
    const lineHeight = parseFloat(getComputedStyle(view.dom).lineHeight) * (view.dom.currentCSSZoom || 1)
    const margin = Math.min(1.5 * lineHeight, area.clientHeight / 4)
    area.scrollTop += target.top - area.getBoundingClientRect().top - margin
  })
}

// Use viewport pixels for both the zoomed note and its unzoomed scroll pane.
// The search panel already reduces the pane's height. A sticky split header
// and a horizontal scrollbar can cover part of the remaining space.
export function positionSearchResult(view: EditorView, element?: HTMLElement) {
  const area = view.dom.closest<HTMLElement>('.paper-scroll')
  if (!area) return
  const selection = view.state.selection
  return keepPassageInView(area, view, () => {
    if (!element && !selection.eq(view.state.selection)) return
    const node = element ?? (selection instanceof NodeSelection ? view.nodeDOM(selection.from) : null)
    if (node instanceof Element && (!area.contains(node) || node.closest('[data-preview-expanded]'))) return
    const box = node instanceof Element ? node.getBoundingClientRect() : null
    const top = box?.top ?? view.coordsAtPos(selection.from, 1).top
    const bottom = box?.bottom ?? view.coordsAtPos(selection.to, -1).bottom
    const pane = area.getBoundingClientRect()
    const header = area.querySelector('.split-header')?.getBoundingClientRect().height ?? 0
    const bar = area.querySelector('.reading-scrollbar:not([hidden])')?.getBoundingClientRect().height ?? 0
    const room = area.clientHeight - header - bar
    if (room <= 0) return
    // If a whole table or card won't fit, show its beginning.
    const inset = Math.max(0, (room - (bottom - top)) / 2)
    area.scrollTop += top - pane.top - header - inset
  }, true)
}

// Initial fonts, posters and local images can finish loading after the editor mounts.
// Keep the passage aligned during layout, until the reader moves or edits again.
export function keepPassageInView(area: HTMLElement, view: EditorView, align: () => void, watchPane = false) {
  let restoring = true
  let appliedTop = area.scrollTop
  let appliedHeight = area.scrollHeight
  function restore() {
    if (!restoring || !view.dom.isConnected) return
    align()
    appliedTop = area.scrollTop
    appliedHeight = area.scrollHeight
  }
  const observer = new ResizeObserver(restore)
  function stop() {
    restoring = false
    observer.disconnect()
    for (const event of ['wheel', 'pointerdown', 'keydown', 'beforeinput'])
      document.removeEventListener(event, stop, true)
    area.removeEventListener('scroll', moved)
  }
  function moved() {
    if (Math.abs(area.scrollTop - appliedTop) <= 1) return
    // Chromium can adjust scrollTop for a layout change before ResizeObserver
    // runs. Explicit wheel, pointer and keyboard input already stops us.
    if (area.scrollHeight !== appliedHeight) restore()
    else stop()
  }
  for (const event of ['wheel', 'pointerdown', 'keydown', 'beforeinput'])
    document.addEventListener(event, stop, { passive: true, capture: true })
  area.addEventListener('scroll', moved)
  observer.observe(view.dom)
  if (watchPane) observer.observe(area)
  restore()
  return stop
}
