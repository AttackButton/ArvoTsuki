import { useEffect, useRef, useState } from 'react'
import { BookmarkPlus, Check, Copy, Pencil, Trash2 } from 'lucide-react'
import { t } from '../i18n'
import type { DesktopAPI } from '../shared/api'
import { avFormat } from '../shared/av-media'
import type { MediaBookmark, MediaBookmarkAction } from '../shared/media-bookmarks'
import { webAddress } from '../shared/web-links'
import { formatBookmarkTime, parseBookmarkTime, webMedia } from '../shared/web-media'
import { Dialog, Tool } from './Controls'
import './media-bookmarks.css'

function bookmarkLink(src: string) {
  const media = webMedia(src)
  if (media?.kind === 'youtube') return (seconds: number) =>
    'https://www.youtube.com/watch?v=' + media.id + '&t=' + seconds + 's'
  if (media?.kind === 'spotify') return (seconds: number) =>
    'https://open.spotify.com/episode/' + media.id + '?t=' + seconds
  const url = webAddress(src)
  if (url && avFormat(url.pathname)) {
    url.hash = ''
    return (seconds: number) => url.href + '#t=' + seconds
  }
}

type View = { type: 'list' } | { type: 'remove'; item: MediaBookmark } |
  { type: 'form'; id?: string; time: string; title: string }
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause)

export function MediaBookmarksDialog({ api, src, seconds, mode, seek, close }: {
  api: Pick<DesktopAPI, 'mediaBookmarks' | 'copyLink'>
  src: string
  seconds: number
  mode: 'add' | 'list'
  seek(seconds: number): void
  close(): void
}) {
  const precise = !webMedia(src)
  const newMarker = (): View => ({ type: 'form', time: formatBookmarkTime(seconds), title: '' })
  const [view, setView] = useState<View>(() => mode === 'add' ? newMarker() : { type: 'list' })
  const [items, setItems] = useState<MediaBookmark[]>()
  const [retry, setRetry] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState<string>()
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (mode !== 'list') return
    let disposed = false
    setItems(undefined)
    setError('')
    api.mediaBookmarks(src).then(
      rows => { if (!disposed) setItems(rows) },
      cause => { if (!disposed) setError(message(cause)) },
    )
    return () => { disposed = true }
  }, [api, mode, src, retry])

  function show(next: View) {
    setError('')
    setCopied(undefined)
    setView(next)
  }

  function cancel() {
    if (busy) return
    if (mode === 'add' || view.type === 'list') close()
    else show({ type: 'list' })
  }

  async function run(operation: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    setCopied(undefined)
    try { await operation() }
    catch (cause) { setError(message(cause)) }
    finally { setBusy(false) }
  }

  function change(action: MediaBookmarkAction) {
    return run(async () => {
      setItems(await api.mediaBookmarks(src, action))
      if (mode === 'add') close()
      else show({ type: 'list' })
    })
  }

  const warning = error && <p role="alert" className="danger">{error}</p>
  if (view.type === 'form') return <Dialog key="form" title={view.id ? t('Editar marcador') : t('Marcar este instante')} close={cancel}>
    <form onSubmit={event => {
      event.preventDefault()
      const value = parseBookmarkTime(view.time, precise)
      if (value === undefined) {
        setError(precise ? t('Informe um instante válido, como 0:01.250.') : t('Informe os segundos ou use mm:ss ou h:mm:ss.'))
        input.current?.select()
        return
      }
      const title = view.title.trim()
      void change(view.id ? { type: 'edit', id: view.id, seconds: value, title } : { type: 'add', seconds: value, title })
    }}>
      <label>{t('Instante')}
        <input ref={input} value={view.time} aria-describedby="bookmark-time-format" disabled={busy}
          onChange={event => show({ ...view, time: event.target.value })} />
      </label>
      <p id="bookmark-time-format" className="pref-note">{precise ? t('Use segundos, mm:ss ou h:mm:ss. Para indicar milissegundos, use 0:01.250.') : t('Use segundos, mm:ss ou h:mm:ss.')}</p>
      <label>{t('Título (opcional)')}
        <input value={view.title} maxLength={200} disabled={busy}
          onChange={event => show({ ...view, title: event.target.value })} />
      </label>
      {warning}
      <div className="dialog-actions">
        <button type="button" className="cancel" onClick={cancel} disabled={busy}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={busy}>{t('Salvar')}</button>
      </div>
    </form>
  </Dialog>

  if (view.type === 'remove') return <Dialog key="remove" title={t('Excluir marcador?')} close={cancel}>
    <p className="media-bookmark-target"><strong>{formatBookmarkTime(view.item.seconds)}</strong> {view.item.title}</p>
    {warning}
    <div className="dialog-actions">
      <button type="button" data-initial-focus onClick={cancel} disabled={busy}>{t('Cancelar')}</button>
      <button type="button" className="destructive" disabled={busy}
        onClick={() => change({ type: 'remove', id: view.item.id })}>{t('Excluir')}</button>
    </div>
  </Dialog>

  const link = bookmarkLink(src)
  return <Dialog key="list" title={t('Marcadores desta mídia')} close={cancel}>
    <div className="media-bookmarks">
      {!items && !error && <p role="status">{t('Carregando…')}</p>}
      {items && (items.length === 0 ? <p className="pref-note">{t('Ainda não há marcadores nesta mídia.')}</p> :
        <ol>{items.map(item => {
          const time = formatBookmarkTime(item.seconds)
          return <li key={item.id}>
            <button type="button" className="media-bookmark-seek" disabled={busy} onClick={() => {
              close()
              seek(item.seconds)
            }}><strong>{time}</strong> {item.title && <span>{item.title}</span>}</button>
            {link && <Tool label={t('Copiar link em {0}', time)} disabled={busy} onClick={() => run(async () => {
              await api.copyLink(link(item.seconds))
              setCopied(item.id)
            })}>{copied === item.id ? <Check /> : <Copy />}</Tool>}
            <Tool label={t('Editar marcador em {0}', time)} disabled={busy}
              onClick={() => show({ type: 'form', id: item.id, time, title: item.title })}><Pencil /></Tool>
            <Tool label={t('Excluir marcador em {0}', time)} disabled={busy}
              onClick={() => show({ type: 'remove', item })}><Trash2 /></Tool>
          </li>
        })}</ol>)}
      {warning}
      <div className="dialog-actions">
        <span role="status">{copied && t('Link copiado.')}</span>
        {items && <button type="button" className="primary" data-initial-focus disabled={busy}
          onClick={() => show(newMarker())}><BookmarkPlus /> {t('Adicionar marcador')}</button>}
        {!items && error && <button type="button" onClick={() => setRetry(retry + 1)}>{t('Tentar novamente')}</button>}
      </div>
    </div>
  </Dialog>
}
