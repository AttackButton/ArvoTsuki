import { t } from '../i18n'
import type { Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import { Sigma } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { isAmount, typingMathQuery, type MathQuery } from '../editor/math-entry'
import type { Bindings } from '../editor/shortcut-map'
import { suggestionCycle } from '../editor/suggestion-cycle'
import { MathPreview } from './MathPreview'
import { SuggestionCycle } from './SuggestionCycle'
import { useSuggestionPosition } from './useSuggestionPosition'
import './typing-tags.css'

interface Props {
  editor: Editor
  bindings: Bindings
  enabled: boolean
  links: boolean
  tags: boolean
  insert(from: number, to: number, tex: string, block: boolean): void
}

export function TypingMath({ editor, bindings, enabled, links, tags, insert }: Props) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState<MathQuery>()
  const active = useRef<MathQuery>(undefined)
  const onInsert = useRef(insert)
  onInsert.current = insert
  function show(next?: MathQuery) {
    active.current = next
    setQuery(next)
  }
  function confirm(q: MathQuery) {
    if (editor.isDestroyed || !editor.isEditable || editor.view.composing) return
    show()
    onInsert.current(q.from, q.to, q.tex.trim() ? q.tex : '', q.block)
  }

  useLayoutEffect(() => {
    show()
    if (!enabled) return
    const dom = editor.view.dom
    let input = false
    let dismissed: number | undefined
    const dismiss = () => {
      dismissed = active.current?.from
      show()
    }
    const refresh = () => {
      if (editor.isDestroyed || editor.view.composing || !editor.isEditable) return
      const q = typingMathQuery(editor.state)
      if (q && q.from === dismissed) return
      dismissed = undefined
      show(q && !isAmount(q) ? q : undefined)
    }
    const changed = ({ transaction }: { transaction: Transaction }) => {
      const cycle = suggestionCycle(transaction)
      const typing = input
      input = false
      if (cycle) {
        dismissed = undefined
        show(cycle.math)
      } else if (transaction.docChanged && typing && !transaction.getMeta('paste')) refresh()
      else if (transaction.docChanged || transaction.selectionSet) {
        dismissed = undefined
        show()
      }
    }
    const key = (e: KeyboardEvent) => {
      if (e.target !== dom) return
      input = false
      if (e.defaultPrevented || e.isComposing || editor.view.composing ||
          e.ctrlKey || e.altKey || e.metaKey || !editor.isEditable) return
      input = e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete'
      const q = active.current
      if (!q || e.shiftKey || (e.key !== 'Enter' && e.key !== 'Escape')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.key === 'Escape') dismiss()
      else if (!e.repeat) confirm(q)
    }
    const beforeInput = (e: InputEvent) => {
      if (e.defaultPrevented || !editor.isEditable || e.target !== dom) return
      input = e.inputType === 'insertText' || e.inputType === 'insertCompositionText' || e.inputType.startsWith('delete')
      if (e.inputType !== 'insertText' || !e.data || e.isComposing || !e.cancelable ||
          editor.view.composing || !editor.state.selection.empty) return
      const { state } = editor
      const draft = typingMathQuery(state)
      if (draft && draft.from === dismissed) return
      // A keyboard may send the entire token in a single event. Test its
      // suffix against a temporary transaction without committing the last $.
      if (e.data.endsWith('$')) {
        let q = draft
        if (e.data.length > 1) {
          const tr = state.tr.insertText(e.data.slice(0, -1))
          q = typingMathQuery({ doc: tr.doc, selection: tr.selection, storedMarks: tr.storedMarks, schema: state.schema })
        }
        if (q && q.from <= state.selection.from && q.tex.trim() && (q.block || !/\s$/u.test(q.tex)) && q.block === q.closing &&
            (q.tex.match(/\\+$/)?.[0].length ?? 0) % 2 === 0) {
          e.preventDefault()
          input = false
          confirm({ ...q, to: state.selection.from })
          return
        }
      }
      if (draft && !isAmount(draft)) {
        // TeX can contain *, _, == and backticks. Keep these literal inside
        // an active draft instead of running Markdown formatting rules.
        e.preventDefault()
        editor.view.dispatch(state.tr.insertText(e.data).scrollIntoView())
      }
    }
    const compose = (e: CompositionEvent) => { if (e.target === dom) requestAnimationFrame(refresh) }
    const outside = (e: Event) => {
      if (active.current && e.target !== dom && !panel.current?.contains(e.target as Node)) dismiss()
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
  }, [editor, enabled])

  const style = useSuggestionPosition(editor, query, panel, id)

  if (!query || !enabled) return null
  return <div className="typing-math" style={style} ref={panel} id={id} role="group" aria-label={t('Sugestão de fórmula')}
    onMouseDown={e => e.preventDefault()}>
    <div className="typing-tag-title">
      <strong><Sigma size={16} aria-hidden="true" />{query.block ? t('Fórmula em bloco') : t('Fórmula em linha')}</strong>
    </div>
    {query.tex.trim() ? <div className="typing-math-preview"><MathPreview tex={query.tex} block={query.block} /></div> :
      <small>{t('Digite uma expressão em TeX ou abra o editor.')}</small>}
    <button type="button" onClick={() => confirm(query)}>
      {query.tex.trim() ? t('Inserir fórmula') : t('Editar fórmula…')}
      <kbd>Enter</kbd>
    </button>
    <small>{query.block ? t('Feche com $$') : t('Feche com $')} {t('ou pressione Enter. Esc mantém o texto.')}</small>
    <SuggestionCycle editor={editor} query={query} bindings={bindings} links={links} tags={tags} math />
  </div>
}
