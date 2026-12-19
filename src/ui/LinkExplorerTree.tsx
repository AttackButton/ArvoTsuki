import { t } from '../i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, FileText, Folder } from 'lucide-react'
import type { PageSearchHit, TreeItem, DesktopAPI } from '../shared/api'
import { childrenByParent, namesakeLabels } from '../shared/tree'
import { noteLink, notebookLink } from '../shared/note-link'
import { searchMatches } from '../shared/search-text'
import { itemPathLabel } from './Library'
import type { PageSession } from './PageSession'

export function LinkExplorerTree({ items, targetId, api, session, follow }: {
  items: TreeItem[]; targetId?: string; api: DesktopAPI; session: PageSession; follow: (href: string) => void
}) {
  const byId = useMemo(() => new Map(items.map(item => [item.id, item])), [items])
  const groups = useMemo(() => childrenByParent([...items].sort((a,b) => a.position - b.position)), [items])
  const labels = useMemo(() => namesakeLabels(items), [items])
  const [expanded, setExpanded] = useState(() => {
    const ids = new Set<string>()
    for (let item = targetId ? byId.get(targetId) : undefined; item; item = item.parentId ? byId.get(item.parentId) : undefined)
      ids.add(item.id)
    return ids
  })
  const [term, setTerm] = useState('')
  const [results, setResults] = useState<PageSearchHit[]>([])
  const [error, setError] = useState('')
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => { container.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' }) }, [targetId])
  useEffect(() => {
    let disposed = false
    setResults([])
    setError('')
    if (!term.trim()) return
    const timer = window.setTimeout(async () => {
      try {
        const result = await api.searchPages({ text: term, field: 'both', period: { kind: 'all' }, scope: { kind: 'library' },
          activePage: session.writer.savedRevision ? undefined : { id: session.id, text: session.editor.state.doc.textContent } })
        if (!disposed) {
          setResults(result.results)
          if (result.unreadable) setError(t('Algumas notas não puderam ser consultadas.'))
        }
      } catch (e) { if (!disposed) setError(e instanceof Error ? e.message : String(e)) }
    }, 160)
    return () => { disposed = true; window.clearTimeout(timer) }
  }, [api, session, term])
  function activate(item: TreeItem) { follow(item.kind === 'page' ? noteLink(item.id) : notebookLink(item.id)) }
  function rows(parent: string | null, depth: number): React.ReactNode {
    return groups.get(parent)?.map(item => {
      const book = item.kind === 'notebook'
      const open = expanded.has(item.id)
      const Icon = book ? Folder : FileText
      const Chevron = open ? ChevronDown : ChevronRight
      return <div key={item.id}>
        <div className="link-tree-row" style={{ paddingInlineStart: depth * 15 }}>
          {book ? <button type="button" aria-expanded={open} aria-label={(open ? (t('Recolher') + ' ') : (t('Expandir') + ' ')) + item.name}
            onClick={() => setExpanded(current => {
              const next = new Set(current)
              if (open) next.delete(item.id); else next.add(item.id)
              return next
            })}><Chevron /></button> : <span className="link-tree-spacer" />}
          <button type="button" aria-current={item.id === targetId || undefined} title={itemPathLabel(item, byId, labels, ' › ')}
            onClick={() => activate(item)}><Icon />{labels.get(item.id) ?? item.name}</button>
        </div>
        {book && open && rows(item.id, depth + 1)}
      </div>
    })
  }
  const books = term.trim() ? items.filter(item => item.kind === 'notebook' && searchMatches(item.name, term.trim()).next().value) : []
  return <>
    <label className="link-explore-search">{t('Buscar na biblioteca')}<input type="search" value={term} placeholder={t('Nome ou conteúdo da nota')} onChange={event => setTerm(event.target.value)} />
    </label>
    {error && <p role="status">{error}</p>}
    <div className="link-browser-list" ref={container}>
      {term.trim() ? <>
        {books.map(item => <button className="link-search-hit" type="button" key={item.id} onClick={() => activate(item)}>
          <Folder /> {itemPathLabel(item, byId, labels, ' › ')}</button>)}
        {results.map(hit => <button className="link-search-hit" type="button" key={hit.id} onClick={() => follow(noteLink(hit.id))}>
          <FileText /><span>{byId.get(hit.id) ? itemPathLabel(byId.get(hit.id)!, byId, labels, ' › ') : hit.name}
            {hit.snippet && <small>{hit.snippet}</small>}</span></button>)}
        {!books.length && !results.length && <p>{t('Nenhum resultado.')}</p>}
      </> : rows(null, 0)}
    </div>
  </>
}
