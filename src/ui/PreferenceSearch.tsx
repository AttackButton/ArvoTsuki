import { t } from '../i18n'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Search, X } from 'lucide-react'
import { searchable } from '../shared/search-text'
import { Tool } from './Controls'
import './preference-search.css'

// Keep compound controls together, including their inputs, headers and reset buttons.
const fieldSelector = 'label, table, .reading-slider, .page-width-options, .plugin-card, [data-preference-field]'
const groupSelector = 'details, fieldset'
const headingSelector = ':scope > summary, :scope > legend'

function descriptions(field: HTMLElement) {
  const notes = new Set<HTMLElement>()
  for (const control of field.querySelectorAll('[aria-describedby]')) {
    for (const id of control.getAttribute('aria-describedby')!.split(/\s+/)) {
      const note = field.ownerDocument.getElementById(id)
      if (note) notes.add(note)
    }
  }
  return [...notes]
}

function fieldText(field: HTMLElement) {
  return [field.textContent, field.dataset.preferenceKeywords,
    ...Array.from(field.querySelectorAll('[aria-label]'), control => control.getAttribute('aria-label'))].join(' ')
}

/** Read the labels, groups and hints from the actual form, including closed sections. */
function filterPreferences(root: HTMLElement, words: string[]) {
  const shown = new Set<HTMLElement>()
  const parents = new Set<HTMLElement>()
  const fields = [...root.querySelectorAll<HTMLElement>(fieldSelector)]
    .filter(field => !field.parentElement?.closest(fieldSelector))
  let matches = 0

  function reveal(field: HTMLElement) {
    for (let node: HTMLElement | null = field; node && node !== root; node = node.parentElement) {
      shown.add(node)
    }
    for (const note of descriptions(field)) shown.add(note)
  }

  for (const field of fields) {
    const headings: HTMLElement[] = []
    const dependencies: HTMLElement[] = []
    for (let node: HTMLElement | null = field; node && node !== root; node = node.parentElement) {
      if (node.matches(groupSelector)) {
        const heading = node.querySelector<HTMLElement>(headingSelector)
        if (heading) headings.push(heading)
      }
      if (node.dataset.preferenceParent) {
        const parent = root.ownerDocument.getElementById(node.dataset.preferenceParent)?.closest('label')
        if (parent && root.contains(parent)) dependencies.push(parent)
      }
    }
    const text = searchable([field, ...headings, ...dependencies, ...descriptions(field)].map(fieldText).join(' '))
    if (!words.every(word => text.includes(word))) continue
    matches++
    reveal(field)
    for (const group of field.querySelectorAll<HTMLElement>(groupSelector)) shown.add(group)
    for (const parent of dependencies) {
      reveal(parent)
      parents.add(parent)
    }
  }

  const groups = [...root.querySelectorAll<HTMLElement>(groupSelector)]
  for (const group of groups) {
    const heading = group.querySelector<HTMLElement>(headingSelector)
    if (heading && shown.has(group)) parents.add(heading)
  }
  const context = [...root.querySelectorAll<HTMLElement>('[data-preference-context]')]
  for (const item of context) {
    const group = item.closest<HTMLElement>(groupSelector)
    if (group && shown.has(group)) shown.add(item)
  }
  const notes = root.querySelectorAll<HTMLElement>('.pref-note')
  const hidden = [...fields, ...groups, ...notes, ...context].filter(node => !shown.has(node))
  const sections = groups.filter((node): node is HTMLDetailsElement => node instanceof HTMLDetailsElement)
    .map(section => ({ section, wasOpen: section.open }))
  for (const node of hidden) node.setAttribute('data-preference-filtered', '')
  for (const node of parents) node.classList.add('preference-search-parent')
  for (const { section } of sections) if (shown.has(section)) section.open = true
  return { matches, restore() {
    for (const node of hidden) node.removeAttribute('data-preference-filtered')
    for (const node of parents) node.classList.remove('preference-search-parent')
    for (const { section, wasOpen } of sections) section.open = wasOpen
  } }
}

export function PreferenceSearch({ children, initialQuery = '' }: { children: ReactNode; initialQuery?: string }) {
  const [query, setQuery] = useState(initialQuery)
  const [empty, setEmpty] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const words = searchable(query).split(/\s+/).filter(Boolean)
    if (!words.length) {
      setEmpty(false)
      return
    }
    const filtered = filterPreferences(results.current!, words)
    setEmpty(filtered.matches === 0)
    return filtered.restore
  }, [query, children])
  useLayoutEffect(() => { results.current!.scrollTop = 0 }, [query])

  function clear() {
    setQuery('')
    input.current?.focus()
  }
  return <>
    <div className="preference-search">
      <Search size={16} aria-hidden="true" />
      <input ref={input} type="search" aria-label={t('Pesquisar configurações')} placeholder={t('Pesquisar configurações')}
        aria-controls="preference-results" value={query} onChange={event => setQuery(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') event.preventDefault()
          if (event.key === 'Escape' && query) {
            event.preventDefault()
            event.stopPropagation()
            clear()
          }
        }} />
      {query && <Tool label={t('Limpar pesquisa')} onClick={clear}><X /></Tool>}
    </div>
    <div className="preference-results" id="preference-results" ref={results}>{children}</div>
    {empty && <p className="preference-search-empty" role="status">{t('Nenhuma configuração encontrada.')}</p>}
  </>
}
