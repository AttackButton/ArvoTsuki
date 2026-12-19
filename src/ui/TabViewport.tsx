import { t } from '../i18n'
import { useLayoutEffect, useRef, type PointerEvent, type ReactNode, type RefObject } from 'react'

interface Props {
  bar: RefObject<HTMLDivElement | null>
  tabs: readonly { id: string }[]
  onEmptyMenu: (at: { x: number; y: number }) => void
  children: ReactNode
}

type Drag = { pointer: number; x: number; y: number; left: number; scale: number }

export function TabViewport({ bar, tabs, onEmptyMenu, children }: Props) {
  const viewport = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const thumbScale = useRef(0)

  useLayoutEffect(() => {
    const area = viewport.current!
    const list = bar.current!
    const rail = track.current!
    const handle = thumb.current!
    let lastWidth = list.clientWidth

    function position() {
      handle.style.transform = `translateX(${list.scrollLeft * thumbScale.current}px)`
    }
    function measure() {
      const width = list.clientWidth
      const overflow = list.scrollWidth - width
      const previousWidth = lastWidth
      lastWidth = width
      rail.hidden = !width || overflow <= 0
      if (rail.hidden) return
      if (width < previousWidth) {
        // Keep a visible tab in view, but don't undo a manual scroll away from it.
        const active = list.querySelector<HTMLElement>('.page-tab.current')
        if (active && active.offsetLeft >= list.scrollLeft - 1 &&
            active.offsetLeft + active.offsetWidth <= list.scrollLeft + previousWidth + 1)
          active.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
      const size = Math.min(width - 1, Math.max(32, width * width / list.scrollWidth))
      thumbScale.current = (width - size) / overflow
      handle.style.width = size + 'px'
      position()
    }
    function wheel(event: WheelEvent) {
      if (rail.hidden || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return
      const { deltaMode, deltaX, deltaY } = event
      const delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY
      if (!delta) return
      const unit = deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 :
        deltaMode === WheelEvent.DOM_DELTA_PAGE ? list.clientWidth : 1
      event.preventDefault()
      list.scrollLeft += delta * unit
    }

    // Renames and font changes can resize the tabs without resizing their container.
    const sizes = new ResizeObserver(measure)
    sizes.observe(list)
    for (const tab of list.children) sizes.observe(tab)
    list.addEventListener('scroll', position)
    area.addEventListener('wheel', wheel, { passive: false })
    measure()
    return () => {
      sizes.disconnect()
      list.removeEventListener('scroll', position)
      area.removeEventListener('wheel', wheel)
    }
  }, [bar, tabs])

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || track.current!.hidden || !(event.target instanceof Element)) return
    const list = bar.current!
    const area = event.currentTarget
    let scale = -1
    if (track.current!.contains(event.target)) {
      scale = 1 / thumbScale.current
      if (event.target === track.current) {
        const offset = event.clientX - track.current.getBoundingClientRect().left
        list.scrollLeft = (offset - thumb.current!.getBoundingClientRect().width / 2) * scale
      }
      area.dataset.drag = 'thumb'
      area.setPointerCapture(event.pointerId)
    } else {
      const title = event.target.closest('[role="tab"]')
      if (!title || event.pointerType === 'touch' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
      title.setPointerCapture(event.pointerId)
    }
    event.preventDefault()
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: list.scrollLeft, scale }
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current
    if (!origin || event.pointerId !== origin.pointer || !(event.buttons & 1)) return
    const delta = event.clientX - origin.x
    const area = event.currentTarget
    if (!area.dataset.drag) {
      if (Math.hypot(delta, event.clientY - origin.y) < 5) return
      // Transfer capture only after the drag threshold. A release now targets
      // the viewport, so the click cannot activate or close a tab.
      area.setPointerCapture(event.pointerId)
      area.dataset.drag = 'tabs'
    }
    bar.current!.scrollLeft = origin.left + delta * origin.scale
  }

  return <div ref={viewport} className="tab-viewport" onPointerDown={start} onPointerMove={move}
    onLostPointerCapture={event => {
      if (event.pointerId !== drag.current?.pointer || event.currentTarget.hasPointerCapture(event.pointerId)) return
      drag.current = null
      delete event.currentTarget.dataset.drag
    }}>
    <div className="page-tabs" role="tablist" aria-label={t('Abas de notas')} ref={bar}
      onContextMenu={event => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onEmptyMenu({ x: event.clientX, y: event.clientY })
      }}>{children}</div>
    <div className="tab-scrollbar" ref={track} hidden aria-hidden="true">
      <div className="tab-scroll-thumb" ref={thumb} />
    </div>
  </div>
}
