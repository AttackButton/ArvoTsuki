import { Node } from '@tiptap/core'
import { avKind, avSource } from '../shared/av-media'
import { figureSizeAttributes, mediaSizeHTML, readMediaSize } from './media-size-attributes'
import { attachmentSourceURL } from '../shared/media-source-url'
import { documentIdHTML, readDocumentId } from './attachment-node'
import { isPlaybackMode } from '../shared/playback-mode'
import type { MediaPlaybackOptions } from './media-file-view'
import { MediaFileViews } from './media-file-views'

export function readMediaFigure(figure: Element) {
  const link = figure.firstElementChild
  if (figure.tagName !== 'FIGURE' || figure.getAttribute('data-notarium') !== 'media' ||
      figure.childNodes.length !== 1 || link?.tagName !== 'A' || link.children.length) return
  const src = link.getAttribute('href') ?? ''
  const name = link.textContent ?? ''
  if (!avSource(src) || !name.trim()) return
  const documentId = readDocumentId(figure, src)
  if (documentId === undefined) return
  const origin = figure.getAttribute('data-source-url')
  const sourceUrl = attachmentSourceURL(src, origin)
  const loop = figure.getAttribute('data-loop')
  const mode = figure.getAttribute('data-playback-mode')
  if (mode !== null && !isPlaybackMode(mode)) return
  if ((origin !== null && !sourceUrl) || (loop !== null && loop !== 'false' && loop !== 'true')) return
  const size = readMediaSize(figure, avKind(src) === 'video' ? 'video' : 'none')
  if (!size) return
  return { src, name, ...(documentId && { documentId }), ...(sourceUrl && { sourceUrl }),
    ...(loop === 'false' && { loop: false }), ...(mode && { playbackMode: mode }), ...size }
}

export function mediaName(src: string) {
  const filename = new URL(src).pathname.split('/').pop() || src
  try { return decodeURIComponent(filename).replace(/\0/g, '\uFFFD') } catch { return filename }
}

export const MediaFile = Node.create<{ playback?: MediaPlaybackOptions }, { views: MediaFileViews }>({
  name: 'mediaFile',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({
    src: { default: '', rendered: false },
    name: { default: '', rendered: false },
    sourceUrl: { default: null, rendered: false },
    documentId: { default: null, rendered: false, parseHTML: () => null },
    loop: { default: true, rendered: false },
    playbackMode: { default: null, rendered: false },
    ...figureSizeAttributes,
  }),
  parseHTML: () => [{ tag: 'figure[data-notarium="media"]', getAttrs: el => readMediaFigure(el) ?? false }],
  renderHTML: ({ node }) => {
    const sourceUrl = attachmentSourceURL(node.attrs.src, node.attrs.sourceUrl)
    return ['figure', { 'data-notarium': 'media', ...documentIdHTML(node.attrs), ...(sourceUrl && { 'data-source-url': sourceUrl }),
      ...(node.attrs.loop === false && { 'data-loop': 'false' }),
      ...(isPlaybackMode(node.attrs.playbackMode) && { 'data-playback-mode': node.attrs.playbackMode }),
      ...(avKind(node.attrs.src) === 'video' && mediaSizeHTML(node.attrs, 'video')) },
      ['a', { href: node.attrs.src }, node.attrs.name]]
  },
  renderText: ({ node }) => node.attrs.name,
  addStorage: () => ({ views: new MediaFileViews() }),
  dispatchTransaction({ transaction, next }) {
    const restore = this.storage.views.beforeEdit(transaction, () => this.editor.state.doc)
    try { next(transaction) } finally { restore?.() }
  },
  addNodeView() { return ({ node, getPos, view }) => this.storage.views.attach(node, this.options.playback, getPos, view) },
})
