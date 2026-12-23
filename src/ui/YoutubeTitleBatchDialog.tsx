import { useEffect, useMemo, useRef, useState } from 'react'
import { plural, t } from '../i18n'
import { isGenericYoutubeTitle } from '../editor/youtube-title'
import type { DesktopAPI, Preferences, TreeItem } from '../shared/api'
import { pagesInTabOrder } from '../shared/tree'
import { formatMediaTime } from '../shared/web-media'
import { Dialog } from './Controls'
import { LibraryLocations } from './LibraryLocations'
import type { FormatResult } from './format-pages'
import { lookupYoutubeTitles } from './youtube-title-lookup'
import {
  applyYoutubeTitles, scanYoutubeTitles, youtubeTitleKey, type YoutubeTitleContext,
} from './youtube-title-pages'
import './youtube-title-batch.css'

type Scan = Awaited<ReturnType<typeof scanYoutubeTitles>>
type Scope = 'library' | 'page' | 'tabs' | 'custom'
type Props = {
  api: DesktopAPI
  sessions: YoutubeTitleContext['sessions']
  items: TreeItem[]
  page?: TreeItem
  prefs: Pick<Preferences, 'readOnlyPageIds' | 'openPageIds'>
  exclusive(task: () => Promise<void>): Promise<void>
  result(value: FormatResult): void
  close(): void
}

const pageSize = 50
function scopePages(scope: Scope, items: TreeItem[], ids: string[], page?: TreeItem, tabs: string[] = []) {
  if (scope === 'page') return page ? [page] : []
  const pages = items.filter(item => item.kind === 'page')
  if (scope === 'library') return pages
  if (scope === 'tabs') return pagesInTabOrder(pages, tabs)
  const selected = new Set(ids)
  const parents = new Map(items.map(item => [item.id, item.parentId]))
  return pages.filter(item => {
    for (let id: string | null = item.id; id; id = parents.get(id) ?? null)
      if (selected.has(id)) return true
    return false
  })
}

