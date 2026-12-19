import { t } from '../i18n'
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import type { Editor } from '@tiptap/core'
import { createLucideIcon } from 'lucide-react'
import { footnotesIn, returnToFootnote, type Footnote } from '../editor/footnotes'
import { anchorAt, type Anchor } from './Controls'
import './footnotes.css'

export const FootnoteIcon = createLucideIcon({
  name: 'footnote', size: 24,
  node: [
    ['path', { d: 'M3.5 16 8 5.5 12.5 16M5.2 12h5.6', key: 'letter' }],
    ['path', { d: 'm16 5 3-2v7m-3 0h5', key: 'reference' }],
    ['path', { d: 'M3 21h18', key: 'footer' }],
  ],
})

export function FootnoteSection({ editor, menu }: { editor: Editor; menu?: (id: string, at: Anchor) => void }) {
  const subscribe = useCallback((refresh: () => void) => {
    editor.on('transaction', refresh)
    return () => { editor.off('transaction', refresh) }
  }, [editor])
  const entries = useSyncExternalStore(subscribe, () => footnotesIn(editor.state))
  const labels = useRef(new Map<string, HTMLButtonElement>())
  const origin = useRef<{ id: string; occurrence: number } | null>(null)
  useEffect(() => {
    const dom = editor.view.dom
    function interact(event: Event) {
      const marker = event.target instanceof Element && event.target.closest<HTMLElement>('[data-footnote-number]')
      const id = marker && marker.dataset.footnoteId
      if (!id || !marker) return
      if (event instanceof KeyboardEvent && !['Enter', ' ', 'ContextMenu'].includes(event.key) &&
        !(event.key === 'F10' && event.shiftKey)) return
      if (event instanceof MouseEvent && event.type !== 'contextmenu' && event.button !== 0) return
      const showMenu = event.type === 'contextmenu' || (event instanceof KeyboardEvent && ['F10', 'ContextMenu'].includes(event.key))
      if (showMenu && !menu) return
      event.preventDefault()
      event.stopPropagation()
      if (event.type === 'mousedown') return
      if (showMenu) {
        menu?.(id, event instanceof MouseEvent ? { x: event.clientX, y: event.clientY } : anchorAt(marker))
        return
      }
      const entry = footnotesIn(editor.state).find(item => item.id === id)
      if (!entry) return
      origin.current = { id, occurrence: entry.positions.findIndex(pos => editor.view.nodeDOM(pos) === marker) }
      const label = labels.current.get(id)
      label?.focus({ preventScroll: true })
      label?.scrollIntoView({ block: 'nearest' })
    }
    const events = ['mousedown', 'click', 'keydown', 'contextmenu']
    for (const type of events) dom.addEventListener(type, interact, true)
    return () => { for (const type of events) dom.removeEventListener(type, interact, true) }
  }, [editor, menu])
  function goBack(entry: Footnote) {
    const index = origin.current?.id === entry.id ? origin.current.occurrence : 0
    returnToFootnote(editor.view, entry.positions[index] ?? entry.positions[0])
  }
  if (!entries.length) return null
  return <section className="page-footnotes" aria-label={t('Notas de rodapé')}>
    <h2>{t('Notas de rodapé')}</h2>
    <ol>{entries.map(entry => <li key={entry.id} onContextMenu={event => {
      if (!menu) return
      event.preventDefault()
      menu(entry.id, { x: event.clientX, y: event.clientY })
    }}>
      <button type="button" aria-label={t('Voltar à referência') + ' ' + entry.number}
        ref={el => { if (el) labels.current.set(entry.id, el); else labels.current.delete(entry.id) }}
        onKeyDown={event => {
          if (menu && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
            event.preventDefault(); menu(entry.id, anchorAt(event.currentTarget))
          }
        }}
        onClick={() => goBack(entry)}>{entry.number}.</button>
      <span>{entry.text}</span>
    </li>)}</ol>
  </section>
}
