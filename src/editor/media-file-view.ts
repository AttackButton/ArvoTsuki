import { t } from '../i18n'
import { reportLiveMedia } from './live-media'
import { readingFor } from './attachment-reading'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import type { DesktopAPI, PlaybackMode, Preferences } from '../shared/api'
import { avFormat, avKind, avPlaybackURL } from '../shared/av-media'
import { webAddress } from '../shared/web-links'
import { addKeepCopyControl, type CopyControls } from './keep-copy-control'
import { mediaBookmarksButton } from './media-bookmark-menu'
import { videoThumbnail } from './video-thumbnail'
import { NativePrecision } from './native-precision'
import { precisionChanged, registerPrecision } from './precision'

export interface MediaPlaybackOptions extends CopyControls {
  precisionApi?: Pick<DesktopAPI, 'mediaSpeed' | 'videoFrameTimes'>
  attachmentDocument?: DesktopAPI['attachmentDocument']
  notify?: (error: unknown) => void
  preferences(): Partial<Pick<Preferences, 'localMediaMode' | 'webMediaMode' | 'showLocalVideoThumbnails' | 'showWebVideoThumbnails' | 'keepVideoPlaying'>>
  isActive(): boolean
  isTabOpen?(): boolean
  openLink(url: string): void
  saveFile(src: string, name: string): void
  prepareCompatibleVideo?: DesktopAPI['prepareCompatibleVideo']
  releaseCompatibleVideo?: DesktopAPI['releaseCompatibleVideo']
}

export function refreshMediaFileViews(view: EditorView) {
  for (const card of view.dom.querySelectorAll('.media-file')) card.dispatchEvent(new Event('media-preferences'))
}

const mediaCards = new WeakMap<HTMLElement, { seek(seconds: number): boolean; time(): number }>()

export function seekMediaCard(dom: HTMLElement, seconds: number): boolean {
  if (!Number.isFinite(seconds) || seconds < 0) return false
  return mediaCards.get(dom)?.seek(seconds) ?? false
}

export function mediaCardTime(dom: HTMLElement): number {
  return mediaCards.get(dom)?.time() ?? 0
}

type Checkpoint = (force?: boolean) => Promise<void> | undefined
const checkpoints = new WeakMap<HTMLMediaElement, Checkpoint>()
const waitingToPlay = new WeakSet<HTMLMediaElement>()
export async function savePlaybackPositions(view: EditorView) {
  const players = view.dom.querySelectorAll<HTMLMediaElement>('.media-file video, .media-file audio')
  await Promise.all([...players].map(player => checkpoints.get(player)?.(true)))
}

/** The original attachment reference stays on the document node. The session
 * can move these live controls into a replacement NodeView for the same occurrence. */
