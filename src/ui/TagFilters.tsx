import { t } from '../i18n'
import { useMemo, useState } from 'react'
import type { TagFilter } from '../shared/api'
import { searchable } from '../shared/search-text'
import { tagKey, tagPath, type Tag } from '../shared/tags'
import { TagGlyph } from './TagGlyph'
import { tagOptions } from './TagInput'
import './tag-filters.css'

export const noTagFilter: TagFilter = { ids: [], mode: 'all', descendants: false }

export function TagFilters({ tags, filter, change }: {
  tags: Tag[]; filter: TagFilter; change(filter: TagFilter): void
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(!!filter.ids.length)
  const [limit, setLimit] = useState(40)
  const options = useMemo(() => tagOptions(tags), [tags])
  const search = searchable(tagKey(query))
  const results = options.filter(row => row.folded.includes(search))
  const selected = filter.ids.map(id => tagPath(tags, id) || t('Tag removida'))
  const heading = selected.length ? t('Tags · {0} · {1}', (filter.mode === 'all' ? t('Todas') : t('Qualquer uma')), selected.join(', ')) : t('Filtrar por tags')
  function toggle(id: string, checked: boolean) {
    change({ ...filter, ids: checked ? [...filter.ids, id] : filter.ids.filter(key => key !== id) })
  }
  if (!tags.length && !selected.length) return null
  return <details className="tag-filters" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary title={heading}><TagGlyph />{heading}</summary>
    <div className="tag-filters-tools">
      <input type="search" aria-label={t('Filtrar tags')} placeholder={t('Nome ou caminho')} value={query}
        onChange={e => { setQuery(e.target.value); setLimit(40) }}
        onKeyDown={e => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
          e.preventDefault()
          if (results.length === 1) toggle(results[0].tag.id, !filter.ids.includes(results[0].tag.id))
        }} />
      <select aria-label={t('Combinar tags')} value={filter.mode} onChange={e => change({ ...filter, mode: e.target.value === 'any' ? 'any' : 'all' })}>
        <option value="all">{t('Todas as tags')}</option><option value="any">{t('Qualquer uma das tags')}</option>
      </select>
      <label><input type="checkbox" checked={filter.descendants} onChange={e => change({ ...filter, descendants: e.target.checked })} />{t('Incluir subtags')}</label>
      {!!selected.length && <button type="button" onClick={() => { change(noTagFilter); setQuery('') }}>{t('Limpar tags')}</button>}
    </div>
    <div className="tag-filter-options">
      {results.slice(0, limit).map(({ tag, path }) => <label key={tag.id}>
        <input type="checkbox" checked={filter.ids.includes(tag.id)} onChange={e => toggle(tag.id, e.target.checked)} />
        <TagGlyph style={{ color: tag.color }} />{path}
      </label>)}
      {results.length > limit && <button type="button" onClick={() => setLimit(limit + 40)}>{t('Mostrar mais tags')}</button>}
      {!results.length && <span>{t('Nenhuma tag encontrada.')}</span>}
    </div>
  </details>
}
