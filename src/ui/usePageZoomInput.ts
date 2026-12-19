import { useEffect, useEffectEvent, type RefObject } from 'react'
import { keyboardAction, type Bindings } from '../editor/shortcut-map'
import { readingLayout } from '../shared/reading-layout'

type ZoomStep = -1 | 0 | 1
type ScreenPoint = { clientX: number; clientY: number }

/** Keep the same passage in view when scaling reflows a long document. */
export function captureZoomAnchor(article: HTMLElement | null, point?: ScreenPoint) {
  if (!article || article.scrollTop === 0) return null
  const doc = article.ownerDocument
  const paper = article.querySelector('.paper')
  if (!paper) return null
  const bounds = article.getBoundingClientRect()
  const column = paper.getBoundingClientRect()
  const center = { clientX: column.left + column.width / 2, clientY: bounds.top + bounds.height / 2 }
  for (const { clientX, clientY } of point ? [point, center] : [center]) {
    const range = doc.caretRangeFromPoint(clientX, clientY)
    if (range && paper.contains(range.startContainer) && range.getClientRects().length)
      return { range, top: range.getBoundingClientRect().top }
  }
  return null
}

export function usePageZoomInput(
  container: RefObject<HTMLElement | null>,
  pageId: string | undefined,
  currentZoom: () => number,
  changeZoom: (value: number, point?: ScreenPoint) => void,
  bindings?: Bindings,
) {
  const zoomKey = useEffectEvent((event: KeyboardEvent): ZoomStep | null => {
    if (event.defaultPrevented) return null
    const action = keyboardAction(event, bindings, 'zoom')
    return action === 'zoomIn' ? 1 : action === 'zoomOut' ? -1 : action === 'zoomReset' ? 0 : null
  })
  const zoom = useEffectEvent((direction: ZoomStep, point?: ScreenPoint) => {
    const { min, max, initial, step } = readingLayout.pageZoom
    const current = currentZoom()
    const next = direction === 0 ? initial : Math.max(min, Math.min(max, current + direction * step))
    if (next !== current) changeZoom(next, point)
  })

  useEffect(() => {
    const article = container.current
    if (!pageId || !article) return
    const doc = article.ownerDocument

    const keydown = (event: KeyboardEvent) => {
      const direction = zoomKey(event)
      if (direction === null || doc.querySelector('dialog[open]')) return
      if (event.target instanceof Element) {
        if (event.target.closest('input, select, textarea, .document-preview:has(.document-pdf)')) return
        const editable = event.target.closest('[contenteditable="true"]')
        if (editable && !article.contains(editable)) return
      }
      event.preventDefault()
      event.stopPropagation()
      zoom(direction)
    }

    let lastWheelTime = -Infinity
    let lastDirection = 0
    let distance = 0
    function wheel(event: WheelEvent) {
      if (!event.ctrlKey || event.shiftKey || event.altKey || event.metaKey || event.defaultPrevented ||
          event.getModifierState('AltGraph') || !event.deltaY) {
        lastWheelTime = -Infinity
        return
      }
      if (event.target instanceof Element && event.target.closest('input, select, textarea, .document-preview:has(.document-pdf)')) return
      event.preventDefault()
      const direction = event.deltaY < 0 ? 1 : -1
      const fresh = event.timeStamp - lastWheelTime > 200 || lastDirection !== direction
      lastWheelTime = event.timeStamp
      lastDirection = direction
      // A mouse notch arrives as one large delta. Trackpads send many small
      // deltas; respond immediately, then accumulate travel for each step.
      const threshold = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 60 : 1
      distance = fresh ? threshold : distance + Math.abs(event.deltaY)
      if (distance >= threshold) {
        distance = 0
        zoom(direction, event)
      }
    }

    // A key transferred from an editor command must reach zoom before
    // the editor suppresses its old binding.
    doc.addEventListener('keydown', keydown, true)
    article.addEventListener('wheel', wheel, { passive: false })
    return () => {
      doc.removeEventListener('keydown', keydown, true)
      article.removeEventListener('wheel', wheel)
    }
  }, [container, pageId])
}
