import { t } from '../i18n'
// A note can contain a folder's worth of videos. Limit the simultaneous
// decoders (including an FFmpeg fallback) to the visible cards.
const waiting = new Set<() => void>()
let decoders = 0
function startQueued() {
  for (const read of waiting) {
    if (decoders >= 3) break
    waiting.delete(read)
    decoders++
    read()
  }
}
function finished() {
  decoders--
  queueMicrotask(startQueued)
}

/** A paused decoder provides one small frame. The card retains only its
 * canvas, releasing the media stream before the user starts playback. */
export function videoThumbnail(card: HTMLElement, url: string, fallback: string | undefined, name: string, play: () => void,
  preview?: { position?: number; ready(frame: HTMLCanvasElement | HTMLImageElement): void }) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'media-video-thumbnail'
  button.setAttribute('aria-label', t('Miniatura de {0} · reproduzir vídeo', name))
  button.title = t('Reproduzir {0}', name)
  button.onclick = event => { event.preventDefault(); play() }
  button.hidden = true

  let visible = false
  let frame: HTMLCanvasElement | HTMLImageElement | undefined
  let observer: IntersectionObserver | undefined
  let cancel: (() => void) | undefined

  function showFrame(image: HTMLCanvasElement | HTMLImageElement) {
    frame = image
    if (preview) { preview.ready(image); return }
    button.replaceChildren(image)
    card.prepend(button)
    button.hidden = false
    card.dispatchEvent(new Event('thumbnail-ready'))
  }

  function read() {
    if (!visible || frame || cancel || !card.isConnected) { finished(); return }
    observer?.disconnect()
    const probe = document.createElement('video')
    probe.muted = probe.playsInline = true
    probe.preload = 'metadata'
    const timer = window.setTimeout(() => fail(false), 15_000)
    function stop() {
      window.clearTimeout(timer)
      probe.onloadedmetadata = probe.onloadeddata = probe.onseeked = probe.onerror = null
      probe.removeAttribute('src')
      probe.load()
      cancel = undefined
    }
    function fail(tryFallback: boolean) {
      stop()
      if (!tryFallback || !fallback || !visible) { finished(); return }
      const img = document.createElement('img')
      img.alt = ''
      cancel = () => { img.onload = img.onerror = null; img.removeAttribute('src'); cancel = undefined; finished() }
      img.onload = () => { cancel = undefined; showFrame(img); finished() }
      img.onerror = () => { cancel = undefined; finished() }
      img.src = fallback
    }
    function capture() {
      if (probe.seeking || probe.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return
      if (!probe.videoWidth || !probe.videoHeight) { fail(true); return }
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 320 / probe.videoWidth, 240 / probe.videoHeight)
      canvas.width = Math.max(1, Math.round(probe.videoWidth * scale))
      canvas.height = Math.max(1, Math.round(probe.videoHeight * scale))
      const context = canvas.getContext('2d')
      try {
        if (context) {
          context.drawImage(probe, 0, 0, canvas.width, canvas.height)
          showFrame(canvas)
        }
      } catch { fail(true); return }
      stop()
      finished()
    }
    probe.onloadedmetadata = () => {
      if (!probe.videoWidth || !probe.videoHeight) { fail(true); return }
      // Skip the very first frame, often black, while keeping range reads small.
      if (Number.isFinite(probe.duration) && probe.duration > 0)
        probe.currentTime = preview?.position != null && preview.position < probe.duration
          ? preview.position : Math.min(1, probe.duration / 10)
      else probe.preload = 'auto'
    }
    probe.onloadeddata = probe.onseeked = capture
    probe.onerror = () => fail(probe.error?.code === 3 || probe.error?.code === 4)
    cancel = () => { stop(); finished() }
    probe.src = url
  }
  function enqueue() {
    if (!visible || frame || cancel) return
    waiting.add(read)
    startQueued()
  }

  function setVisible(next: boolean) {
    if (visible === next) return
    visible = next
    observer?.disconnect()
    waiting.delete(read)
    cancel?.()
    button.hidden = !next || !frame
    if (!next) { button.remove(); return }
    if (frame) { card.prepend(button); return }
    if (typeof IntersectionObserver === 'undefined') { queueMicrotask(enqueue); return }
    observer ??= new IntersectionObserver(entries => {
      if (entries.at(-1)?.isIntersecting) enqueue()
      else waiting.delete(read)
    })
    observer.observe(card)
  }
  return { setVisible,
    hasState: () => !!frame || !!cancel,
    moveTo(next: HTMLElement) {
      card = next
      observer?.disconnect()
      if (visible && !frame && !cancel) observer?.observe(card)
    },
    destroy() { setVisible(false); button.onclick = null; button.remove() },
  }
}
