import { getLanguage, t } from '../i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import type { DesktopAPI, TreeItem } from '../shared/api'
import { LINK_PAGE_SIZE, type LinkResponse } from '../shared/link-occurrences'
import { searchable } from '../shared/search-text'
import { namesakeLabels } from '../shared/tree'
import { documentLinks, linkDraftRevision } from '../editor/link-occurrences'
import { Dialog } from './Controls'
import { itemPathLabel } from './Library'
import { LibraryIcon } from './LibraryIcon'
import type { PageSession } from './PageSession'
import { useLinkIndex } from './use-link-index'
import './orphan-notes.css'

const byName = new Intl.Collator(getLanguage(), { numeric: true, sensitivity: 'base' })
const searchPath = (text: string) => searchable(text.trim()).replace(/\s*[›/]\s*/g, '/')

export function OrphanNotes({ api, items, sessions, open, close }: {
  api: DesktopAPI
  items: TreeItem[]
  sessions: Map<string, PageSession>
  open: (item: TreeItem) => void
  close: () => void
}) {
  const index = useLinkIndex(api, items, true, true)
  const [result, setResult] = useState<LinkResponse>()
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [isolatedOnly, setIsolatedOnly] = useState(false)
  const [offset, setOffset] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)

  useEffect(() => {
    if (!index.generation) return
    let stale = false
    const drafts = [...sessions.values()].filter(tab => !tab.editor.isDestroyed && !tab.writer.savedRevision)
      .map(tab => ({ id: tab.id, revision: linkDraftRevision(tab.editor.state.doc), links: documentLinks(tab.editor.state.doc) }))
    api.queryLinks({ orphans: true, drafts }).then(next => {
      if (!stale) {
        setError('')
        setResult(next)
      }
    }, cause => { if (!stale) setError(cause instanceof Error ? cause.message : String(cause)) })
    return () => { stale = true }
  }, [api, index.generation, sessions])

  const notes = useMemo(() => {
    if (!result?.orphans?.length) return []
    const nodes = new Map(items.map(item => [item.id, item]))
    const labels = namesakeLabels(items)
    return result.orphans.flatMap(({ id, isolated }) => {
      const item = nodes.get(id)
      if (!item) return []
      const name = labels.get(id) ?? item.name
      const parent = item.parentId && nodes.get(item.parentId)
      const folder = parent ? itemPathLabel(parent, nodes, labels, ' › ') : ''
      const path = folder ? folder + ' › ' + name : name
      return [{ item, name, folder, path, isolated, text: searchPath(path) }]
    }).sort((a, b) => byName.compare(a.name, b.name) || byName.compare(a.path, b.path))
  }, [items, result])

  const term = searchPath(search)
  const matches = notes.filter(note => (!isolatedOnly || note.isolated) && note.text.includes(term))
  const pageCount = Math.ceil(matches.length / LINK_PAGE_SIZE)
  const start = Math.max(0, Math.min(offset, (pageCount - 1) * LINK_PAGE_SIZE))
  const visible = matches.slice(start, start + LINK_PAGE_SIZE)
  const failure = error || index.error
  return <Dialog title={t('Notas órfãs')} close={close} dismissOnBackdrop>
    <div className="orphan-notes">
      <p>{t('Estas notas não recebem links de outras notas da biblioteca. As isoladas também não apontam para outras notas.')}</p>
      <div className="preference-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" aria-label={t('Buscar por nome ou caminho')} placeholder={t('Buscar por nome ou caminho')}
          ref={input} value={search} onChange={e => { setSearch(e.target.value); setOffset(0) }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape') { e.preventDefault(); close() }
            if (!visible.length || failure) return
            if (e.key === 'Enter') { e.preventDefault(); open(visible[0].item) }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              list.current?.querySelectorAll('button')[e.key === 'ArrowDown' ? 0 : visible.length - 1]?.focus()
            }
          }} />
      </div>
      <header>
        <label className="pref-check">
          <input type="checkbox" checked={isolatedOnly} onChange={e => { setIsolatedOnly(e.target.checked); setOffset(0) }} />
          {t('Somente notas isoladas')}</label>
        {!failure && result && <span role="status">
          {(term || isolatedOnly) && (t('{0} de', matches.length) + ' ')}{notes.length === 1 ? t('1 nota órfã') : t('{0} notas órfãs', notes.length)}
        </span>}
      </header>
      {failure ? <p role="alert" className="danger">{failure}</p> : !result ? <p role="status">{t('Consultando links…')}</p> : <>
        {!!result.unreadable && <p role="alert">{t('Resultado parcial.')} {result.unreadable === 1
          ? t('Uma nota não pôde ser consultada.') : t('{0} notas não puderam ser consultadas.', result.unreadable)} {t('Pode haver links adicionais.')}</p>}
        {!matches.length ? <p role="status">{notes.length ? t('Nenhuma nota corresponde aos filtros.') : t('Nenhuma nota órfã encontrada.')}</p> :
          <ul key={start} ref={list} aria-label={t('Resultados')} onKeyDown={e => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
            const buttons = Array.from(e.currentTarget.querySelectorAll('button'))
            const index = buttons.findIndex(button => button === document.activeElement)
            e.preventDefault()
            const next = buttons[index + (e.key === 'ArrowDown' ? 1 : -1)]
            if (next) next.focus()
            else if (index === 0 && e.key === 'ArrowUp') input.current?.focus()
          }}>
            {visible.map(({ item, path, name, folder, isolated }) => <li key={item.id}>
              <button type="button" aria-label={t('Abrir nota · {0}', path)} aria-description={isolated ? t('Nota isolada') : undefined}
                title={path} onClick={() => open(item)}>
                <LibraryIcon item={item} />
                <span>{name}<small>{folder || t('Raiz da biblioteca')}</small></span>
                {isolated && <small>{t('Isolada')}</small>}
              </button>
            </li>)}
          </ul>}
        {pageCount > 1 && <footer>
          <button type="button" disabled={!start} onClick={() => setOffset(start - LINK_PAGE_SIZE)}>{t('Anterior')}</button>
          <span>{t('Página')} {1 + start / LINK_PAGE_SIZE} {t('de {0}', pageCount)}</span>
          <button type="button" disabled={start + LINK_PAGE_SIZE >= matches.length}
            onClick={() => setOffset(start + LINK_PAGE_SIZE)}>{t('Próxima')}</button>
        </footer>}
      </>}
    </div>
  </Dialog>
}
