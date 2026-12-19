import { YoutubePrecision } from '../../editor/youtube-precision'
import { t } from '../../i18n'
import { PropertyMessage } from './PropertyMessage'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { ArrowLeft, ArrowRight, ExternalLink, Globe, House, Link2, Play, RotateCw } from 'lucide-react'
import type { WebviewTag } from 'electron'
import type { DesktopAPI } from '../../shared/api'
import type { PropertyField } from '../../shared/header-index'
import { webAddress } from '../../shared/web-links'
import { mediaStartTime, webMedia, youtubeSegment, type WebMedia } from '../../shared/web-media'
import { websitePartition } from '../../shared/website'
import { Dialog, Tool } from '../../ui/Controls'
import { PositionControls } from './PositionControls'
import './web-reader.css'

interface Props {
  api: DesktopAPI
  field: PropertyField
  mark?(value: number | null): Promise<void>
  replaceURL?(url: string): Promise<void>
}

function ChangeURL({ field, proposed, replaceURL, close }: Required<Pick<Props, 'field' | 'replaceURL'>> & {
  proposed: string
  close(): void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    setSaving(true)
    try {
      await replaceURL(proposed)
      close()
    } catch {
      setError(t('Não foi possível atualizar o link. Confira a propriedade e tente novamente.'))
      setSaving(false)
    }
  }
  return <Dialog title={t('Atualizar link original?')} close={() => { if (!saving) close() }}>
    <p><PropertyMessage name={field.name} message={t('O novo endereço substituirá o link salvo em {0}.')} />
      {field.mark != null && ' ' + t('A marca de tempo do link atual será removida.')}</p>
    <dl className="website-link-change">
      <dt>{t('Endereço salvo na nota')}</dt><dd dir="ltr">{field.value}</dd>
      <dt>{t('Novo endereço')}</dt><dd dir="ltr">{proposed}</dd>
    </dl>
    {error && <p role="alert" className="danger">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="cancel" disabled={saving} data-initial-focus onClick={close}>{t('Cancelar')}</button>
      <button type="button" className="primary" disabled={saving} onClick={save}>{t('Atualizar link')}</button>
    </div>
  </Dialog>
}

// Guests live in the same ephemeral, sandboxed partition as website cards.
// Their DOM and scripts are never accessed by the note.
function Website({ source, visited, compact = false }: {
  source: string
  visited?(url: string): void
  compact?: boolean
}) {
  const container = useRef<HTMLDivElement>(null)
  const guest = useRef<WebviewTag | null>(null)
  const [navigation, setNavigation] = useState<{ url: string; back: boolean; forward: boolean }>()
  const [draft, setDraft] = useState<string>()
  const [status, setStatus] = useState('')
  useEffect(() => {
    const browser = document.createElement('webview') as WebviewTag
    guest.current = browser
    browser.setAttribute('aria-label', compact ? t('Episódio no Spotify') : t('Navegação em {0}', new URL(source).host))
    browser.partition = websitePartition
    browser.src = source
    function navigate(value: string) {
      const url = webAddress(value)
      if (!url || guest.current !== browser) return
      setNavigation({ url: url.href, back: browser.canGoBack(), forward: browser.canGoForward() })
      visited?.(url.href)
    }
    browser.addEventListener('dom-ready', () => { if (guest.current === browser) navigate(browser.getURL()) })
    browser.addEventListener('did-navigate', event => navigate(event.url))
    browser.addEventListener('did-navigate-in-page', event => { if (event.isMainFrame) navigate(event.url) })
    browser.addEventListener('did-start-loading', () => setStatus(''))
    browser.addEventListener('did-fail-load', event => {
      if (event.isMainFrame && event.errorCode !== -3)
        setStatus(t('Não foi possível carregar o site. Tente abrir no navegador.'))
    })
    browser.addEventListener('render-process-gone', () => {
      setNavigation(undefined)
      setStatus(t('A navegação foi interrompida. Abra o link novamente.'))
    })
    container.current!.append(browser)
    return () => { guest.current = null; browser.remove() }
  }, [source, compact, visited])

  return <>
    {!compact && <form className="property-web-nav" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setDraft(undefined)
    }} onSubmit={event => {
      event.preventDefault()
      const value = (draft ?? navigation?.url ?? source).trim()
      const shorthand = !value.includes(':') || /^[^/:]+:\d+(?:\/|$)/.test(value)
      const url = webAddress(shorthand ? 'https://' + value : value)
      if (!url || !guest.current) {
        setStatus(t('Digite um endereço HTTP ou HTTPS válido.'))
        return
      }
      setStatus('')
      setDraft(undefined)
      guest.current.src = url.href
    }}>
      <Tool label={t('Voltar no site')} disabled={!navigation?.back} onClick={() => guest.current?.goBack()}><ArrowLeft /></Tool>
      <Tool label={t('Avançar no site')} disabled={!navigation?.forward} onClick={() => guest.current?.goForward()}><ArrowRight /></Tool>
      <Tool label={t('Recarregar site')} disabled={!navigation} onClick={() => guest.current?.reload()}><RotateCw /></Tool>
      <Tool label={t('Voltar ao endereço original')} onClick={() => { if (guest.current) guest.current.src = source }}><House /></Tool>
      <input aria-label={t('Endereço do site')} dir="ltr" autoComplete="off" spellCheck={false}
        value={draft ?? navigation?.url ?? source} onChange={event => setDraft(event.target.value)}
        onFocus={event => event.target.select()}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            event.preventDefault()
            setDraft(undefined)
            setStatus('')
          }
        }} />
      <button type="submit" aria-label={t('Ir para o endereço')} onMouseDown={event => event.preventDefault()}>{t('Ir')}</button>
    </form>}
    {status && <p role="status">{status}</p>}
    <div className={'property-web-guest' + (compact ? ' is-episode' : '')} ref={container} />
  </>
}

