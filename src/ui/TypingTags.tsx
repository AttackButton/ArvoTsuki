import { t } from '../i18n'
import type { Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { finishTypedTag, typingTagQuery, type ResolvedTag, type TypingTag } from '../editor/tag-entry'
import { suggestionCycle } from '../editor/suggestion-cycle'
import { typingMathQuery } from '../editor/math-entry'
import type { Preferences } from '../shared/api'
import { tagKey, tagParts, type Tag } from '../shared/tags'
import { searchable } from '../shared/search-text'
import { tagOptions, tagSuggestions } from './TagInput'
import { TagGlyph } from './TagGlyph'
import { SuggestionCycle } from './SuggestionCycle'
import { useSuggestionPosition } from './useSuggestionPosition'
import './typing-tags.css'

interface Props {
  editor: Editor
  tags: Tag[]
  pageId: string
  prefs: Preferences
  ensure(path: string, pageId?: string): Promise<ResolvedTag>
  notify(error: unknown): void
}

export function TypingTags({ editor, tags, pageId, prefs, ensure, notify }: Props) {
  const mode = prefs.typedTags
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState<TypingTag>()
  const [index, setIndex] = useState(-1)
  const [headerOnly, setHeaderOnly] = useState(mode === 'header')
  const options = useMemo(() => tagOptions(tags), [tags])
  const matches = query ? tagSuggestions(options, searchable(tagKey(query.path))).slice(0, 6) : []
  const exact = matches.find(row => tagKey(row.path) === tagKey(query!.path))
  const rows: { path: string; tag?: Tag }[] = [...matches]
  if (query?.complete && !exact) rows.push({ path: tagParts(query.path).join('/') })
  const active = index >= 0 ? rows[index] : undefined
  const latest = useRef({ rows, index, headerOnly, query })
  latest.current = { rows, index, headerOnly, query }
  function choose(q: TypingTag, path: string, hasSpace = false) {
    const manual = latest.current.headerOnly
    setQuery(undefined)
    void finishTypedTag(editor, q, manual, () => ensure(path, manual ? pageId : undefined), hasSpace).catch(notify)
  }

  useLayoutEffect(() => {
    if (mode === 'off') return
    const dom = editor.view.dom
    let input = false
    let dismissed: number | undefined
    const dismiss = () => {
      dismissed = latest.current.query?.from
      setQuery(undefined)
    }
    const refresh = () => {
      if (editor.isDestroyed || editor.view.composing || !editor.isEditable) return
      if (prefs.enableMath && typingMathQuery(editor.state)) { setQuery(undefined); return }
      const q = typingTagQuery(editor.state)
      if (q && q.from === dismissed) return
      if (!q) {
        // IMEs and virtual keyboards can commit the token and space in one input.
        const previous = typingTagQuery(editor.state, true)
        if (previous?.complete && previous.from !== dismissed) {
          input = false
          queueMicrotask(() => choose(previous, previous.path, true))
        }
      }
      dismissed = undefined
      if (!latest.current.query || latest.current.query.from !== q?.from) setHeaderOnly(mode === 'header')
      setIndex(-1)
      setQuery(q)
    }
    const changed = ({ transaction }: { transaction: Transaction }) => {
      const cycle = suggestionCycle(transaction)
      if (cycle) {
        input = false
        dismissed = undefined
        setIndex(-1)
        if (cycle.tag && !cycle.returning) setHeaderOnly(mode === 'header')
        setQuery(cycle.tag)
      } else if (transaction.getMeta('typedTag')) {
        // A previous tag can finish saving while the next one is being typed.
        if (latest.current.query) setQuery(typingTagQuery(editor.state))
      } else if (transaction.docChanged && input && !transaction.getMeta('paste')) {
        input = false
        refresh()
      } else if (transaction.selectionSet || transaction.docChanged) {
        input = false
        dismissed = undefined
        setQuery(undefined)
      }
    }
    const beforeInput = (e: InputEvent) => {
      if (e.target !== dom) return
      input = e.inputType === 'insertText' || e.inputType === 'insertCompositionText' || e.inputType.startsWith('delete')
    }
    const key = (e: KeyboardEvent) => {
      if (e.target !== dom) return
      input = false
      if (e.isComposing || editor.view.composing || e.ctrlKey || e.altKey || e.metaKey || !editor.isEditable) return
      input = e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete'
      const { query: q, index, rows } = latest.current
      if (!q || e.shiftKey) return
      const stop = () => { input = false; e.preventDefault(); e.stopImmediatePropagation() }
      if (e.key === 'Escape') { stop(); dismiss(); return }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!rows.length) return
        stop()
        setIndex(index < 0 ? (e.key === 'ArrowDown' ? 0 : rows.length - 1)
          : (index + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
        return
      }
      if (e.key !== ' ' && e.key !== 'Tab' && e.key !== 'Enter') return
      if (e.key === ' ' && q.quoted && !q.closed) return
      const chosen = rows[index]?.path ?? (q.complete ? q.path : undefined)
      if (!chosen) return
      stop()
      choose(q, chosen)
    }
    const compose = (e: CompositionEvent) => { if (e.target === dom) requestAnimationFrame(refresh) }
    const outside = (e: Event) => {
      if (latest.current.query && e.target !== dom && !panel.current?.contains(e.target as Node)) dismiss()
    }
    editor.on('transaction', changed)
    dom.addEventListener('keydown', key, true)
    dom.addEventListener('beforeinput', beforeInput, true)
    dom.addEventListener('compositionend', compose)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    return () => {
      editor.off('transaction', changed)
      dom.removeEventListener('keydown', key, true)
      dom.removeEventListener('beforeinput', beforeInput, true)
      dom.removeEventListener('compositionend', compose)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [editor, pageId, mode, ensure, notify, prefs.enableMath])

  const style = useSuggestionPosition(editor, query, panel, id, active && id + '-' + index)

  if (!query) return null
  const help = query.quoted && !query.closed ? t('Feche as aspas para terminar o nome.')
    : !query.path ? t('Digite #tag ou #"tag com espaços".') :
    query.path.endsWith('/') ? t('Digite o nome da subtag.') :
    !query.complete ? t('Confira o nome e os níveis da tag ou escolha uma sugestão.') :
    t('Espaço, Enter ou Tab confirma. Esc mantém o texto.')
  return <div className="typing-tags" style={style} ref={panel} onMouseDown={e => e.preventDefault()}>
    <div className="typing-tag-title">
      <strong><TagGlyph /> {t('Tags')}</strong>
      <label><input type="checkbox" checked={headerOnly} onChange={e => setHeaderOnly(e.target.checked)} />{t('Só no cabeçalho')}</label>
    </div>
    <div role="listbox" id={id} aria-label={t('Sugestões de tags')}>
      {rows.map(({ tag, path }, i) =>
        <button type="button" key={tag?.id ?? 'create'} id={id + '-' + i} role="option" aria-selected={i === index}
          onClick={() => choose(query, path)}>{tag ? <TagGlyph style={{ color: tag.color }} /> : <Plus size={16} />}
          <span>{tag ? path : t('Criar “{0}”', path)}</span>
        </button>)}
    </div>
    <small>{help}</small>
    <SuggestionCycle editor={editor} query={query} bindings={prefs.shortcuts}
      links={prefs.linkSuggestionsExplicit} tags math={prefs.enableMath} />
  </div>
}
