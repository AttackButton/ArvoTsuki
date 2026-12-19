import { getLanguage, t } from '../i18n'
import { useEffect, useMemo, useState } from 'react'
import { FileText, Folder, Heading } from 'lucide-react'
import type { TreeItem } from '../shared/api'
import type { Tag } from '../shared/tags'
import { headerOptions, type HeaderIndex, type HeaderValue } from '../shared/header-index'
import { TagGlyph } from './TagGlyph'
import { indexLinkTags, linkQuery, matchedChoices, type LinkFields, type LinkTag } from './link-search'
import { searchable } from '../shared/search-text'
import { namesakeLabels } from '../shared/tree'
import { notebookLink, noteLink } from '../shared/note-link'
import { itemPathLabel } from './Library'
import { listPageHeadings, type HeadingTarget } from './heading-links'
import type { PageEditContext } from './page-edit'

export interface LinkChoice {
  key: string
  item: TreeItem
  name: string
  path: string
  names: string[]
  tags: LinkTag[]
  headers?: HeaderValue[]
  matchedHeaders?: HeaderValue[]
  matchedTags?: LinkTag[]
  heading?: HeadingTarget
}

export function useLinkChoices(items: TreeItem[], aliases: Record<string, string[]>, tags: Tag[], headers?: HeaderIndex) {
  const byPage = useMemo(() => indexLinkTags(tags), [tags])
  return useMemo(() => {
    const byId = new Map(items.map(item => [item.id, item]))
    const labels = namesakeLabels(items)
    return items.map((item): LinkChoice => ({
      item, key: item.id, name: item.name, path: itemPathLabel(item, byId, labels, ' › '),
      tags: byPage.get(item.id) ?? [],
      headers: headers?.get(item.id),
      names: [item.name, ...(aliases[item.id] ?? [])].map(searchable),
    })).sort((a, b) => a.path.localeCompare(b.path, getLanguage(), { numeric: true }))
  }, [items, aliases, byPage, headers])
}

export function useLinkScope(choices: LinkChoice[], headers?: HeaderIndex) {
  const [value, setScope] = useState<Omit<LinkFields, 'options'>>({ name: true, tags: true })
  const hasTags = useMemo(() => choices.some(choice => choice.tags.length > 0), [choices])
  const options = useMemo(() => headers ? headerOptions(headers) : [], [headers])
  const scope = useMemo<LinkFields>(() => {
    const tags = hasTags && value.tags
    const headerKey = options.length && (!value.headerKey || options.some(entry => entry.key === value.headerKey))
      ? value.headerKey : undefined
    return { name: value.name || (!tags && headerKey === undefined), tags, headerKey, options }
  }, [value, hasTags, options])
  return { scope, setScope, hasTags }
}

export type ScopeOptions = Omit<ReturnType<typeof useLinkScope>, 'setScope'> & { setScope: (value: LinkFields) => void }