const playerOrigin = 'folio-player://youtube'
// The editor stores progress by card. Keep property progress independent and
// local to this window, keyed by the linked segment, independent of editable marks.
const progress = new Map<string, number>()

function Youtube({ api, frame, id, segment, start, report }: {
  api: DesktopAPI
  frame: RefObject<HTMLIFrameElement | null>
  id: string
  segment: string
  start: number
  report(seconds: number): void
}) {
  const [error, setError] = useState('')
  useEffect(() => {
    const precision = new YoutubePrecision(frame.current!, id, api, { position: () => start, open: () => {} })
    precision.opened(frame.current!, start)
    const timer = window.setTimeout(() => setError(t('Se o vídeo não carregar, tente abrir no navegador.')), 15000)
    function receive(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow || event.origin !== playerOrigin) return
      const data = event.data
      if (data) precision.receive(data)
      if (data?.type === 'folio-youtube-ready' || data?.type === 'folio-youtube-error') {
        clearTimeout(timer)
        setError(data.type === 'folio-youtube-ready' ? '' : t('O YouTube não conseguiu reproduzir este vídeo aqui. Tente abrir no navegador.'))
        return
      }
      if (data?.type !== 'folio-youtube-progress' || ![0, 1, 2].includes(data.state) ||
          !Number.isFinite(data.seconds) || data.seconds < 0) return
      const seconds = data.state === 0 ? 0 : Math.floor(data.seconds)
      if (!Number.isSafeInteger(seconds)) return
      if (data.state === 0) progress.delete(segment)
      else if (seconds > 0) progress.set(segment, seconds)
      report(seconds)
    }
    window.addEventListener('message', receive)
    return () => {
      clearTimeout(timer)
      precision.destroy()
      window.removeEventListener('message', receive)
    }
  }, [api, frame, id, segment, start, report])
  const src = playerOrigin + '/player.html?video=' + id + '&start=' + start + '&autoplay=0'
  return <>
    <iframe ref={frame} title={t('Player do YouTube')} src={src} allowFullScreen
      allow="autoplay; encrypted-media; fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" />
    {error && <p role="status">{error}</p>}
  </>
}

function externalMediaURL(media: WebMedia, seconds: number) {
  const url = new URL(media.kind === 'youtube' ? 'https://www.youtube.com/watch?v=' + media.id :
    'https://open.spotify.com/episode/' + media.id)
  url.searchParams.set('t', String(seconds))
  return url.href
}

export function WebReader({ api, field, mark, replaceURL }: Props) {
  const source = webAddress(field.value)
  const media = webMedia(field.value)
  const frame = useRef<HTMLIFrameElement>(null)
  const [browse, setBrowse] = useState(!media)
  const [address, setAddress] = useState(source?.href)
  const [proposed, setProposed] = useState<string>()
  const [error, setError] = useState('')
  const start = source ? mediaStartTime(source) : 0
  const segment = media?.kind === 'youtube' ? youtubeSegment(media.id, start) : ''
  const [resume, setResume] = useState(() => progress.get(segment))
  // Changing a property mark must not interrupt a live player.
  const [request, setRequest] = useState(() => ({
    seconds: field.mark ?? resume ?? start, version: 0,
  }))
  const [current, setCurrent] = useState(request.seconds)
  function seek(seconds: number, remember = true) {
    if (!remember && segment) setResume(progress.get(segment))
    setCurrent(seconds)
    setRequest(previous => ({ seconds, version: previous.version + 1 }))
  }
  if (!source || !address) return <p role="alert">{t('Endereço inválido.')}</p>
  const external = browse || !media || (current === 0 && field.mark == null && !request.version)
    ? address : externalMediaURL(media, current)
  async function open() {
    setError('')
    const player = frame.current
    try {
      if (await api.openLink(external))
        player?.contentWindow?.postMessage({ type: 'folio-youtube-pause' }, playerOrigin)
    } catch {
      setError(t('Não foi possível abrir o navegador.'))
    }
  }
  return <div className="property-web-reader">
    <div className="property-web-actions">
      <button type="button" title={external} onClick={open}><ExternalLink size={14} /> {t('Abrir no navegador')}</button>
      {media && <button type="button" onClick={() => {
        setAddress(source.href)
        if (browse) seek(current)
        setBrowse(!browse)
      }}>{browse ? <><Play size={14} /> {t('Voltar ao player')}</> : <><Globe size={14} /> {t('Abrir como site')}</>}</button>}
      {replaceURL && browse && address !== source.href && <button type="button" onClick={() => setProposed(address)}>
        <Link2 size={14} /> {t('Atualizar link original…')}
      </button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {browse || !media ? <Website source={source.href} visited={setAddress} /> : <>
      {media.kind === 'youtube'
        ? <Youtube api={api} key={request.version} frame={frame} id={media.id} segment={segment} start={request.seconds} report={setCurrent} />
        : <Website key={request.version} compact
          source={'https://open.spotify.com/embed/episode/' + media.id + '?t=' + request.seconds} />}
      <PositionControls kind="time" current={current} resume={resume} pinned={field.mark} linkStart={start}
        seek={seek} mark={mark} seekOnMark={false} bookmarks={{ api, src: field.value, precisionTarget: () => frame.current }} />
      {media.kind === 'spotify' && <p>{t('O Spotify pode ignorar o instante solicitado. O player não informa a posição ao {app}.')}</p>}
    </>}
    {replaceURL && proposed && <ChangeURL field={field} proposed={proposed} replaceURL={replaceURL} close={() => setProposed(undefined)} />}
  </div>
}
