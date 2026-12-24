import { t } from '../i18n'
import { reportLiveMedia } from './live-media'
import { animationFrames, animationFrameTime } from './animation-frames'
import { mediaBookmarksButton } from './media-bookmark-menu'
import { precisionChanged, registerPrecision, type PrecisionController } from './precision'
import { retainedView } from './retained-views'
import type { Node as PMNode } from '@tiptap/pm/model'
import { addKeepCopyControl, type CopyControls } from './keep-copy-control'
import { NodeSelection } from '@tiptap/pm/state'
import type { EditorView, NodeView } from '@tiptap/pm/view'
import type { AnimationMode, DesktopAPI, Preferences } from '../shared/api'
import { webImageURL, webImageFormatHint, isStaticImageURL } from '../shared/animated-image'
import { assetPath } from '../shared/image-asset'
import { isPlaybackMode } from '../shared/playback-mode'
import { layoutPageImage, sizedImageView, updatePageImageSize } from './sized-image-view'
import { imageFormatLabel, imagePropertiesChanged, imagePropertiesText } from './image-properties'

export interface AnimationOptions extends CopyControls {
  read: DesktopAPI['readAnimation']
  precisionApi?: Pick<DesktopAPI, 'mediaSpeed'>
  preferences(): Partial<Pick<Preferences, 'localAnimationMode' | 'webAnimationMode' | 'playAnimationsOnOpen' | 'keepAnimationPlaying'>>
  inBackground?(): boolean
  openFile(src: string, name: string): void
  openLink(url: string): void
}

const localTracks = new WeakMap<Node, () => Promise<boolean>>()

/** Check the actual track, including a local card explicitly shown as a file. */
export async function isLocalAnimation(dom: Node | null) {
  const track = dom && localTracks.get(dom)
  return track ? track().catch(() => false) : false
}

export function refreshAnimationViews(view: EditorView, entering = false) {
  for (const element of view.dom.querySelectorAll('.animation-card'))
    element.dispatchEvent(new Event(entering ? 'animation-open' : 'animation-preferences'))
}

// A tab switch must never trigger the network read performed by refresh().
export function refreshAnimationPlayback(view: EditorView) {
  for (const element of view.dom.querySelectorAll('.animation-card'))
    element.dispatchEvent(new Event('animation-playback'))
}

async function firstFrame(blob: Blob) {
  const frame = await createImageBitmap(blob)
  try {
    const scale = Math.min(1, 512 / Math.max(frame.width, frame.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(frame.width * scale))
    canvas.height = Math.max(1, Math.round(frame.height * scale))
    const context = canvas.getContext('2d')
    if (!context) return
    context.drawImage(frame, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve))
  } finally { frame.close() }
}

// Playback is transient. Copy, undo, Markdown and file exports keep the source
// on the ProseMirror image node, independently of its current presentation.
type PageImageView = NodeView & { ready?: Promise<void> }
export function pageImageView(initial: PMNode, options?: AnimationOptions,
  getPos?: () => number | undefined, view?: EditorView): PageImageView {
  const src: string = initial.attrs.src
  const web = webImageURL(src)
  const attached = assetPath.test(src) && !src.endsWith('.svg')
  const simpleImage = /\.(png|jpg)$/.test(src)
  if (!web && (!attached || simpleImage && !isPlaybackMode(initial.attrs.playbackMode))) return sizedImageView(initial)
  if (!options) {
    if (!web) return sizedImageView(initial)
    const dom = document.createElement('span')
    dom.textContent = initial.attrs.alt || src
    return { dom }
  }
  if (view && getPos) return retainedView(view, initial, getPos, pos => animationView(initial, web, options, pos, view))
  return animationView(initial, web, options, getPos, view)
}

