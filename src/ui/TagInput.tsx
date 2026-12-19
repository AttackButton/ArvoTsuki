import { getLanguage, t } from '../i18n'
import { useId, useMemo, useRef, useState } from 'react'
import { CornerDownRight } from 'lucide-react'
import { searchable } from '../shared/search-text'
import { MAX_TAG_DEPTH, tagKey, tagPath, type Tag } from '../shared/tags'
import { TagGlyph } from './TagGlyph'
import './tag-input.css'

const order = new Intl.Collator(getLanguage(), { sensitivity: 'base', numeric: true })

export function tagOptions(tags: Tag[]) {
  return tags.map(tag => {
    const path = tagPath(tags, tag.id)
    return { tag, path, folded: searchable(path), label: searchable(tag.name) }
  }).sort((a, b) => order.compare(a.path, b.path))
}

export function tagSuggestions(options: ReturnType<typeof tagOptions>, term: string, allowExisting = true) {
  // Match each typed level separately, so "est/dir" also finds "Estudos/Direito".
  const parts = term.split('/')
  const rank = (row: typeof options[number]) => {
    if (row.folded === term) return 0
    if (row.label.startsWith(term)) return 1
    if (row.folded.startsWith(term)) return 2
    if (row.folded.includes(term)) return 3
    const levels = row.folded.split('/')
    return parts.length > 1 && parts.every((part, index) => levels[index]?.startsWith(part)) ? 4 : 5
  }
  return options.filter(row => (allowExisting || row.path.split('/').length < MAX_TAG_DEPTH) && rank(row) < 5)
    .sort((a, b) => rank(a) - rank(b) || b.tag.pageIds.length - a.tag.pageIds.length).slice(0, 8)
}

export function TagInput({ tags, value, change, choose, label, allowExisting = true, busy = false }: {
  tags: Tag[]; value: string; change: (value: string) => void
  choose: (path: string) => void; label: string; allowExisting?: boolean; busy?: boolean
}) {
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const [active, setActive] = useState(-1)
  const [expanded, setExpanded] = useState(false)
  const options = useMemo(() => tagOptions(tags), [tags])
  const term = searchable(tagKey(value))
  const suggestions = useMemo(() => tagSuggestions(options, term, allowExisting), [options, term, allowExisting])
  const visible = expanded && !!suggestions.length
  const selected = visible ? suggestions[active] : undefined
  function complete(path: string) {
    if (busy) return
    change(path + '/')
    setActive(-1)
    field.current?.focus()
  }
  function select(path: string) {
    if (busy) return
    if (allowExisting) { setActive(-1); choose(path) }
    else complete(path)
  }
  return <div className="tag-input">
    <label htmlFor={id}>{label}</label>
    <input id={id} ref={field} type="text" role="combobox" autoComplete="off" spellCheck={false} readOnly={busy}
      placeholder={t('Ex. Estudos/Direito/Civil')} value={value}
      aria-expanded={visible} aria-autocomplete="list" aria-describedby={id + '-hint'}
      aria-controls={visible ? id + '-list' : undefined}
      aria-activedescendant={selected ? id + '-' + active : undefined}
      onFocus={() => setExpanded(true)} onBlur={() => setActive(-1)}
      onChange={e => { setActive(-1); setExpanded(true); change(e.target.value) }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return
        if (suggestions.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          e.preventDefault()
          const n = suggestions.length
          const next = e.key === 'ArrowDown' ? (active + 1) % n : (active < 0 ? n - 1 : (active + n - 1) % n)
          setActive(next)
          setExpanded(true)
          requestAnimationFrame(() => document.getElementById(id + '-' + next)?.scrollIntoView({ block: 'nearest' }))
        } else if (selected && e.key === 'Enter') {
          e.preventDefault()
          select(selected.path)
        } else if (selected && e.key === 'ArrowRight' && selected.path.split('/').length < MAX_TAG_DEPTH) {
          e.preventDefault()
          complete(selected.path)
        } else if (visible && e.key === 'Escape') {
          e.preventDefault()
          setExpanded(false)
          setActive(-1)
        }
      }} />
    <small id={id + '-hint'}>{t('Use / para separar até {0} níveis. ↑ e ↓ escolhem uma sugestão. → inicia uma subtag.', MAX_TAG_DEPTH)}</small>
    {visible && <div role="listbox" id={id + '-list'} aria-label={t('Sugestões de tags')} className="tag-suggestions">
      {suggestions.map(({ tag, path }, i) => <div key={tag.id} role="option" id={id + '-' + i}
        aria-selected={active === i} aria-label={path} onMouseDown={e => e.preventDefault()}
        onClick={() => select(path)}>
        <TagGlyph style={{ color: tag.color }} />
        <span>{path}</span>
        {allowExisting && path.split('/').length < MAX_TAG_DEPTH &&
          <button type="button" tabIndex={-1} title={t('Criar subtag em {0}', path)} aria-label={t('Criar subtag em {0}', path)}
            onClick={e => { e.stopPropagation(); complete(path) }}><CornerDownRight size={14} /></button>}
      </div>)}
    </div>}
  </div>
}
