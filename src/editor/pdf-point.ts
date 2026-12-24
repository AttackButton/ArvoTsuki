import type { ReadingMark } from '../shared/attachment-state'

export interface PdfPoint {
  id: string
  page: number
  signal?: AbortSignal
}

// A selection can span many lines. Fit its first page as a whole, or start
// near the first line when the passage itself is taller than the reader.
export function markCenter(mark: ReadingMark, width: number, height: number, room: number) {
  if (!mark.boxes.length) {
    const [x, y] = mark.point ?? [.96, 0]
    // The pin is rendered at a fixed size, clamped to the paper's edge.
    return { x: Math.min(x * width, width - 26) + 12, y: Math.min(y * height, height - 26) + 12 }
  }
  let left = 1, right = 0, top = 1, bottom = 0
  for (const [x, y, w, h] of mark.boxes) {
    left = Math.min(left, x)
    right = Math.max(right, x + w)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y + h)
  }
  const first = mark.boxes[0]
  return {
    x: (left + right) / 2 * width,
    y: (bottom - top) * height <= room ? (top + bottom) / 2 * height :
      first[1] * height + Math.min(room / 3, first[3] * height / 2),
  }
}

// Keep the pane and the PDF independent. At the ends of a document the
// reader clamps scrollTop, so use the actual position after scrolling it.
export function centerPdfInNote(root: HTMLElement, frame: HTMLElement, y: number) {
  const pane = root.closest<HTMLElement>('.paper-scroll')
  if (!pane || root.closest('[data-preview-expanded], :fullscreen')) return
  const header = pane.querySelector('.split-header')?.getBoundingClientRect().height ?? 0
  const bar = pane.querySelector('.reading-scrollbar:not([hidden])')?.getBoundingClientRect().height ?? 0
  const middle = pane.getBoundingClientRect().top + header + (pane.clientHeight - header - bar) / 2
  pane.scrollTop += frame.getBoundingClientRect().top + y * (root.currentCSSZoom || 1) - middle
}
