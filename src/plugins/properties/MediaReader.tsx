import { t } from '../../i18n'
import { useEffect, useRef, useState } from 'react'
import type { Reading } from '../../editor/attachment-reading'
import { NativePrecision } from '../../editor/native-precision'
import { precisionChanged, registerPrecision } from '../../editor/precision'
import { avFormat, avKind, avPlaybackURL } from '../../shared/av-media'
import type { DocumentReaderProps } from './DocumentReader'
import { PositionControls } from './PositionControls'

const checkpoints = new Set<() => Promise<boolean>>()
export async function flushPropertyPlayback() {
  const saved = await Promise.all(Array.from(checkpoints, save => save()))
  return !saved.includes(false)
}

export function MediaReader({ api, field, mark, reading }: DocumentReaderProps & { reading?: Reading }) {
  const src = field.value
  const initialMark = useRef(field.mark)
  const player = useRef<HTMLMediaElement>(null)
  const seek = useRef<(value: number, remember?: boolean) => void>(undefined)
  const [current, setCurrent] = useState<number>()
  const [duration, setDuration] = useState<number>()
  const [resume, setResume] = useState<number>()
  const [status, setStatus] = useState(t('Carregando mídia…'))
  const [error, setError] = useState('')
  useEffect(() => {
    const media = player.current!
    const url = avPlaybackURL(src)
    if (!url) {
      setError(t('Endereço de mídia inválido.'))
      return
    }
    let active = true
    let ready = false
    let preparing = false
    let pendingJump: number | undefined
    let conversion: string | undefined
    let last = 0
    let pending = Promise.resolve(true)
    const position = () => media.currentTime
    const precision = new NativePrecision(media instanceof HTMLVideoElement ? 'video' : 'audio', src, {
      videoFrameTimes: api.videoFrameTimes,
      time: position,
      changed: () => precisionChanged(media),
      open: paused => {
        if (!paused && !preparing) void media.play().catch(cause => {
          if (active && cause.name !== 'AbortError') setError(t('Não foi possível reproduzir o arquivo. Confira o endereço e o formato da mídia.'))
        })
      },
    })
    function checkpoint(force = true) {
      if (!ready || preparing || media.error || (media.seeking && !force)) return pending
      const value = media.ended ? 0 : position()
      if (value === last || (!force && Math.abs(last - value) < 10)) return pending
      last = value
      if (reading) {
        const message = t('Não foi possível guardar a posição de reprodução.')
        pending = reading.change({ type: 'position', position: value }).then(() => {
          if (active) setError(current => current === message ? '' : current)
          return true
        }, () => {
          if (last === value) last = -1
          if (active) setError(message)
          return false
        })
      }
      return pending
    }
    function update(force: boolean) {
      if (!ready || preparing || media.seeking) return
      setCurrent(position())
      if (position() !== last || media.ended) setResume(media.ended ? 0 : position())
      void checkpoint(force)
    }
    // A programmatic jump to the opening mark must not replace the last
    // reading position, even if it fires timeupdate/seeked before playback.
    function jump(value: number, remember = true) {
      if (!active) return
      if (remember) precision.cancelSteps()
      if (!ready || preparing) {
        pendingJump = value
        return
      }
      try {
        media.currentTime = value
        if (!remember) last = position()
        setCurrent(position())
        if (Math.abs(media.currentTime - value) > 1) throw Error()
        if (remember) update(true)
      } catch {
        setError(t('Não foi possível ir ao instante indicado. Use os controles da mídia para localizar o trecho.'))
      }
    }
    seek.current = jump
    const loading = reading?.read().catch(() => {
      if (active) setError(t('Não foi possível recuperar a última posição de reprodução.'))
    })
    function durationChanged() {
      const max = Number.isFinite(media.duration) ? media.duration : undefined
      setDuration(max)
      return max
    }
    media.onloadedmetadata = async () => {
      const state = await loading
      if (!active || ready || preparing) return
      ready = true
      const max = durationChanged()
      const previous = state && state.position > 0 && (max == null || state.position < max) ? state.position : undefined
      const pin = initialMark.current
      setResume(previous)
      setStatus('')
      setCurrent(position())
      if (pendingJump != null) {
        const next = pendingJump
        pendingJump = undefined
        if (max != null && next > max) setError(t('A marca está fora dos limites deste arquivo.'))
        else jump(next)
      } else if (media.paused && media.currentTime === 0) {
        const target = pin != null && (max == null || pin <= max) ? pin : previous
        if (target) jump(target, false)
      }
      precision.loaded()
    }
    media.ondurationchange = durationChanged
    media.ontimeupdate = () => update(false)
    media.onseeked = media.onpause = media.onended = () => update(true)

    // Chromium may decode an MKV's audio while silently dropping its video.
    async function recoverVideo() {
      if (preparing) return
      if (conversion || avFormat(src) !== 'mkv' || media.error?.code === 2) {
        setError(t('Não foi possível reproduzir o arquivo. Confira o endereço e o formato da mídia.'))
        return
      }
      preparing = true
      conversion = crypto.randomUUID()
      precision.changingSource()
      media.pause()
      setStatus(t('Preparando imagem e som do MKV…'))
      try {
        const compatible = await api.prepareCompatibleVideo(src, conversion)
        if (!active) return
        if (compatible) {
          ready = false
          media.src = compatible
        } else setStatus(t('Este MKV contém apenas áudio.'))
      } catch {
        if (active) setError(t('Não foi possível preparar a faixa de vídeo deste MKV.'))
      } finally {
        preparing = false
        if (active && ready) precision.loaded()
      }
    }
    media.onerror = () => void recoverVideo()
    if (media instanceof HTMLVideoElement && avFormat(src) === 'mkv') {
      media.onloadeddata = () => { if (!media.videoWidth && !conversion) void recoverVideo() }
    }
    function pausePeer(event: Event) {
      const target = event.target
      const peers = 'article:not([hidden]) .ProseMirror .media-file :is(audio, video)'
      if (target === media) {
        for (const peer of document.querySelectorAll<HTMLMediaElement>(peers)) if (!peer.paused) peer.pause()
      } else if (!media.paused && target instanceof HTMLMediaElement && target.matches(peers)) media.pause()
    }
    document.addEventListener('play', pausePeer, true)
    const save = () => checkpoint()
    checkpoints.add(save)
    const offSuspend = api.onSuspend(save)
    precision.attach(media)
    const registration = registerPrecision(media, precision, api)
    media.src = url
    return () => {
      active = false
      offSuspend()
      checkpoints.delete(save)
      void save()
      registration.destroy()
      precision.detach()
      document.removeEventListener('play', pausePeer, true)
      media.onloadedmetadata = media.ondurationchange = media.onloadeddata = null
      media.ontimeupdate = media.onseeked = media.onpause = media.onended = media.onerror = null
      media.pause()
      media.removeAttribute('src')
      media.load()
      if (conversion) void api.releaseCompatibleVideo(conversion).catch(() => {})
    }
  }, [api, reading, src])

  const Player = avKind(src) === 'audio' ? 'audio' : 'video'
  return <>
    <Player controls preload="metadata" playsInline controlsList="nodownload" aria-label={field.title || field.name}
      ref={element => { player.current = element }} />
    {!error && status && <span role="status">{status}</span>}
    {error && <span role="alert">{error}</span>}
    <PositionControls kind="time" current={current} max={duration} pinned={field.mark}
      bookmarks={{ api, src, documentId: field.documentId, precisionTarget: () => player.current }}
      mark={mark} resume={resume} seek={(value, remember) => seek.current?.(value, remember)} />
  </>
}
