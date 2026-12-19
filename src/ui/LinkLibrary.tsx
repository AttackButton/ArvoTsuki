import { getLanguage, t } from '../i18n'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react'
import { flushSync } from 'react-dom'
import { FilePlus2, FolderOpen, Link2, Link2Off, SquareArrowOutUpRight } from 'lucide-react'
import { AlphabeticalOrder } from './AlphabeticalOrder'
import { linkFeedback, type LinkTargets } from '../editor/link-availability'
import type { DesktopAPI, Preferences, TreeItem } from '../shared/api'
import { libraryDestination } from '../shared/note-link'
import { webAddress } from '../shared/web-links'
import { destinationKey, LINK_PAGE_SIZE, type DocumentLink, type LibraryOccurrence, type LinkQuery, type LinkResponse } from '../shared/link-occurrences'
import { documentLinks, linkCountEvent, linkDraftRevision, setLinkCount } from '../editor/link-occurrences'
import { isImageAddress } from '../editor/pasted-image-source'
import { youtubeId } from '../editor/schema'
import { Dialog, Tool } from './Controls'
import type { PageSession } from './PageSession'
import { LinkExplorerTree } from './LinkExplorerTree'
import { useLinkIndex } from './use-link-index'
import './link-library.css'

export type LinkLookup = { href: string; label: string; pos: number; mode: 'all' | 'citations' | 'tree' }

const modes = { all: t('Todos os links da biblioteca'), citations: t('Quem cita este destino'), tree: t('Árvore da biblioteca') }

// Only the inline badges are filtered. The explorer still lists every citation.
function citationBadges(counts: LinkResponse['destinationCounts'], targets: LinkTargets) {
  return Object.fromEntries(Object.entries(counts).filter(([href, count]) =>
    count >= 2 || !linkFeedback(targets, href)))
}

function externalDestinationLabel(href: string) {
  const url = webAddress(href)
  if (!url) return /^mailto:/i.test(href) ? href.slice(7).split('?')[0] : href
  if (isImageAddress(url)) return t('Imagem · {0}', url.host)
  if (youtubeId(href)) return t('Vídeo · {0}', url.host)
  return url.host
}

const linkKinds = [
  { key: 'all', label: t('Todos os links') },
  { key: 'external', label: t('Links externos') },
  { key: 'internal', label: t('Links internos') },
] as const

