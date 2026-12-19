import type { EditorState } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { EditorView } from '@tiptap/pm/view'
import { listDecorations } from '../editor/lists'
import { measureMedia, mediaKinds, referenceSize, type MediaKind, type SizeChoice } from '../editor/page-media-sizes'
import { hasObjectSize, layoutObject, objectKind, viewportKind } from '../editor/object-size'
import { layoutPageImage } from '../editor/sized-image-view'
import { pageImageView } from '../editor/animated-image-view'
import type { DesktopAPI, Preferences } from '../shared/api'
import { pageLayoutFor, pageWidthCSS } from '../shared/reading-layout'
import { webImageURL } from '../shared/animated-image'
import { avAssetPath, avPlaybackURL } from '../shared/av-media'

// Read only local metadata, without starting playback, decoding a frame or
// opening any web content. Limit the number of concurrently open decoders.
async function localVideoSizes(jobs: (() => Promise<void>)[]) {
  await Promise.all(Array.from({ length: Math.min(jobs.length, 3) }, async () => {
    while (jobs.length) await jobs.pop()!()
  }))
}

function localThumbnail(dom: HTMLElement, node: PMNode) {
  return new Promise<void>(resolve => {
    const video = document.createElement('video')
    video.preload = 'metadata'
    const timer = window.setTimeout(finish, 3000)
    function finish() {
      window.clearTimeout(timer)
      video.onerror = video.onloadedmetadata = null
      if (video.videoWidth && video.videoHeight) {
        const button = document.createElement('button')
        button.className = 'media-video-thumbnail'
        const canvas = document.createElement('canvas')
        const scale = Math.min(1, 320 / video.videoWidth, 240 / video.videoHeight)
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
        button.append(canvas)
        dom.append(button)
        layoutObject(dom, node)
      }
      video.removeAttribute('src')
      video.load()
      resolve()
    }
    video.onloadedmetadata = video.onerror = finish
    video.src = avPlaybackURL(node.attrs.src)!
  })
}

export async function waitForImageSizes(view: EditorView) {
  const images = Array.from(view.dom.querySelectorAll<HTMLImageElement>('img[data-page-image]:not([hidden])'))
  const pending = images.filter(image => !image.complete)
  // Old notes can reference an unavailable remote image. Measure the images
  // that load in this window, just as the page menu uses displayed images.
  if (pending.length) {
    let timer: number | undefined
    try {
      await Promise.race([Promise.allSettled(pending.map(image => image.decode())),
        new Promise<void>(resolve => { timer = window.setTimeout(resolve, 5000) })])
    } finally { window.clearTimeout(timer) }
  }
  // Chromium can expose intrinsic dimensions before delivering the load event
  // that normally applies the stored display width or height to the node view.
  images.forEach(layoutPageImage)
}

// Measure a closed page with the same margins, zoom, list decorations and CSS
// as the visible page. Only one measurement view is mounted at a time.
export async function measurePageMedia(state: EditorState, kind: MediaKind, choice: SizeChoice,
  viewport: HTMLElement, prefs: Preferences, pageId: string, readAnimation: DesktopAPI['readAnimation']) {
  const available = getComputedStyle(viewport)
  const width = viewport.clientWidth - parseFloat(available.paddingLeft) - parseFloat(available.paddingRight)
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;right:110vw;top:0;visibility:hidden;pointer-events:none'
  host.style.width = width + 'px'
  host.inert = true
  host.setAttribute('aria-hidden', 'true')
  const paper = document.createElement('div')
  paper.className = 'paper'
  paper.style.setProperty('--page-width', pageWidthCSS(pageLayoutFor(prefs, pageId), prefs.fontSize))
  paper.style.setProperty('--page-zoom', String((prefs.pageZoomOverrides[pageId] ?? prefs.pageZoom) / 100))
  const body = document.createElement('div')
  body.className = 'reading-body'
  paper.append(body)
  host.append(paper)
  viewport.append(host)
  let view: EditorView | undefined
  try {
    const decorations = listDecorations(state.doc, prefs.listFormat, 'measure', prefs.listMarkersByLevel)
    const pending: Promise<void>[] = []
    const videos: (() => Promise<void>)[] = []
    const kinds = mediaKinds(kind)
    function offlineCard(node: PMNode) {
      const dom = document.createElement('figure')
      const type = objectKind(node)
      if (!type || !kinds.includes(type)) return { dom }
      if (type === 'youtubeCard') {
        dom.className = 'youtube-card'
        const poster = document.createElement('div')
        poster.className = 'youtube-poster'
        dom.append(poster)
        layoutObject(dom, node)
      } else {
        dom.dataset.sizePlaceholder = ''
        if (viewportKind(type) && hasObjectSize(node.attrs)) {
          const documentPreview = type === 'documentFile'
          dom.className = documentPreview ? 'document-file' : 'website-card'
          const preview = document.createElement('div')
          preview.className = documentPreview ? 'document-preview' : 'website-viewport'
          if (documentPreview && node.attrs.halfSize) preview.style.height = '65vh'
          dom.append(preview)
          layoutObject(dom, node)
        }
        if (type === 'mediaFile' && avAssetPath.test(node.attrs.src) && prefs.showLocalVideoThumbnails &&
            (node.attrs.playbackMode ?? prefs.localMediaMode) !== 'file') {
          dom.className = 'media-file'
          videos.push(() => localThumbnail(dom, node))
        }
      }
      return { dom }
    }
    view = new EditorView(body, {
      state, editable: () => false, attributes: { class: 'tiptap' }, decorations: () => decorations,
      nodeViews: {
        image(node) {
          // Measuring a closed note must not start a remote image download.
          if (!kinds.includes('image') || webImageURL(node.attrs.src)) return { dom: document.createElement('span') }
          const image = pageImageView(node, {
            read: readAnimation, preferences: () => prefs, openFile() {}, openLink() {},
          })
          if (image.ready) pending.push(image.ready)
          return image
        },
        youtubeCard: offlineCard, mediaFile: offlineCard, websiteCard: offlineCard, documentFile: offlineCard,
      },
    })
    await Promise.all([...pending, localVideoSizes(videos)])
    if (kinds.includes('image')) await waitForImageSizes(view)
    const sizes = measureMedia(view, kind)
    const reference = referenceSize(sizes, choice)
    if (reference !== undefined) return { sizes, reference }
  } finally {
    view?.destroy()
    host.remove()
  }
}