function animationView(initial: PMNode, web: URL | undefined, options: AnimationOptions,
  getPos?: () => number | undefined, view?: EditorView): PageImageView {
  const src: string = initial.attrs.src
  const format = imageFormatLabel(web ? webImageFormatHint(web)! : src.slice(src.lastIndexOf('.') + 1))
  const staticImage = web ? isStaticImageURL(web) : /\.(png|jpg)$/.test(src)
  const loadLabel = staticImage ? t('Mostrar imagem') : t('Reproduzir')
  const name = initial.attrs.alt || initial.attrs.title || web?.pathname.split('/').pop() || format
  const label = web ? name + ' · ' + web.hostname : name
  const suffix = '.' + format.toLowerCase()
  const filename = name.toLowerCase().endsWith(suffix) ? name : (initial.attrs.alt || initial.attrs.title || t('Imagem')) + suffix
  const dom = document.createElement('span')
  dom.className = 'animation-card'
  dom.contentEditable = 'false'
  const img = document.createElement('img')
  img.dataset.pageImage = ''
  img.alt = initial.attrs.alt ?? ''
  if (initial.attrs.title) img.title = initial.attrs.title
  img.hidden = true
  const bar = document.createElement('span')
  bar.className = 'animation-toolbar'
  const button = document.createElement('button')
  button.type = 'button'
  const toggle = document.createElement('button')
  toggle.type = 'button'
  const caption = document.createElement('span')
  caption.className = 'animation-name'
  bar.append(button, toggle, caption)
  const status = document.createElement('span')
  status.className = 'animation-status'
  status.setAttribute('role', 'status')
  dom.append(img, bar, status)
  let current = initial
  const copyControl = web ? addKeepCopyControl(bar, dom, name, options, getPos, () => current) : undefined
  const more = mediaBookmarksButton(dom)
  more.title = t('Opções da animação')
  more.setAttribute('aria-label', more.title)
  bar.append(more)

  let mode: AnimationMode
  let opened = false
  let paused = false
  let rate = 1
  let frames: ReturnType<typeof animationFrames> | undefined
  let registration: ReturnType<typeof registerPrecision> | undefined
  const canDecode = typeof ImageDecoder !== 'undefined' && typeof IntersectionObserver !== 'undefined'
  const queued: ({ step: -1 | 1 } | { seek: number } | { frame: number })[] = []
  let loading = false
  let alive = true
  let error = ''
  let media: { url: string; blob: Blob; animated: boolean; frameCount?: number; properties: string; placeholder?: string } | undefined
  let poster: string | undefined
  let posterLoad: Promise<void> | undefined
  let pendingRead: ReturnType<AnimationOptions['read']> | undefined
  function read() {
    return pendingRead ??= options.read(src).finally(() => { pendingRead = undefined })
  }
  if (!web && !staticImage) localTracks.set(dom, async () => media?.animated ?? (await read()).animated)

  function available() {
    return canDecode && (media ? !!media.placeholder : !staticImage)
  }

  function showFrame(command: (typeof queued)[number]) {
    if (!alive || !available()) return
    if (!('step' in command)) queued.length = 0
    queued.push(command)
    opened = paused = true
    if (!media) void load()
    render()
  }

  const controller: PrecisionController = {
    kind: 'animation', src,
    state: () => ({ rate, paused: !opened || paused, unavailable: !available(), seconds: 0, pending: loading,
      requiresRemoteLoad: !!web && !media, frame: poster && !img.hidden ? 1 : undefined,
      total: media?.frameCount, ...frames?.state() }),
    setRate(value) {
      if (!alive || value === rate || !Number.isFinite(value) || value < .1 || value > 4) return
      rate = value
      frames?.setRate(rate)
      precisionChanged(dom)
    },
    toggle() {
      if (!alive || !available()) return
      paused = opened && !paused
      opened = true
      if (!media) void load()
      render()
    },
    step(direction) { showFrame({ step: direction }) },
    seek(seconds) {
      if (Number.isFinite(seconds) && seconds >= 0) showFrame({ seek: seconds })
    },
    seekFrame(frame) {
      if (Number.isSafeInteger(frame) && frame >= 1) showFrame({ frame })
    },
    async frameTrack() {
      // Inspect local files on demand, but never fetch a remote image just
      // because a bookmark dialog was opened.
      if (!alive || !available() || (web && !media)) return
      const data = media ?? await read()
      const total = data.frameCount
      if (!alive || !data.animated || !total || total < 2) return
      return {
        total,
        async timeAt(frame) {
          if (!Number.isSafeInteger(frame) || frame < 1 || frame > total) throw Error(t('Informe um número de quadro entre 1 e {0}.', total))
          try {
            return frames?.secondsAt(frame) ??
              await animationFrameTime('blob' in data ? data.blob : new Blob([data.bytes], { type: data.mime }), frame)
          } catch { throw Error(t('Não foi possível ler os quadros da imagem.')) }
        },
      }
    },
  }

  function dimensions(node: PMNode) {
    updatePageImageSize(img, node)
  }

  async function loadPoster(blob: Blob) {
    try {
      const frame = await firstFrame(blob)
      if (alive && frame && media?.blob === blob) {
        poster = URL.createObjectURL(frame)
        render()
      }
    } catch { /* A decoder without still-frame support keeps the play button. */ }
  }

  function render() {
    // Remember the pause even if the image finishes loading after we return.
    // The explicit play-on-entry option starts afresh on the next visit.
    let resumeInNote = false
    if (opened && media?.animated !== false && options.inBackground?.()) {
      const prefs = options.preferences()
      if (prefs.playAnimationsOnOpen) opened = paused = false
      else if (prefs.keepAnimationPlaying === false) paused = resumeInNote = true
    }
    dom.toggleAttribute('data-animation-live', (mode !== 'file' || opened) && (loading || !!media?.animated))
    // Inherited local animation preferences keep static WebP/GIF visible.
    // An explicit choice also applies when the decoder discovers a still image.
    const explicit = isPlaybackMode(current.attrs.playbackMode)
    const still = media?.animated === false && (mode !== 'file' || !web && !explicit) &&
      (mode !== 'click' || !explicit || opened)
    const file = mode === 'file' && !opened && !still
    const showOriginal = still || (opened && !file)
    const live = showOriginal && media?.animated
    if (live && media?.placeholder) {
      frames ??= animationFrames(img, media.blob, () => {
        if (!media) return
        URL.revokeObjectURL(media.placeholder!)
        media.placeholder = undefined
        render()
      }, pauseAnimation, () => registration?.positionChanged())
      frames.setRate(rate)
      for (const command of queued) {
        if ('seek' in command) frames.seek(command.seek)
        else if ('frame' in command) frames.seekFrame(command.frame)
        else frames.step(command.step)
      }
      queued.length = 0
      frames.setPaused(paused)
    } else {
      frames?.destroy()
      frames = undefined
      if (!opened || !available()) queued.length = 0
    }
    const display = file ? undefined : frames ? media?.placeholder : showOriginal && !paused ? media?.url : poster

    if (display && img.getAttribute('src') !== display) img.src = display
    else if (!display && img.hasAttribute('src')) img.removeAttribute('src')
    img.hidden = !display
    more.hidden = !available()
    if (!more.hidden && display) img.tabIndex = 0
    else img.removeAttribute('tabindex')
    if (!more.hidden) registration ??= registerPrecision(dom, controller, options.precisionApi)
    precisionChanged(dom)
    const properties = display && media ? media.properties : ''
    if (img.dataset.imageProperties !== properties) {
      img.dataset.imageProperties = properties
      img.dispatchEvent(new Event(imagePropertiesChanged, { bubbles: true }))
    }
    dom.classList.toggle('animation-still', still)
    bar.hidden = still && !copyControl
    button.hidden = still
    const captionText = file && !web ? filename : label
    caption.textContent = captionText
    caption.title = web?.href ?? captionText
    button.disabled = loading && !file
    const action = file ? (web ? t('Abrir link') : t('Salvar arquivo')) :
      error ? t('Tentar novamente') : loading ? t('Carregando…') : opened && media ? t('Parar') :
        media ? (media.animated ? t('Reproduzir') : t('Mostrar imagem')) : loadLabel
    button.textContent = action
    button.setAttribute('aria-label', action + ' · ' + captionText)
    button.title = web && !media && !file ? t('Carregar de {0}', web.hostname) : action + ' · ' + name
    toggle.hidden = !live
    toggle.textContent = paused ? t('Retomar') : t('Pausar')
    toggle.setAttribute('aria-label', toggle.textContent + ' · ' + name)
    status.textContent = file ? '' : error
    status.hidden = !status.textContent
    reportLiveMedia(dom, live && getPos ? {
      kind: 'animation', title: name, playing: !paused, paused, status: paused ? t('Pausado') : t('Em reprodução'),
      position: getPos, close: stopAnimation,
      pause: paused ? undefined : pauseAnimation, resume: paused && !resumeInNote ? resumeAnimation : undefined,
      resumeInNote,
    } : undefined)
    if (media?.animated && (!showOriginal || paused && !frames) && !file) posterLoad ??= loadPoster(media.blob)
  }

  async function load() {
    if (media || loading) return
    loading = true
    error = ''
    render()
    try {
      const data = await read()
      if (!alive) return
      const blob = new Blob([data.bytes], { type: data.mime })
      media = { blob, animated: data.animated, frameCount: data.frameCount, url: URL.createObjectURL(blob),
        properties: imagePropertiesText(imageFormatLabel(data.mime.slice('image/'.length)), data.width, data.height) }
      if (!data.animated) paused = false
      if (data.animated && canDecode) {
        // Preserve intrinsic dimensions for handles and percentage widths
        // without running a second, uncontrolled animation underneath.
        const shape = '<svg xmlns="http://www.w3.org/2000/svg" width="' + data.width + '" height="' + data.height + '"/>'
        media.placeholder = URL.createObjectURL(new Blob([shape], { type: 'image/svg+xml' }))
      }
    } catch (cause) {
      error = cause instanceof Error ? cause.message : t('Não foi possível carregar a imagem.')
      opened = paused = false
    } finally {
      loading = false
      if (alive) render()
    }
  }

  async function refresh(event?: Event) {
    const prefs = options.preferences()
    const next = isPlaybackMode(current.attrs.playbackMode) ? current.attrs.playbackMode :
      web ? prefs.webAnimationMode ?? 'click' : prefs.localAnimationMode ?? 'auto'
    if (mode !== next) {
      mode = next
      opened = mode === 'auto'
      paused = false
      error = ''
    }
    if (event?.type === 'animation-open' && prefs.playAnimationsOnOpen && mode !== 'file' &&
        (web ? !isStaticImageURL(web) : /\.(gif|webp)$/.test(src)) && media?.animated !== false) {
      opened = true
      paused = false
      error = ''
    }
    render()
    // Tiptap builds the first view in a detached element. React may replace
    // its NodeViews when mounting the editor. Only the attached card reads.
    const shouldLoad = () => opened || !web && current.attrs.playbackMode !== 'file'
    if (!media && !loading && !error && shouldLoad()) {
      await Promise.resolve()
      if (alive && dom.isConnected && shouldLoad()) {
        await load()
        await posterLoad
      }
    }
  }
  button.onclick = event => {
    event.preventDefault()
    if (mode === 'file' && !opened) {
      if (web) options.openLink(web.href)
      else options.openFile(src, filename)
      return
    }
    const pos = getPos?.()
    if (view && pos !== undefined && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      const selection = NodeSelection.create(view.state.doc, pos)
      if (!selection.eq(view.state.selection)) view.dispatch(view.state.tr.setSelection(selection))
    }
    opened = media ? !opened : true
    paused = false
    if (!media) void load()
    render()
  }
  // A click selects this object for editing. The same image is also a
  // keyboard stop between the playback controls of adjacent animations.
  let pickedImage = false
  img.onblur = () => { pickedImage = false }
  img.onclick = event => {
    if (img.tabIndex !== 0 || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
        event.shiftKey || img.closest('a[href]')) return
    img.focus({ preventScroll: true })
    pickedImage = true
  }
  img.onload = () => layoutPageImage(img)
  img.onerror = () => {
    if (!img.getAttribute('src') || !media) return
    // Keep the note and its source intact if Chromium cannot decode the bytes.
    URL.revokeObjectURL(media.url)
    if (media.placeholder) URL.revokeObjectURL(media.placeholder)
    media = undefined
    if (poster) URL.revokeObjectURL(poster)
    poster = undefined
    posterLoad = undefined
    opened = paused = false
    error = t('Não foi possível exibir a imagem.')
    render()
  }
  dimensions(initial)
  function pauseAnimation() {
    if (!alive || !opened || !media?.animated || paused) return
    paused = true
    render()
  }
  function resumeAnimation() {
    if (!alive || !opened || !paused) return
    paused = false
    render()
  }
  function stopAnimation() {
    if (!alive || !opened || media?.animated === false) return
    opened = paused = false
    render()
  }
  toggle.onclick = event => {
    event.preventDefault()
    if (paused) resumeAnimation()
    else pauseAnimation()
  }
  function playbackChanged() {
    if (opened && media?.animated !== false) render()
  }
  dom.addEventListener('animation-playback', playbackChanged)
  dom.addEventListener('animation-open', refresh)
  dom.addEventListener('animation-preferences', refresh)

  return {
    ready: refresh(),
    dom,
    update(next) {
      if (next.type !== initial.type || src !== next.attrs.src || initial.attrs.documentId !== next.attrs.documentId ||
        next.attrs.alt !== initial.attrs.alt || next.attrs.title !== initial.attrs.title) return false
      if (!web && /\.(png|jpg)$/.test(src) && !isPlaybackMode(next.attrs.playbackMode)) return false
      const modeChanged = current.attrs.playbackMode !== next.attrs.playbackMode
      current = next
      dimensions(next)
      if (modeChanged) void refresh()
      return true
    },
    stopEvent(event) {
      if (event.target === img && event instanceof KeyboardEvent && event.key === 'Tab') {
        const selection = view?.state.selection
        return !pickedImage || !(selection instanceof NodeSelection) || view?.nodeDOM(selection.from) !== dom
      }
      return event.target instanceof Element && !!event.target.closest('button')
    },
    ignoreMutation: mutation => mutation.type !== 'selection',
    destroy() {
      alive = false
      localTracks.delete(dom)
      reportLiveMedia(dom)
      registration?.destroy()
      copyControl?.destroy()
      dom.removeEventListener('animation-preferences', refresh)
      dom.removeEventListener('animation-playback', playbackChanged)
      dom.removeEventListener('animation-open', refresh)
      frames?.destroy()
      button.onclick = toggle.onclick = img.onclick = img.onblur = img.onload = img.onerror = null
      if (media?.placeholder) URL.revokeObjectURL(media.placeholder)
      if (media) URL.revokeObjectURL(media.url)
      if (poster) URL.revokeObjectURL(poster)
    },
  }
}