export function YoutubeTitleBatchDialog({ api, sessions, items, page, prefs, exclusive, result, close }: Props) {
  const [scope, setScope] = useState<Scope>('library')
  const [ids, setIds] = useState<string[]>([])
  const pages = useMemo(() => scopePages(scope, items, ids, page, prefs.openPageIds ?? []),
    [scope, items, ids, page, prefs.openPageIds])
  const [scan, setScan] = useState<Scan>()
  const [picked, setPicked] = useState(new Set<string>())
  // Keys identify individual cards, even for repeated links in the same note.
  // Only requested cards go into the editable preview.
  const [drafts, setDrafts] = useState<Map<string, string | null>>()
  const [index, setIndex] = useState(0)
  const [working, setWorking] = useState<'scan' | 'lookup' | 'save'>()
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const context: YoutubeTitleContext = { api, sessions, items, readOnlyPageIds: prefs.readOnlyPageIds, progress: setProgress }
  const rows = useMemo(() => scan?.pages.flatMap(note => note.cards.map((card, i) => ({
    ...card, key: youtubeTitleKey(note.id, card.pos), pageId: note.id, path: note.path, number: i + 1,
  }))) ?? [], [scan])
  const visible = drafts ? rows.filter(row => drafts.has(row.key)) : rows
  const selected = visible.filter(row => picked.has(row.key))
  const pageCount = Math.ceil(visible.length / pageSize)
  const canPick = (key: string) => !drafts || !isGenericYoutubeTitle(drafts.get(key) ?? '')
  const available = visible.filter(row => canPick(row.key))
  const all = picked.size === available.length
  const missing = visible.length - available.length
  const failed = drafts ? visible.filter(row => drafts.get(row.key) === null) : []

  function cancel() {
    if (working === 'save') return
    request.current?.abort()
    close()
  }
  async function run(action: 'scan' | 'lookup', task: (signal: AbortSignal) => Promise<void>) {
    if (working) return
    const controller = new AbortController()
    request.current = controller
    setWorking(action)
    setProgress('')
    setError('')
    try { await task(controller.signal) }
    catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e)) }
    finally { if (!controller.signal.aborted) setWorking(undefined) }
  }
  function locate() {
    void run('scan', async signal => {
      const found = await scanYoutubeTitles(context, pages, signal)
      if (signal.aborted) return
      setScan(found)
      setIndex(0)
      setPicked(new Set(found.pages.flatMap(note => note.cards.map(card => youtubeTitleKey(note.id, card.pos)))))
    })
  }
  function lookup() {
    void run('lookup', async signal => {
      const targets = drafts ? failed : selected
      const videoIds = [...new Set(targets.map(row => row.videoId))]
      const titles = new Map<string, string | null>()
      setProgress(t('{0} de {1}', 0, videoIds.length))
      await lookupYoutubeTitles(api, videoIds, signal, (videoId, title) => {
        titles.set(videoId, title)
        setProgress(t('{0} de {1}', titles.size, videoIds.length))
      })
      if (signal.aborted) return
      const values = new Map(drafts)
      const checked = new Set(picked)
      for (const row of targets) {
        const title = titles.get(row.videoId)
        values.set(row.key, title ?? null)
        if (title) checked.add(row.key)
        else checked.delete(row.key)
      }
      setDrafts(values)
      setPicked(checked)
      setIndex(0)
    })
  }
  function toggle(key: string, on: boolean) {
    const next = new Set(picked)
    if (on) next.add(key)
    else next.delete(key)
    setPicked(next)
  }
  function save() {
    if (!scan || !drafts || working || !selected.length) return
    const changes = new Map(selected.map(row => [row.key, drafts.get(row.key)!.trim()]))
    void exclusive(async () => {
      setWorking('save')
      setProgress(t('Aplicando…'))
      setError('')
      try {
        result(await applyYoutubeTitles(context, scan.pages, changes))
        close()
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
        setWorking(undefined)
      }
    })
  }

  return <Dialog title={t('Buscar títulos do YouTube')} close={cancel} keepMarkerSelection>
    <div className="youtube-batch">
      {working ? <p role="status">{working === 'lookup' && t('Buscando títulos…') + ' '}{progress}</p> :
        !scan ? <>
          <label>{t('Onde buscar')}
            <select value={scope} onChange={event => setScope(event.target.value as Scope)}>
              <option value="library">{t('Biblioteca inteira')}</option>
              <option value="page" disabled={!page}>{t('Nota atual')}</option>
              <option value="tabs" disabled={!prefs.openPageIds?.length}>{t('Abas abertas')}</option>
              <option value="custom">{t('Escolher notas e cadernos…')}</option>
            </select>
          </label>
          {scope === 'custom' && <LibraryLocations label={t('Notas e cadernos')} items={items} selected={ids} change={setIds} />}
          <p>{t('Esta etapa só lê as notas. Você escolhe quais cartões com título genérico consultar no YouTube.')}</p>
          <strong>{plural(pages.length, '{0} nota', '{0} notas')}</strong>
        </> : <>
          {!visible.length ? <p role="status">{t('Nenhum cartão com título genérico encontrado.')}</p> : <>
            <p>{drafts ? t('Revise os títulos. Só os cartões marcados serão alterados.') :
              t('O YouTube receberá apenas os IDs dos vídeos marcados. Você poderá revisar os títulos antes de salvar.')}</p>
            <div className="youtube-batch-summary">
              <strong aria-live="polite">{plural(picked.size, '{0} cartão selecionado', '{0} cartões selecionados')}
                {' · '}{plural(new Set(selected.map(row => row.videoId)).size, '{0} vídeo', '{0} vídeos')}</strong>
              <button type="button" disabled={!available.length}
                onClick={() => setPicked(all ? new Set() : new Set(available.map(row => row.key)))}>
                {all ? t('Desmarcar todos') : t('Selecionar todos')}
              </button>
            </div>
            {missing > 0 && <div className="youtube-batch-summary">
              <span>{plural(missing, 'Falta o título de {0} cartão. Você pode preencher à mão.',
                'Faltam títulos em {0} cartões. Você pode preencher à mão.')}</span>
              {failed.length > 0 && <button type="button" onClick={lookup}>{t('Tentar novamente')}</button>}
            </div>}
            <div className="youtube-batch-list" key={index}>
              {visible.slice(index * pageSize, (index + 1) * pageSize).map(row => {
                const description = row.path + ' · #' + row.number + ' · ' + row.videoId + ' · ' + formatMediaTime(row.start)
                return <div className="youtube-batch-row" key={row.key} data-page-id={row.pageId} data-video-id={row.videoId}>
                  <label>
                    <input type="checkbox" aria-label={t('Selecionar {0}', description)} checked={picked.has(row.key)}
                      disabled={!canPick(row.key)} onChange={e => toggle(row.key, e.target.checked)} />
                    <span><strong>{row.path}</strong> · #{row.number} · {row.videoId} · {formatMediaTime(row.start)}</span>
                  </label>
                  {drafts ? <input type="text" aria-label={t('video::Título')} value={drafts.get(row.key) ?? ''}
                    title={drafts.get(row.key) || undefined}
                    placeholder={t('Indisponível')} onChange={e => {
                      setDrafts(new Map(drafts).set(row.key, e.target.value))
                      toggle(row.key, !isGenericYoutubeTitle(e.target.value))
                    }} /> : <span>{t('Título atual: {0}', row.title || t('Indisponível'))}</span>}
                </div>
              })}
            </div>
            {pageCount > 1 && <div className="youtube-batch-pages">
              <button type="button" disabled={!index} onClick={() => setIndex(index - 1)}>{t('Anterior')}</button>
              {t('{0} de {1}', index + 1, pageCount)}
              <button type="button" disabled={index + 1 === pageCount} onClick={() => setIndex(index + 1)}>{t('Próxima')}</button>
            </div>}
          </>}
          {scan.readOnly > 0 && <p>{plural(scan.readOnly, '{0} nota em modo somente leitura ignorada.',
            '{0} notas em modo somente leitura ignoradas.')}</p>}
          {!!scan.errors.length && <details><summary>{t('Ver avisos (')}{scan.errors.length})</summary>
            <ul>{scan.errors.map((message, i) => <li key={i}>{message}</li>)}</ul>
          </details>}
        </>}
      {error && <p className="danger" role="alert">{error}</p>}
      <div className="dialog-actions">
        {scan && !working && !drafts && <button type="button" onClick={() => setScan(undefined)}>{t('Voltar')}</button>}
        <button type="button" className="cancel" disabled={working === 'save'} onClick={cancel}>{t('Cancelar')}</button>
        {!working && (!scan ?
          <button type="button" className="primary" onClick={locate} disabled={!pages.length}>{t('Localizar cartões')}</button> :
          drafts ? <button type="button" className="primary" onClick={save} disabled={!picked.size}>{t('Salvar selecionados')}</button> :
          !!rows.length && <button type="button" className="primary" onClick={lookup} disabled={!picked.size}>{t('Buscar títulos')}</button>)}
      </div>
    </div>
  </Dialog>
}