export function mountMediaCard(dom: HTMLElement, node: PMNode, options: MediaPlaybackOptions | undefined,
  getPos: () => number | undefined) {
  const src: string = node.attrs.src
  const url = avPlaybackURL(src)
  const kind = avKind(src)
  const web = webAddress(src)
  const label = kind === 'audio' ? t('áudio') : t('vídeo')
  const name: string = node.attrs.name || web?.pathname.split('/').pop() || label
  const caption = document.createElement('figcaption')
  const title = document.createElement('strong')
  title.textContent = name
  caption.append(title)
  if (node.attrs.documentId) {
    const badge = caption.appendChild(document.createElement('span'))
    badge.className = 'media-file-site'
    badge.textContent = t('Cópia independente')
  }
  if (web) {
    const site = document.createElement('span')
    site.className = 'media-file-site'
    site.textContent = web.host
    site.title = src
    caption.append(site)
  }
  dom.append(caption)
  if (!options || !url || !kind) return
  const playback = options
  const reading = readingFor(node, options.attachmentDocument)
  const sourceURL = url

  const action = document.createElement('button')
  action.type = 'button'
  const original = document.createElement('button')
  original.type = 'button'
  original.textContent = web ? t('Abrir link') : t('Salvar arquivo')
  original.setAttribute('aria-label', original.textContent + ' · ' + name)
  const controls = document.createElement('span')
  controls.className = 'media-file-actions'
  controls.append(action, original)
  caption.append(controls)
  const status = document.createElement('span')
  status.className = 'media-file-status'
  status.setAttribute('role', 'status')
  dom.append(status)
  let currentNode = node
  const copyControl = web ? addKeepCopyControl(controls, dom, name, options, () => getPos(), () => currentNode) : undefined
  controls.append(mediaBookmarksButton(dom))

  let player: HTMLMediaElement | undefined
  let positionReady = false
  let lastTime = 0
  let pendingSeek: number | undefined
  let explicitSeek = false
  let pausedAt: number | undefined
  let mode: PlaybackMode | undefined
  let alive = true
  let attemptedAuto = false
  let blocked = false
  let conversion: string | undefined
  let preparing = false
  let playbackMessage = ''
  let checkpoint: Checkpoint | undefined
  const fallback = avFormat(src) === 'mkv' ? 'folio-asset://video-thumbnail/frame?' + new URLSearchParams({ src }) : undefined
  const thumbnail = kind === 'video' ? videoThumbnail(dom, sourceURL, fallback, name, playFromCard) : undefined
  const precision = new NativePrecision(kind, src, {
    videoFrameTimes: playback.precisionApi?.videoFrameTimes, time,
    open: paused => start(undefined, paused), changed: () => precisionChanged(dom),
  })
  const registration = registerPrecision(dom, precision, playback.precisionApi)

  function time() {
    if (preparing && pendingSeek !== undefined) return pendingSeek
    const seconds = player?.currentTime
    return seconds !== undefined && Number.isFinite(seconds) && seconds >= 0 ? seconds : lastTime
  }

  function seekTo(current: HTMLMediaElement, seconds: number) {
    // Set the start time before play(), then check it once the decoder is ready.
    pendingSeek = current.readyState < current.HAVE_METADATA ? seconds : undefined
    current.currentTime = seconds
  }

  function refreshThumbnail() {
    const prefs = playback.preferences()
    const show = web ? prefs.showWebVideoThumbnails === true : prefs.showLocalVideoThumbnails !== false
    thumbnail?.setVisible(!!mode && mode !== 'file' && !player && show)
  }

  function canPlay() {
    return playback.isActive() ||
      (kind === 'video' && playback.isTabOpen?.() !== false && playback.preferences().keepVideoPlaying !== false)
  }

  function canResume(current: HTMLMediaElement) {
    return current.paused && !current.ended && !preparing && !waitingToPlay.has(current) && canPlay()
  }

  function report() {
    const current = player
    if (!current) return
    const loading = preparing || waitingToPlay.has(current)
    const playing = !current.paused && !current.ended && !loading
    const paused = current.paused && !current.ended && !loading
    reportLiveMedia(dom, {
      kind: current instanceof HTMLVideoElement ? 'video' : 'audio', title: name, playing, position: getPos,
      paused, pausedAt: paused ? pausedAt : undefined,
      status: loading ? t('Carregando…') : current.ended ? t('Encerrado') : playing ? t('Em reprodução') : t('Pausado'),
      pause: playing ? () => {
        if (player !== current || current.paused) return
        current.pause()
        report()
      } : undefined,
      resume: canResume(current) ? () => {
        if (player === current && canResume(current) && !document.hidden) start()
      } : undefined,
      resumeInNote: paused && kind === 'video' && !canPlay() && playback.isTabOpen?.() !== false,
      close() {
        if (player !== current) return
        release()
        render()
      },
    })
  }

  function render(message = playbackMessage) {
    refreshThumbnail()
    action.hidden = mode === 'file' && !player
    action.textContent = blocked ? t('Reproduzir {0}', label) : player ? t('Recolher {0}', label) :
      message ? t('Tentar novamente') : t('Reproduzir {0}', label)
    action.setAttribute('aria-label', action.textContent + ' · ' + name)
    status.textContent = message
    status.hidden = !message
    report()
  }

  function release() {
    void checkpoint?.(true)
    checkpoint = undefined
    const previous = player
    lastTime = time()
    pendingSeek = undefined
    explicitSeek = false
    player = undefined
    pausedAt = undefined
    blocked = false
    preparing = false
    playbackMessage = ''
    if (!previous) return
    precision.detach()
    precisionChanged(dom)
    checkpoints.delete(previous)
    waitingToPlay.delete(previous)
    previous.onloadedmetadata = null
    reportLiveMedia(dom)
    previous.onpause = previous.onended = previous.onplay = previous.onplaying = null
    previous.onerror = previous.onloadeddata = previous.ontimeupdate = previous.onseeked = null
    previous.pause()
    previous.removeAttribute('src')
    previous.load() // Abort an in-flight stream, including pending range requests.
    previous.remove()
    if (conversion) void playback.releaseCompatibleVideo?.(conversion).catch(() => {})
    conversion = undefined
  }

  // Chromium may accept a Matroska file, decode its audio and report success
  // while silently discarding the video track (e.g. MPEG-4 Part 2 or HEVC).
  async function recoverVideo(current: HTMLVideoElement) {
    if (conversion || player !== current || !playback.prepareCompatibleVideo) return
    conversion = crypto.randomUUID()
    const canPlayAudio = !current.error && current.readyState >= current.HAVE_METADATA
    const position = pendingSeek ?? current.currentTime
    let replaced = false
    preparing = true
    if (!precision.stepping && canPlay()) waitingToPlay.add(current)
    precision.changingSource()
    current.pause()
    playbackMessage = t('Preparando imagem e som do MKV…')
    render()
    try {
      const compatible = await playback.prepareCompatibleVideo(src, conversion)
      if (player !== current) return
      if (compatible) {
        replaced = true
        current.src = compatible
        pendingSeek ??= position
        playbackMessage = ''
      } else playbackMessage = t('Este MKV contém apenas áudio.')
    } catch (error) {
      if (player !== current) return
      const detail = String(error)
      const missing = t('Instale o FFmpeg e reabra o {app} para reproduzir a faixa de vídeo deste MKV.')
      const message = detail.includes(missing) ? t('Instale o FFmpeg e reabra o {app} para exibir a faixa de vídeo.')
        : t('Não foi possível preparar a faixa de vídeo deste MKV.')
      if (!canPlayAudio) { release(); render(message); return }
      playbackMessage = t('Reproduzindo apenas o áudio.') + ' ' + message
    }
    preparing = false
    // A new bookmark may have been selected during the conversion.
    if (pendingSeek !== undefined) seekTo(current, pendingSeek)
    if (!replaced) precision.loaded()
    if (!waitingToPlay.delete(current) || precision.stepping) { current.preload = 'auto'; render(); return }
    // A different card may have started while this conversion was pending.
    const peers = dom.closest('.ProseMirror')?.querySelectorAll<HTMLMediaElement>('.media-file audio, .media-file video')
    if ([...(peers ?? [])].some(other => other !== current && !other.paused)) { blocked = true; render(); return }
    start()
  }

  function failed(current: HTMLMediaElement) {
    if (current !== player || preparing) return
    const networkError = current.error?.code === 2
    if (!networkError && current instanceof HTMLVideoElement && avFormat(src) === 'mkv' && playback.prepareCompatibleVideo && !conversion) {
      void recoverVideo(current)
      return
    }
    release()
    render(networkError ? t('A conexão foi interrompida. Tente carregar o arquivo novamente.') :
      t('Não foi possível reproduzir este arquivo. Ele pode estar indisponível ou usar um codec incompatível.'))
  }

  function pauseOtherFiles(current: HTMLMediaElement) {
    const peers = dom.closest('.ProseMirror')?.querySelectorAll<HTMLMediaElement>('.media-file audio, .media-file video')
    for (const other of peers ?? []) {
      if (other === current) continue
      waitingToPlay.delete(other)
      if (!other.paused) other.pause()
    }
  }

  function start(seconds?: number, paused?: boolean) {
    if (!alive || !dom.isConnected || (mode === 'file' && !player && seconds === undefined && paused === undefined)) return false
    // An MKV already started by the user may finish preparing after switching
    // notes. A hidden editor must never initiate playback on its own.
    if (!playback.isActive() && (seconds !== undefined || !player || !canPlay())) return false
    if (!paused) precision.cancelSteps()
    if (seconds !== undefined) explicitSeek = true
    if (!player) {
      const current = document.createElement(kind === 'audio' ? 'audio' : 'video')
      player = current
      current.controls = true
      current.loop = currentNode.attrs.loop !== false
      current.preload = paused ? 'auto' : reading ? 'metadata' : 'none'
      current.setAttribute('aria-label', name)
      current.setAttribute('controlslist', 'nodownload')
      if (current instanceof HTMLVideoElement) {
        current.playsInline = true
        if (avFormat(src) === 'mkv' && playback.prepareCompatibleVideo) {
          current.onloadeddata = () => { if (!current.videoWidth) void recoverVideo(current) }
        }
      }
      current.onerror = () => failed(current)
      positionReady = !reading
      let last = 0
      const loading = reading?.read().catch(error => { playback.notify?.(error) })
      current.onloadedmetadata = () => {
        if (current !== player || preparing) return
        if (pendingSeek !== undefined) {
          if (current.currentTime !== pendingSeek) current.currentTime = pendingSeek
          pendingSeek = undefined
        }
        if (!loading || positionReady) { precision.loaded(); return }
        void loading.then(state => {
          if (current !== player || positionReady) return
          positionReady = true
          // A bookmark, including zero, takes priority over delayed resume data.
          if (explicitSeek) {
            last = state ? state.position : 0
            void checkpoint?.(true)
          } else if (state && current.currentTime < 1 && state.position > 0 && state.position < current.duration) {
            last = state.position
            if (preparing) pendingSeek = last
            else current.currentTime = last
          }
          if (preparing) return
          const play = waitingToPlay.delete(current) && !precision.stepping && current.paused && canPlay()
          precision.loaded()
          if (play) start()
          else report()
        })
      }
      if (reading) {
        let saving: Promise<void> | undefined
        checkpoint = force => {
          if (!positionReady || current !== player || preparing || current.error || current.seeking && !force) return saving
          const seconds = current.ended ? 0 : current.currentTime
          if (seconds === last || !force && Math.abs(seconds - last) < 10) return saving
          last = seconds
          saving = reading.change({ type: 'position', position: seconds }).then(() => {}, error => {
            if (last === seconds) last = -1
            playback.notify?.(error)
          })
          return saving
        }
        checkpoints.set(current, checkpoint)
        current.ontimeupdate = () => checkpoint?.()
        current.onseeked = () => checkpoint?.(true)
      }
      // A user can also resume an existing player through its native controls.
      current.onpause = () => {
        checkpoint?.(true)
        if (current.paused && !current.ended && !preparing) pausedAt ??= performance.now()
        report()
      }
      current.onended = () => {
        checkpoint?.(true)
        pausedAt = undefined
        report()
      }
      current.onplay = () => {
        if (!current.paused) {
          waitingToPlay.delete(current)
          if (!canPlay()) { current.pause(); report(); return }
          pausedAt = undefined
          pauseOtherFiles(current)
        }
        report()
      }
      current.onplaying = () => {
        if (player !== current) return
        blocked = false
        render()
      }
      dom.prepend(current)
      precision.attach(current)
      current.src = sourceURL
    }
    const current = player
    attemptedAuto = true
    blocked = false
    if (paused) { render(); return true }
    pauseOtherFiles(current)
    if (preparing) {
      waitingToPlay.add(current)
      if (seconds !== undefined) pendingSeek = seconds
      return true
    }
    if (seconds !== undefined) seekTo(current, seconds)
    // Load metadata and the saved position in parallel. Starting the decoder
    // first can play the beginning of a local clip before jumping to the mark.
    if (!positionReady && !explicitSeek) {
      waitingToPlay.add(current)
      render()
      return true
    }
    waitingToPlay.delete(current)
    render()
    void current.play().catch((error: unknown) => {
      if (current !== player) return
      const reason = error instanceof Error || error instanceof DOMException ? error.name : ''
      if (reason === 'AbortError') return
      if (reason === 'NotAllowedError') {
        blocked = true
        render(t('Clique em reproduzir para iniciar.'))
      } else failed(current)
    })
    return true
  }

  function refresh() {
    const prefs = playback.preferences()
    if (!playback.isActive() && player && kind === 'video') {
      if (!canPlay()) {
        waitingToPlay.delete(player)
        player.pause()
      }
      report()
      return
    }
    const next = playback.isActive() ? currentNode.attrs.playbackMode ?? (web ? prefs.webMediaMode : prefs.localMediaMode) ?? 'click' : undefined
    if (next !== mode) {
      release()
      attemptedAuto = false
      mode = next
      dom.toggleAttribute('data-autoplay', mode === 'auto')
      render()
    } else if (player) report()
    refreshThumbnail()
    if (mode === 'auto' && !attemptedAuto) queueMicrotask(() => {
      // Tiptap constructs detached views before EditorContent mounts. They
      // must not contact the origin or start sound in another note.
      if (!alive || !dom.isConnected || mode !== 'auto' || attemptedAuto || !playback.isActive()) return
      // Let every card read its local/web preference before deciding which
      // one gets the note's automatic start. Other streams wait for a click.
      if (dom.closest('.ProseMirror')?.querySelector('.media-file[data-autoplay]') !== dom) return
      start()
    })
  }

  function playFromCard() {
    if (start() && player instanceof HTMLVideoElement) player.focus({ preventScroll: true })
  }

  action.onclick = event => {
    event.preventDefault()
    if (player && !blocked) { release(); render() }
    else playFromCard()
  }
  original.onclick = event => {
    event.preventDefault()
    player?.pause()
    if (web) options.openLink(web.href)
    else options.saveFile(src, name)
  }
  const card = { seek: start, time }
  mediaCards.set(dom, card)
  dom.addEventListener('media-preferences', refresh)
  render()
  refresh()
  return {
    hasState: () => !!player || attemptedAuto || !!thumbnail?.hasState(),
    moveTo(next: HTMLElement, pos: () => number | undefined) {
      mediaCards.delete(dom)
      dom.removeEventListener('media-preferences', refresh)
      dom.removeAttribute('data-autoplay')
      reportLiveMedia(dom)
      // moveBefore keeps the media decoder, playback and buffering intact in
      // Chromium. Both figures are connected during this synchronous transfer.
      for (const child of [...dom.childNodes]) {
        if (child instanceof Element && child.classList.contains('object-handles')) continue
        if (next.moveBefore && child.isConnected && next.isConnected) next.moveBefore(child, null)
        else next.appendChild(child)
      }
      dom = next
      mediaCards.set(dom, card)
      registration.moveTo(dom)
      getPos = pos
      dom.toggleAttribute('data-autoplay', mode === 'auto')
      dom.addEventListener('media-preferences', refresh)
      thumbnail?.moveTo(dom)
      report()
    },
    update(next: PMNode) {
      const previous = currentNode
      currentNode = next
      if (player) player.loop = next.attrs.loop !== false
      if (previous.attrs.playbackMode !== next.attrs.playbackMode) refresh()
    },
    destroy() {
      alive = false
      registration.destroy()
      mediaCards.delete(dom)
      thumbnail?.destroy()
      copyControl?.destroy()
      dom.removeEventListener('media-preferences', refresh)
      release()
    },
  }
}
