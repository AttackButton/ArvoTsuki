import { useLayoutEffect, useState } from 'react'
import type { EditorView } from '@tiptap/pm/view'
import type { MediaOccurrence } from '../editor/media-actions'
import { commitYoutubeTitle } from '../editor/youtube-start'
import { isGenericYoutubeTitle } from '../editor/youtube-title'
import { t } from '../i18n'
import type { DesktopAPI } from '../shared/api'
import { Dialog } from './Controls'
import { stopAutomaticTitle } from './youtube-title-lookup'

export type YoutubeTitleApi = Pick<DesktopAPI, 'fetchYoutubeTitle'>

// Keep the user's draft separate from the suggestion. Changing the URL,
// typing or cancelling must invalidate any pending lookup.
export function useYoutubeTitle(api: YoutubeTitleApi, videoId: string | null, initial?: string,
  initialLookup?: Promise<string | null>) {
  const [draft, setDraft] = useState(initial ?? '')
  const [requested, setRequested] = useState(false)
  const [lookup, setLookup] = useState<{ title?: string | null }>()
  useLayoutEffect(() => {
    setRequested(false)
    if (initialLookup) void receive(initialLookup)
    else setLookup(undefined)
  }, [videoId, initialLookup])
  const pending = !!lookup && lookup.title === undefined
  const value = lookup?.title ?? draft
  async function receive(response: Promise<string | null>) {
    setRequested(true)
    const request = {}
    setLookup(request)
    const suggestion = await response.catch(() => null)
    const title = isGenericYoutubeTitle(suggestion) ? null : suggestion
    setLookup(current => current === request ? { title } : current)
  }
  const field = <div className="youtube-title-field">
    <label>{initial === undefined ? t('Título (opcional)') : t('video::Título')}
      <input value={value} onChange={event => {
        setLookup(undefined)
        setDraft(event.target.value)
      }} />
    </label>
    <button type="button" disabled={!videoId || pending} onClick={() => videoId && !pending && receive(api.fetchYoutubeTitle(videoId))}>
      {pending ? t('Pesquisando…') : t('Buscar título no YouTube')}
    </button>
    {lookup?.title && draft && draft !== lookup.title &&
      <button type="button" onClick={() => setLookup(undefined)}>{t('Restaurar título anterior')}</button>}
    {lookup?.title === null && <p className="danger" role="alert">
      {t('Não foi possível buscar o título. Tente novamente ou digite o nome do vídeo.')}
    </p>}
  </div>
  return { value, pending, field, requested }
}

export function YoutubeTitleDialog({ api, view, card, lookup, close }: {
  api: YoutubeTitleApi; view: EditorView; card: MediaOccurrence; lookup?: Promise<string | null>; close(): void
}) {
  const title = useYoutubeTitle(api, card.node.attrs.videoId, card.node.attrs.title, lookup)
  useLayoutEffect(() => stopAutomaticTitle(card.node), [card.node])
  const [error, setError] = useState('')
  return <Dialog title={t('Editar título do vídeo')} close={close} keepMarkerSelection>
    <form onSubmit={event => {
      event.preventDefault()
      if (title.pending || !title.value.trim()) return
      if (commitYoutubeTitle(view, card, title.value)) close()
      else setError(t('O objeto mudou. Feche e abra o ajuste novamente.'))
    }}>
      {title.field}
      {error && <p role="alert" className="danger">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="cancel" onClick={close}>{t('Cancelar')}</button>
        <button type="submit" className="primary" disabled={title.pending || !title.value.trim()}>{t('Salvar')}</button>
      </div>
    </form>
  </Dialog>
}
