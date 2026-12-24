import { t } from '../../i18n'
import type { DesktopAPI } from '../../shared/api'
import { formatMediaTime, parseMediaTime } from '../../shared/web-media'
import { markInstantLabel } from '../../editor/media-bookmark-menu'
import { PrecisionMenuItems } from '../../ui/PrecisionMenuItems'
import { precisionAt } from '../../editor/precision'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BookmarkPlus, ChevronLeft, ChevronRight, List } from 'lucide-react'
import { anchorAt, MenuItem, Popup, type Anchor } from '../../ui/Controls'
import { MediaBookmarksDialog } from '../../ui/MediaBookmarksDialog'
import './document-reader.css'

type PositionKind = 'page' | 'time'
type Bookmarks = {
  api: Pick<DesktopAPI, 'mediaBookmarks' | 'copyLink'>
  src: string
  documentId?: string | null
  precisionTarget?: () => HTMLElement | null
}
interface Props {
  kind: PositionKind
  current?: number
  max?: number
  resume?: number
  linkStart?: number
  pinned?: number
  seek?(position: number, remember?: boolean): void
  seekOnMark?: boolean
  mark?(value: number | null): Promise<void>
  bookmarks?: Bookmarks
}

export function formatTime(seconds: number) {
  return formatMediaTime(seconds, true)
}

function valid(kind: PositionKind, value: number, max?: number) {
  return Number.isSafeInteger(value) && value >= (kind === 'page' ? 1 : 0) && (max == null || value <= max)
}

export function parsePosition(kind: PositionKind, raw: string, max?: number) {
  const text = raw.trim()
  const value = kind === 'time' ? parseMediaTime(text) : /^\d+$/.test(text) ? Number(text) : undefined
  if (value != null && valid(kind, value, max)) return value
}

function BookmarkMenu({ api, src, documentId, seconds, seek, precisionTarget }: Bookmarks & { seconds: number; seek(value: number): void }) {
  const [view, setView] = useState<{ mode: 'menu'; at: Anchor; trigger: HTMLElement; seconds: number } |
    { mode: 'add' | 'list'; seconds: number }>()
  const target = precisionTarget?.()
  useEffect(() => {
    const element = precisionTarget?.()
    if (!element) return
    const mark = (event: Event) => setView({ mode: 'add', seconds: Math.max(0, element instanceof HTMLIFrameElement ? Math.floor((event as CustomEvent<number>).detail) : (event as CustomEvent<number>).detail) })
    element.addEventListener('precision-mark', mark)
    return () => element.removeEventListener('precision-mark', mark)
  }, [precisionTarget])
  function capture() {
    const controller = precisionAt(precisionTarget?.())?.controller
    return controller && controller.kind !== 'youtube' ? controller.state().seconds : seconds
  }
  const label = t('Marcadores de tempo')
  const close = () => setView(undefined)
  return <>
    <button type="button" className="tool property-bookmarks" title={label} aria-label={label}
      aria-expanded={view?.mode === 'menu'} onClick={event => {
        if (view) return close()
        // Keep the displayed second even as playback continues behind the menu.
        setView({ mode: 'menu', at: anchorAt(event.currentTarget), trigger: event.currentTarget,
          seconds: capture() })
      }}>⋯</button>
    {view?.mode === 'menu' && <Popup label={label} at={view.at} trigger={view.trigger} close={close} focusFirst>
      <div onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
      }}>
        <MenuItem label={markInstantLabel(view.seconds)} icon={<BookmarkPlus />}
          onClick={() => setView({ mode: 'add', seconds: view.seconds })} />
        <MenuItem label={t('Marcadores desta mídia')} icon={<List />}
          onClick={() => setView({ mode: 'list', seconds: view.seconds })} />
        <PrecisionMenuItems at={view.at} target={target} close={close} />
      </div>
    </Popup>}
    {view && view.mode !== 'menu' && createPortal(
      <MediaBookmarksDialog api={api} src={src} documentId={documentId} mode={view.mode} seconds={view.seconds} seek={seek} close={close} />,
      document.body)}
  </>
}

