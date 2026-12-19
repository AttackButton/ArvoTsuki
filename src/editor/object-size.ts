import type { Node as PMNode, Attrs } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import type { Transaction } from '@tiptap/pm/state'
import { AttrStep } from '@tiptap/pm/transform'
import { closeHistory } from '@tiptap/pm/history'
import { avKind } from '../shared/av-media'
import { documentFormat } from '../shared/document-file'
import { pageImageElement } from './sized-image-view'
import type { MediaOccurrence } from './media-actions'
import './object-size.css'

import { type ObjectKind, type Dimensions, viewportKind } from './object-minimum'
export * from './object-minimum'
export type Preference = { width?: number | null; height?: number | null; widthPercent?: number | null; halfSize?: boolean }

export function objectKind(node: PMNode): ObjectKind | undefined {
  switch (node.type.name) {
    case 'image': case 'youtubeCard': case 'websiteCard': return node.type.name
    case 'documentFile': if (documentFormat(node.attrs.src) === 'pdf') return 'documentFile'; break
    case 'mediaFile': if (avKind(node.attrs.src) === 'video') return 'mediaFile'
  }
}
export function objectSurface(dom: HTMLElement, kind: ObjectKind): HTMLElement | null {
  switch (kind) {
    case 'image': return pageImageElement(dom)
    case 'websiteCard': return dom.querySelector('.website-viewport')
    case 'documentFile': return dom.querySelector('.document-preview:not([hidden])')
    case 'youtubeCard': return dom
    case 'mediaFile': return dom.querySelector('video, .media-video-thumbnail:not([hidden])')
  }
}

export function videoRatio(dom: HTMLElement) {
  const element = dom.querySelector('video, .media-video-thumbnail canvas, .media-video-thumbnail img')
  if (element instanceof HTMLVideoElement && element.videoWidth) return element.videoWidth / element.videoHeight
  if (element instanceof HTMLCanvasElement && element.width) return element.width / element.height
  if (element instanceof HTMLImageElement && element.naturalWidth) return element.naturalWidth / element.naturalHeight
  return 16 / 9
}

export function objectSize(dom: HTMLElement, kind: ObjectKind): Dimensions | undefined {
  const surface = objectSurface(dom, kind)
  if (!surface || surface.hidden || surface instanceof HTMLImageElement && !surface.naturalWidth) return
  const scale = dom.currentCSSZoom || 1
  const width = dom.getBoundingClientRect().width / scale
  if (kind === 'image') {
    const rect = surface.getBoundingClientRect()
    return rect.width && rect.height ? { width: rect.width / scale, height: rect.height / scale } : undefined
  }
  const height = kind === 'youtubeCard' ? width * 9 / 16 : surface.getBoundingClientRect().height / scale
  return width && height ? { width, height } : undefined
}

export function preferredWidth(attrs: Attrs, ratio: number, viewport: boolean) {
  if (attrs.halfSize) return '50%'
  if (attrs.widthPercent) return attrs.widthPercent + '%'
  if (attrs.width) return attrs.width + 'px'
  if (attrs.height && !viewport) return (attrs.height * ratio) + 'px'
  return ''
}

export function layoutObject(dom: HTMLElement, node: PMNode, attrs: Attrs = node.attrs) {
  const kind = objectKind(node)
  if (!kind || kind === 'image') return
  const viewport = viewportKind(kind)
  const ratio = kind === 'mediaFile' ? videoRatio(dom) : 16 / 9
  const width = preferredWidth(attrs, ratio, viewport)
  dom.style.setProperty(kind === 'youtubeCard' ? '--youtube-width' : '--object-width', width)
  if (viewport) {
    dom.toggleAttribute('data-half-size', !!attrs.halfSize)
    dom.style.setProperty('--object-height', attrs.height ? Math.max(240, attrs.height) + 'px' : '')
    dom.dataset.viewport = kind
  }
  if (kind === 'mediaFile') dom.toggleAttribute('data-video-size', !!width)
}

export const hasObjectSize = (attrs: Attrs) => !!(attrs.width || attrs.height || attrs.widthPercent || attrs.halfSize)

export function setObjectSize(tr: Transaction, pos: number, node: PMNode, attrs: Preference) {
  for (const key of ['width', 'height', 'widthPercent', 'halfSize'] as const) {
    const value = attrs[key] ?? (key === 'halfSize' ? false : null)
    if (key in node.attrs && node.attrs[key] !== value) tr.setNodeAttribute(pos, key, value)
  }
}

export function commitObjectSize(view: EditorView, pos: number | undefined, node: PMNode, attrs: Preference) {
  if (pos === undefined || view.isDestroyed || !view.editable || view.state.doc.nodeAt(pos) !== node) return
  const tr = view.state.tr
  setObjectSize(tr, pos, node, attrs)
  if (tr.docChanged) view.dispatch(closeHistory(tr))
}

// Each size edit can set several attributes on one occurrence. Count the
// changed positions and keep the next keystroke out of this undo step.
export function commitSizeBatch(view: EditorView, tr: Transaction) {
  if (!tr.docChanged || view.isDestroyed || !view.editable || view.state.doc !== tr.before) return false
  const positions = new Set(tr.steps.filter(step => step instanceof AttrStep).map(step => step.pos))
  view.dispatch(closeHistory(tr))
  if (view.state.doc === tr.before) return false
  view.dispatch(closeHistory(view.state.tr))
  view.dom.dispatchEvent(new CustomEvent('resized-objects', { detail: positions.size }))
  return true
}

export function requestObjectSize(view: EditorView, cards: MediaOccurrence[]) {
  if (!cards.length || view.isDestroyed || !view.editable) return
  if (cards.every(({ pos, node }) => view.state.doc.nodeAt(pos) === node && objectKind(node)))
    view.dom.dispatchEvent(new CustomEvent('edit-object-size', { detail: cards }))
}
