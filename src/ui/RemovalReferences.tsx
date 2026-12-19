import { t } from '../i18n'
import { useEffect, useId, useMemo, useState } from 'react'
import { ChevronDown, Link2 } from 'lucide-react'
import type { DesktopAPI, TreeItem } from '../shared/api'
import { LINK_PAGE_SIZE, type LibraryOccurrence, type LinkResponse, type ReferenceCount } from '../shared/link-occurrences'
import { childrenByParent } from '../shared/tree'
import { documentLinks, linkDraftRevision } from '../editor/link-occurrences'
import type { PageSession } from './PageSession'
import { useLinkIndex } from './use-link-index'
import './removal-references.css'

export interface ReferenceContext {
  api: Pick<DesktopAPI, 'readPage' | 'changedLinkPages' | 'indexLinkPages' | 'queryLinks' | 'onLinkFilesChanged'>
  sessions: Map<string, PageSession>
  visit: (row: LibraryOccurrence) => void
}
type Groups = Record<string, string[]>

function useReferences({ api, sessions }: Pick<ReferenceContext, 'api' | 'sessions'>, groups: Groups | null,
  generation: number, offset?: number) {
  const [loaded, setLoaded] = useState<{ groups: Groups; offset?: number; result?: LinkResponse; error?: string }>()
  useEffect(() => {
    if (!generation || !groups) return
    let disposed = false
    const drafts = [...sessions.values()].filter(tab => !tab.editor.isDestroyed && !tab.writer.savedRevision)
      .map(tab => ({ id: tab.id, revision: linkDraftRevision(tab.editor.state.doc), links: documentLinks(tab.editor.state.doc) }))
    api.queryLinks({ referenceGroups: groups, offset, drafts }).then(result => {
      if (!disposed) setLoaded({ groups, offset, result })
    }, cause => {
      if (!disposed) setLoaded({ groups, offset, error: cause instanceof Error ? cause.message : String(cause) })
    })
    return () => { disposed = true }
  }, [api, sessions, groups, generation, offset])
  return loaded?.groups === groups && loaded.offset === offset ? loaded : undefined
}

export function useReferenceCounts(context: Omit<ReferenceContext, 'visit'> & { items: TreeItem[] }, groups: Groups | null) {
  const { generation, error } = useLinkIndex(context.api, context.items, !!groups, true)
  const loaded = useReferences(context, groups, generation)
  const warning = error || loaded?.error || (loaded?.result?.unreadable ? t('Algumas notas não puderam ser consultadas. Pode haver mais referências.') : '')
  const status = warning ? <p className="reference-status" role="alert">{warning}</p> :
    groups && !loaded ? <p className="reference-status" role="status">{t('Verificando referências…')}</p> : null
  return { counts: loaded?.result?.referenceCounts, generation, status }
}

// Fetch source paths and snippets only if the user expands this group.
export function ReferenceLinks({ api, sessions, visit, count, ids, generation, disabled }: ReferenceContext & {
  count: ReferenceCount; ids: string[]; generation: number; disabled?: boolean
}) {
  const region = useId()
  const [open, setOpen] = useState(false)
  const [offset, setOffset] = useState(0)
  const groups = useMemo(() => open ? { [ids[0]]: ids } : null, [ids, open])
  const start = Math.min(offset, Math.floor((count.links - 1) / LINK_PAGE_SIZE) * LINK_PAGE_SIZE)
  const loaded = useReferences({ api, sessions }, groups, generation, start)
  const result = loaded?.result
  const label = t('{0} em {1}', (count.links === 1 ? t('1 link') : t('{0} links', count.links)), (count.notes === 1 ? t('1 nota') : t('{0} notas', count.notes)))
  return <div className="reference-links">
    <button type="button" className="reference-toggle" disabled={disabled} aria-expanded={open} aria-controls={open ? region : undefined}
      aria-label={(open ? t('Ocultar referências') : t('Ver referências')) + ' · ' + label}
      title={open ? t('Ocultar referências') : t('Ver referências')} onClick={() => { setOpen(!open); setOffset(0) }}>
      <Link2 aria-hidden="true" /> {label} <ChevronDown aria-hidden="true" />
    </button>
    {open && <div className="reference-sources" id={region}>
      {loaded?.error ? <p role="alert">{loaded.error}</p> : !result ? <p role="status">{t('Buscando referências…')}</p> : <>
        <ul key={start} aria-label={t('Referências')}>
          {result.rows.map(row => <li key={row.pageId + '/' + row.from}>
            <button type="button" disabled={disabled} onClick={() => visit(row)} title={t('Abrir na citação')}
              aria-label={t('Abrir citação · {0} · {1}{2}', row.sourcePath, row.label, (row.repetitions > 1 ? ' · ' + row.occurrenceNumber + '/' + row.repetitions : ''))}>
              <strong>{row.sourcePath}</strong>
              <small>{row.before}<b>{row.label}</b>{row.after}</small>
            </button>
          </li>)}
        </ul>
        {result.matches > LINK_PAGE_SIZE && <div className="reference-pages">
          <button type="button" disabled={disabled || !start} onClick={() => setOffset(start - LINK_PAGE_SIZE)}>{t('Anterior')}</button>
          <span>{t('Página')} {1 + start / LINK_PAGE_SIZE} {t('de')} {Math.ceil(result.matches / LINK_PAGE_SIZE)}</span>
          <button type="button" disabled={disabled || start + LINK_PAGE_SIZE >= result.matches}
            onClick={() => setOffset(start + LINK_PAGE_SIZE)}>{t('Próxima')}</button>
        </div>}
      </>}
    </div>}
  </div>
}

export function RemovalReferences({ api, sessions, items, targets, useTrash, visit }: ReferenceContext & {
  items: TreeItem[]; targets: TreeItem[]; useTrash: boolean
}) {
  const groups = useMemo(() => {
    if (!targets.length) return null
    const children = childrenByParent(items)
    const members = new Set<string>()
    function include(node: TreeItem) {
      if (members.has(node.id)) return
      members.add(node.id)
      for (const child of children.get(node.id) ?? []) include(child)
    }
    targets.forEach(include)
    // Combine all selected roots so a note that cites several counts only once.
    return { [targets[0].id]: [...members] }
  }, [items, targets])
  const { counts, generation, status } = useReferenceCounts({ api, sessions, items }, groups)
  const count = groups && counts?.[targets[0].id]
  return <>
    {status}
    {count && count.links > 0 && <div className="reference-warning">
      <p>{count.links === 1 ? t('Um link ficará indisponível') : t('{0} links ficarão indisponíveis', count.links)}
        {useTrash ? (' ' + t('até a restauração.')) : (' ' + t('após a exclusão permanente.'))}</p>
      <ReferenceLinks api={api} sessions={sessions} visit={visit} generation={generation} count={count}
        ids={groups[targets[0].id]} />
    </div>}
  </>
}