export function PositionControls({ kind, current: instant, max, pinned, resume, linkStart, seek, seekOnMark = true, mark, bookmarks }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const page = kind === 'page'
  const format = page ? String : formatTime
  const label = (value: number) => page ? t('pág.') + ' ' + value : formatTime(value)
  const invalid = pinned != null && !valid(kind, pinned, max)
  const current = instant != null ? Math.floor(instant) : undefined
  const position = current ?? pinned
  const value = draft ?? (position == null ? '' : format(position))

  function move(next: number, remember = true) {
    setError('')
    setDraft(undefined)
    seek?.(next, remember)
  }

  async function save(next: number | null) {
    if (!mark) return
    setBusy(true)
    try {
      await mark(next)
      if (seekOnMark && next != null && next !== current) move(next)
      else {
        setError('')
        setDraft(undefined)
      }
    } catch {
      setError(t('Não foi possível salvar a alteração da marca.'))
    } finally {
      setBusy(false)
    }
  }

  function apply(pin: boolean) {
    if (busy) return
    const next = parsePosition(kind, value, max)
    if (next == null) {
      setError(page
        ? (max == null ? t('Use um número de página a partir de 1.') : t('Use uma página de 1 a {0}.', max))
        : max == null ? t('Use mm:ss ou h:mm:ss.') : t('Use mm:ss ou h:mm:ss, entre 00:00 e {0}.', formatTime(max)))
      input.current?.select()
    } else if (pin) void save(next)
    else move(next)
  }

  const form = <form className="property-position" onSubmit={event => {
    event.preventDefault()
    if (seek) apply(false)
  }}>
    <fieldset disabled={busy}>
      {page && seek && current != null && <button type="button" aria-label={t('Página anterior')} title={t('Página anterior')}
        disabled={current <= 1} onClick={() => move(current - 1)}><ChevronLeft size={16} /></button>}
      <label>{page ? t('Página') : t('Instante')}
        <input ref={input} type="text" inputMode={page ? 'numeric' : 'text'} value={value}
          placeholder={page ? '1' : 'mm:ss'} aria-label={page ? t('Número da página') : t('Instante')}
          onFocus={event => event.target.select()} onChange={event => { setDraft(event.target.value); setError('') }} />
      </label>
      {max != null && <span>{page ? t('de') + ' ' : '/ '}{format(max)}</span>}
      {page && seek && current != null && <button type="button" aria-label={t('Próxima página')} title={t('Próxima página')}
        disabled={max != null && current >= max} onClick={() => move(current + 1)}><ChevronRight size={16} /></button>}
      {seek && <button type="submit">{t('Ir')}</button>}
      {mark && <button type="button" onClick={() => apply(true)}>{page ? t('Marcar página') : t('Marcar instante')}</button>}
    </fieldset>
    <div aria-live="polite">
      {pinned != null && <span>{t('Ao abrir ·')} {label(pinned)}</span>}
      {seek && pinned != null && !invalid && pinned !== current &&
        <button type="button" disabled={busy} onClick={() => move(pinned, false)}>{t('Ir à marca')}</button>}
      {seek && linkStart != null && linkStart > 0 && (linkStart !== pinned || pinned === current) &&
        <button type="button" disabled={busy} onClick={() => move(linkStart, false)}>{t('Voltar a {0}', formatTime(linkStart))}</button>}
      {seek && resume != null && Math.floor(resume) !== current &&
        <button type="button" disabled={busy} onClick={() => move(resume)}>{t('Retomar em')} {label(resume)}</button>}
      {mark && pinned != null && <button type="button" disabled={busy} onClick={() => void save(null)}>{t('Remover marca')}</button>}
    </div>
    {(error || invalid) && <span role="alert">{error ||
      t('A marca está fora dos limites deste arquivo.') + (mark ? ' ' + t('Ajuste ou remova a marca.') : '')}</span>}
  </form>
  if (!bookmarks || page || !seek) return form
  return <div className="property-time-controls">
    {current != null && form}
    <BookmarkMenu {...bookmarks} seconds={current ?? pinned ?? 0} seek={value => {
      if (!Number.isFinite(value) || value < 0 || (max != null && value > max)) setError(t('A marca está fora dos limites deste arquivo.'))
      else move(value)
    }} />
  </div>
}
