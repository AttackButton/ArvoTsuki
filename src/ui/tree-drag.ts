import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { createTreeDragScroll } from './tree-drag-scroll'

type Point = { x: number; y: number }
type Gesture = Point & {
  pointer: number; ids: string[]; label: string; preview?: HTMLElement
  scroll?: ReturnType<typeof createTreeDragScroll>
  wheelAt?: Point
}
export type DragPhase = 'hover' | 'scrolling' | 'release'

function dropTargetAt(x: number, y: number) {
  const hit = document.elementFromPoint(x, y)
  // Chromium reports the scroll container itself on a native scrollbar.
  // Only empty space inside a root list can accept a drop at the root.
  if (!hit || hit.matches('.tree-branch-scroll')) return null
  if (hit.matches('.tree-scroll, .favorites-tree')) {
    const box = hit.getBoundingClientRect()
    const left = box.left + hit.clientLeft
    const top = box.top + hit.clientTop
    if (x < left || x >= left + hit.clientWidth || y < top || y >= top + hit.clientHeight) return null
  }
  return hit
}

function dragPreview(label: string) {
  const preview = document.createElement('div')
  preview.className = 'tree-drag-preview'
  preview.setAttribute('aria-hidden', 'true')
  const caption = document.createElement('span')
  caption.textContent = label
  preview.append(caption)
  document.body.append(preview)
  return preview
}

// Keep the gesture inside the window. Chromium's native drag scrolls even
// over valid rows, and on X11 the system drag consumes wheel events.
export function useTreeDrag(
  update: (hit: Element | null, point: Point, ids: string[], phase: DragPhase) => void,
  clear: () => void,
) {
  const gesture = useRef<Gesture | null>(null)
  const suppressClick = useRef(false)
  const [dragging, setDragging] = useState(false)

  function start(event: ReactPointerEvent, ids: string[], label: string) {
    if (gesture.current?.preview || !event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return
    const target = event.target.closest('button') ?? event.currentTarget
    target.setPointerCapture(event.pointerId)
    gesture.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, ids, label }
  }

  function refresh(release = false) {
    const current = gesture.current
    if (!current?.preview) return
    const { x, y, ids } = current
    const hit = dropTargetAt(x, y)
    if (release) current.scroll?.stop()
    const scrolling = !release && !current.wheelAt && current.scroll?.update(hit, x, y)
    update(hit, { x, y }, ids, release ? 'release' : scrolling ? 'scrolling' : 'hover')
  }

  // A release can arrive after this animation frame but before Chromium
  // sends its scroll event. Paint the insertion line with the moving rows.
  const syncPreview = useEffectEvent(() => {
    const current = gesture.current
    if (!current?.preview) return
    const { x, y, ids } = current
    const hit = dropTargetAt(x, y)
    if (hit?.closest('.tree-scroll')) flushSync(() => update(hit, { x, y }, ids, 'scrolling'))
  })

  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const current = gesture.current
    if (!current || current.pointer !== event.pointerId || !(event.buttons & 1)) return
    const { clientX: x, clientY: y } = event
    const starting = !current.preview
    if (!current.preview) {
      if (Math.hypot(x - current.x, y - current.y) < 5) return
      // Capture on the tree only after crossing the click threshold.
      event.currentTarget.setPointerCapture(event.pointerId)
      suppressClick.current = true
      current.preview = dragPreview(current.label)
      current.scroll = createTreeDragScroll(event.currentTarget, syncPreview)
      setDragging(true)
    }
    // Ignore small pointer jitters while the wheel controls the list.
    if (current.wheelAt && Math.hypot(x - current.wheelAt.x, y - current.wheelAt.y) >= 4)
      current.wheelAt = undefined
    current.x = x
    current.y = y
    current.preview.style.transform = `translate(${x}px, ${y}px)`
    if (!starting) refresh()
  }

  // The first move can already reach the drop zone mounted with the preview.
  useLayoutEffect(() => {
    if (dragging) refresh()
  }, [dragging])

  function end() {
    const current = gesture.current
    gesture.current = null
    if (!current?.preview) return
    current.scroll?.stop()
    current.preview.remove()
    setDragging(false)
    clear()
  }

  useEffect(() => {
    if (!dragging) return
    function wheel() {
      const current = gesture.current
      if (!current?.preview) return
      current.scroll?.stop()
      current.wheelAt = { x: current.x, y: current.y }
      refresh()
    }
    function key(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      end()
    }
    window.addEventListener('keydown', key, true)
    // The wheel can also take over while the pointer is outside the tree.
    window.addEventListener('wheel', wheel, { capture: true, passive: true })
    window.addEventListener('blur', end)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('wheel', wheel, true)
      window.removeEventListener('blur', end)
      gesture.current?.scroll?.stop()
      gesture.current?.preview?.remove()
    }
  }, [dragging])

  return {
    dragging, start, isDragging: () => !!gesture.current?.preview, onScroll: () => refresh(),
    events: {
      onPointerDownCapture: () => { if (!gesture.current) suppressClick.current = false },
      onPointerMove: move,
      onPointerUp(event: ReactPointerEvent) {
        const current = gesture.current
        if (current?.pointer !== event.pointerId) return
        current.x = event.clientX
        current.y = event.clientY
        refresh(true)
        end()
      },
      onPointerCancel(event: ReactPointerEvent) {
        if (gesture.current?.pointer === event.pointerId) end()
      },
      onLostPointerCapture(event: ReactPointerEvent) {
        if (gesture.current?.pointer === event.pointerId && !event.currentTarget.hasPointerCapture(event.pointerId))
          end()
      },
      onClickCapture(event: MouseEvent) {
        if (!suppressClick.current || !event.detail) return
        event.preventDefault()
        event.stopPropagation()
      },
    },
  }
}
