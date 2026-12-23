import type { EditorView } from '@tiptap/pm/view'
import { minimumTableRoom } from '../shared/table'
import { objectMinimum } from './object-minimum'
import { minimumColumnWidth } from './table-display-widths'

export function contentLeft(element: HTMLElement) {
  const rect = element.getBoundingClientRect()
  return rect.left + (parseFloat(getComputedStyle(element).paddingLeft) || 0) * (element.currentCSSZoom || 1)
}

function minimumRoom(element: HTMLElement, step: number) {
  const zoom = element.currentCSSZoom || 1
  if (element.matches('.tableWrapper')) {
    const columns = element.querySelector(':scope > table > colgroup')?.childElementCount ?? 0
    const controls = parseFloat(getComputedStyle(element).paddingRight) || 0
    return (Math.max(minimumTableRoom, columns * minimumColumnWidth) + controls) * zoom
  }
  if (element.tagName === 'FIGURE') {
    if (element.matches('.youtube-card')) return objectMinimum('youtubeCard', 16 / 9, element.hasAttribute('data-player-open')).width * zoom
    if (element.matches('.media-file')) return objectMinimum('mediaFile', 16 / 9, !!element.querySelector('audio, video')).width * zoom
    return objectMinimum('documentFile', 1).width * zoom
  }
  // Reserve the editor's 24ch writing column. An image can use less room,
  // provided its aspect ratio and the minimum side used by resize survive.
  const image = element.querySelector<HTMLImageElement>('img[data-page-image]')
  if (image && !element.textContent?.trim() && image.naturalHeight)
    return objectMinimum('image', image.naturalWidth / image.naturalHeight).width * zoom
  return step * 6
}

export function moveStep(element: HTMLElement) {
  return (parseFloat(getComputedStyle(element).getPropertyValue('--folio-line-step')) || 36) * (element.currentCSSZoom || 1)
}

export function moveRight(view: EditorView, element: HTMLElement) {
  const boundary = element.closest<HTMLElement>('td, th') ?? view.dom
  // A wide line can scroll the editor horizontally to reveal the caret.
  // Its translated left edge doesn't give the next indent extra page width.
  return boundary.getBoundingClientRect().right - boundary.scrollLeft * (boundary.currentCSSZoom || 1)
}

export function maxRowIndent(element: HTMLElement, step: number, room: number) {
  const free = room - contentLeft(element) - minimumRoom(element, step)
  return Math.max(0, Math.floor(free / step))
}