export function LinkLibrary({ api, items, session, sessions, counts, countMode, request, setRequest, follow, visit, targets }: {
  api: DesktopAPI; items: TreeItem[]; session: PageSession; sessions: Map<string, PageSession>; counts: boolean
  countMode: Preferences['linkCountMode']
  request: LinkLookup | null; setRequest: Dispatch<SetStateAction<LinkLookup | null>>
  targets: LinkTargets
  follow: (href: string, pos: number, sourceId?: string, row?: LibraryOccurrence) => Promise<boolean>; visit: (row: LibraryOccurrence) => void
}) {
  const editor = session.editor
  const subscribe = useCallback((notify: () => void) => {
    editor.on('update', notify)
    return () => { editor.off('update', notify) }
  }, [editor])
  const doc = useSyncExternalStore(subscribe, () => editor.state.doc)
  const links = useMemo(() => documentLinks(doc), [doc])
  const targetHref = request?.href
  const countHrefs = useMemo(() => {
    const destinations = new Set(counts && countMode === 'destination' ? links.map(link => link.href) : [])
    if (targetHref) destinations.add(targetHref)
    return destinations.size ? [...destinations] : undefined
  }, [links, counts, countMode, targetHref])
  const enabled = !!request || (counts && links.length > 0)
  const index = useLinkIndex(api, items, enabled, !!request)
  const [offset, setOffset] = useState(0)
  const [descending, setDescending] = useState(false)
  const [kindIndex, setKindIndex] = useState(0)
  const nextKind = (kindIndex + 1) % linkKinds.length
  const panelOpen = !!request
  useEffect(() => {
    if (!panelOpen) {
      setOffset(0)
      setKindIndex(0)
    }
  }, [panelOpen])
  const [loaded, setLoaded] = useState<{ query: LinkQuery; result: LinkResponse }>()
  const [error, setError] = useState('')
  const listing = !!request && request.mode !== 'tree'
  const filter = request?.mode === 'citations' ? request.href : undefined
  const kind = request?.mode === 'all' ? linkKinds[kindIndex].key : undefined
  const query = useMemo<LinkQuery>(() => ({ href: filter, kind, countHrefs, offset: listing ? offset : undefined, descending }),
    [filter, kind, countHrefs, listing, offset, descending])
  const result = loaded?.query === query ? loaded.result : undefined

  useEffect(() => {
    function show(event: Event) {
      const link = (event as CustomEvent<DocumentLink>).detail
      setRequest({ href: link.href, label: link.label, pos: link.from, mode: 'all' })
    }
    editor.view.dom.addEventListener(linkCountEvent, show)
    return () => { if (!editor.isDestroyed) editor.view.dom.removeEventListener(linkCountEvent, show) }
  }, [editor, setRequest])

  useEffect(() => {
    if (!enabled || !index.generation) return
    let disposed = false
    const timer = window.setTimeout(async () => {
      const drafts = [...sessions.values()].filter(tab => !tab.editor.isDestroyed && !tab.writer.savedRevision)
        .map(tab => ({ id: tab.id, revision: linkDraftRevision(tab.editor.state.doc), links: documentLinks(tab.editor.state.doc) }))
      try {
        const next = await api.queryLinks({ ...query, drafts })
        if (disposed) return
        if (listing && offset && offset >= next.matches) setOffset(Math.max(0, Math.ceil(next.matches / LINK_PAGE_SIZE) - 1) * LINK_PAGE_SIZE)
        setLoaded({ query, result: next })
        setError('')
      } catch (e) { if (!disposed) setError(e instanceof Error ? e.message : String(e)) }
    }, 60)
    return () => { disposed = true; window.clearTimeout(timer) }
  }, [api, sessions, links, enabled, index.generation, listing, offset, query])

  useEffect(() => {
    if (editor.isDestroyed) return
    if (!counts || !enabled || !loaded) return setLinkCount(editor.view, null)
    setLinkCount(editor.view, countMode === 'destination'
      ? citationBadges(loaded.result.destinationCounts, targets)
      : loaded.result.total)
  }, [editor, counts, countMode, enabled, loaded, targets])
  useEffect(() => () => { if (!editor.isDestroyed) setLinkCount(editor.view, null) }, [editor])

  if (!request) return null
  const sectionCounts = { all: loaded?.result.total, citations: loaded?.result.destinationCounts[destinationKey(request.href)] }
  function close() {
    setRequest(null)
  }
  async function open(href: string, row?: LibraryOccurrence) {
    if (await follow(href, row?.from ?? request!.pos, row?.pageId, row)) setRequest(current => current === request ? null : current)
  }
  return <Dialog title={request.label || request.href} close={close} dismissOnBackdrop>
    <div className="link-library">
      <nav aria-label={t('Consultar links')}>{(Object.keys(modes) as LinkLookup['mode'][]).map(mode =>
        <button type="button" key={mode} aria-pressed={request.mode === mode} onClick={() => {
          setOffset(0)
          setRequest({ ...request, mode })
        }}>{modes[mode]}{mode !== 'tree' && <span className="link-section-count"> ({sectionCounts[mode] ?? '…'})</span>}</button>)}</nav>
      {request.mode === 'tree' ? <LinkExplorerTree items={items} targetId={libraryDestination(request.href)?.id}
        api={api} session={session} follow={open} /> : <>
        <header><h3>{modes[request.mode]}</h3>
          {request.mode === 'all' && <button type="button" className="link-kind-filter"
            title={t('Alternar para {0}', linkKinds[nextKind].label.toLocaleLowerCase(getLanguage()))}
            onClick={() => { setOffset(0); setKindIndex(nextKind) }}>
            {linkKinds.map(({ key, label }) => <span key={key} aria-hidden={key !== kind}>{label}</span>)}
          </button>}
          <AlphabeticalOrder descending={descending} toggle={() => { setDescending(!descending); setOffset(0) }} />
        </header>
        {(error || index.error) && <p role="alert">{error || index.error}</p>}
        {!!result?.unreadable && <p role="status">{t('Algumas notas não puderam ser consultadas.')}</p>}
        {(!result || !result.matches) && <p role="status">{result ? t('Nenhum link encontrado.') : t('Consultando links…')}</p>}
        <ul className="link-browser-list link-rows">
          {result?.rows.map(row => {
            const internal = libraryDestination(row.href)
            const feedback = internal ? linkFeedback(targets, row.href) : undefined
            const pending = feedback?.state === 'pending'
            const currentCitation = request.mode === 'citations' && row.pageId === session.id
            return <li key={row.pageId + '/' + row.from}>
              <button type="button" className="link-result"
                title={currentCitation ? t('Fechar e continuar a leitura na posição atual') : t('Ver ocorrência na nota')}
                onClick={() => {
                  if (currentCitation) {
                    // Restore the editor selection once the modal has released focus.
                    flushSync(close)
                    editor.view.focus()
                    return
                  }
                  close()
                  visit(row)
                }}>
                <strong>{row.label}</strong>
                {feedback && <span className="link-destination-host">{pending ? t('Nota pendente') : t('Indisponível')}</span>}
                {!internal && <span className="link-destination-host" title={row.href}>{externalDestinationLabel(row.href)}</span>}
                <small className="link-source-path" title={t('Caminho da nota de origem · {0}', row.sourcePath)}>
                  {row.sourcePath}
                  {currentCitation && <span className="link-current-note">{t('Nota atual')}</span>}
                </small>
                {row.repetitions > 1 && <small>{row.occurrenceNumber}/{row.repetitions} · {row.before}{row.label}{row.after}</small>}
              </button>
              {internal && internal.kind !== 'notebook' && !feedback &&
                <Tool label={t('Mostrar na pasta') + ' · ' + row.label}
                  onClick={() => void api.showInFolder(row.href).catch(e => setError(e instanceof Error ? e.message : String(e)))}>
                  <FolderOpen />
                </Tool>}
              <Tool className={internal ? 'link-target-internal' : 'link-target-external'}
                label={(pending ? (t('Criar e abrir nota ·') + ' ') : internal ? (t('Abrir link interno ·') + ' ') : (t('Abrir link externo ·') + ' ')) + row.label}
                hint={pending && row.pageId !== session.id ? t('Criar e abrir a nota usando o destino definido em Preferências → Links') :
                  feedback?.buttonTitle ?? feedback?.title ?? t('Abrir destino · {0}', row.href)} onClick={() => open(row.href, row)}>
                {pending ? <FilePlus2 /> : feedback ? <Link2Off /> : internal ? <Link2 /> : <SquareArrowOutUpRight />}
              </Tool>
            </li>
          })}
        </ul>
        {result && result.matches > LINK_PAGE_SIZE && <footer>
          <button type="button" disabled={!offset} onClick={() => setOffset(offset - LINK_PAGE_SIZE)}>{t('Anterior')}</button>
          <span>{t('Página')} {1 + offset / LINK_PAGE_SIZE} {t('de')} {Math.ceil(result.matches / LINK_PAGE_SIZE)}</span>
          <button type="button" disabled={offset + LINK_PAGE_SIZE >= result.matches} onClick={() => setOffset(offset + LINK_PAGE_SIZE)}>{t('Próxima')}</button>
        </footer>}
      </>}
    </div>
  </Dialog>
}