export function LinkScopes({ scope, setScope, hasTags, explicitHeaders, refocus }:
  ScopeOptions & { explicitHeaders?: boolean; refocus?: () => void }) {
  const { name, tags, options, headerKey } = scope
  if (!hasTags && !options.length) return null
  const header = headerKey !== undefined
  return <div className="link-search-fields" role="group" aria-label={t('Pesquisar por')}
    onMouseDown={e => { if (!(e.target instanceof HTMLSelectElement)) e.preventDefault() }}>
    <span>{t('Buscar por')}</span>
    <label title={t('Incluir nomes e aliases')}><input type="checkbox" checked={name}
      disabled={!tags && !header} onChange={e => setScope({ ...scope, name: e.target.checked })} />{t('Nome')}</label>
    {hasTags && <label title={t('Incluir tags e seus caminhos')}><input type="checkbox" checked={tags}
      disabled={!name && !header} onChange={e => setScope({ ...scope, tags: e.target.checked })} />{t('Tags')}</label>}
    {!!options.length && <label title={explicitHeaders ? t('O campo foi indicado na busca.') : t('Incluir campos e valores do cabeçalho. Exemplo: Autor: Machado')}>
      <input type="checkbox" checked={header || !!explicitHeaders}
        disabled={explicitHeaders || (!name && !tags)}
        onChange={e => setScope({ ...scope, headerKey: e.target.checked ? '' : undefined })} />{t('Cabeçalho')}</label>}
    {header && !explicitHeaders && <select aria-label={t('Campo do cabeçalho')} value={headerKey} onChange={e => {
      setScope({ ...scope, headerKey: e.target.value })
      refocus?.()
    }}>
      <option value="">{t('Todos os campos')}</option>
      {options.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
    </select>}
    {name && tags && !options.length && <span title={t('Use um espaço antes de cada #tag para combinar os filtros')}>{t('Nome #tag')}</span>}
  </div>
}

export function matchDescription({ matchedTags, matchedHeaders }: LinkChoice) {
  return [...(matchedTags ?? []).map(tag => tag.path), ...(matchedHeaders ?? []).map(headerLabel)].join(' · ') || undefined
}

function headerLabel({ label, value }: HeaderValue) { return label + ' · ' + (value || t('Sem valor')) }

export function LinkMatches({ choice }: { choice: LinkChoice }) {
  const { matchedTags, matchedHeaders } = choice
  const fields = matchedHeaders?.map(headerLabel).join('  ·  ')
  return <>
    {!!matchedTags?.length && <small className="link-search-tags" title={matchedTags.map(tag => tag.path).join(' · ')}>
      {matchedTags.map(tag => <span key={tag.path}><TagGlyph style={{ color: tag.color }} />{tag.path}</span>)}
    </small>}
    {fields && <small className="link-search-header" title={fields}>{fields}</small>}
  </>
}

export function useMatches(choices: LinkChoice[], query: string, pageId: string, context: PageEditContext, scope: LinkFields) {
  const search = useMemo(() => linkQuery(query, scope), [query, scope])
  const pageName = search.heading?.page
  const [loaded, setLoaded] = useState<{ pages: LinkChoice[]; headings: LinkChoice[]; error?: string }>()
  const pages = useMemo(() => pageName === undefined ? [] : choices.filter(choice =>
    choice.item.kind === 'page' && (pageName ? choice.names.includes(pageName) : choice.item.id === pageId)),
  [pageName, choices, pageId])
  useEffect(() => {
    if (!pages.length) return
    let alive = true
    Promise.all(pages.map(async choice => (await listPageHeadings(context, choice.item)).map(heading => ({
      ...choice, heading, key: choice.key + '#' + (heading.anchorId ?? heading.pos), name: heading.label,
      path: choice.path + ' › ' + heading.path + ' · ' + heading.ordinal, names: [searchable(heading.label)],
    })))).then(groups => { if (alive) setLoaded({ pages, headings: groups.flat() }) })
      .catch((error: Error) => { if (alive) setLoaded({ pages, headings: [], error: error.message }) })
    return () => { alive = false }
  }, [pages, context])
  const loading = pages.length > 0 && loaded?.pages !== pages
  const rows = useMemo(() => {
    if (loading) return []
    const notes = matchedChoices(choices, search)
    if (!search.heading || loaded?.pages !== pages) return notes
    const headings = matchedChoices(loaded.headings, linkQuery(search.heading.term, 'name', false))
    return [...headings, ...notes]
  }, [choices, search, loaded, pages, loading])
  return { rows, loading, explicitHeaders: search.explicitHeaders, error: loaded?.pages === pages ? loaded.error : undefined }
}

export function itemHref(item: TreeItem) { return item.kind === 'notebook' ? notebookLink(item.id) : noteLink(item.id) }

export function LinkRows({ rows, marked, highlight, toggle, choose, keepFocus }: {
  keepFocus?: boolean; rows: LinkChoice[]; marked: LinkChoice[]; highlight: number; toggle: (choice: LinkChoice) => void; choose: (choice: LinkChoice) => void
}) {
  const selected = new Set(marked.map(choice => choice.key))
  return <ul className="link-picker-rows" aria-label={t('Destinos da biblioteca')}>
    {rows.map((choice, index) => {
      const Icon = choice.heading ? Heading : choice.item.kind === 'notebook' ? Folder : FileText
      const kind = choice.heading ? t('Título') : choice.item.kind === 'notebook' ? t('Caderno') : t('Nota')
      return <li key={choice.key} onMouseDown={e => { if (keepFocus) e.preventDefault() }} className={index === highlight ? 'highlighted' : undefined}>
        <input type="checkbox" aria-label={t('Marcar {0}', choice.path)} checked={selected.has(choice.key)}
          onChange={() => toggle(choice)} />
        <button type="button" onClick={() => choose(choice)} aria-label={kind + ' · ' + choice.path}
          aria-description={matchDescription(choice)}>
          <Icon aria-hidden="true" size={16}/><span>{choice.name}<small>{choice.path}</small>
            <LinkMatches choice={choice} /></span>
        </button>
      </li>
    })}
  </ul>
}
