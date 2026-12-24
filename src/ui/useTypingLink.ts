import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { typingLinkQuery, type LinkQuery } from '../editor/link-entry'
import { suggestionCycle } from '../editor/suggestion-cycle'
import { typingMathQuery } from '../editor/math-entry'
import type { LinkChoice } from './LinkPicker'
import { hasChoice, type LinkFields } from './link-search'

export function useTypingLink(editor: Editor, choices: LinkChoice[], scope: LinkFields, explicit: boolean, prose: boolean, disabled: boolean,
  finish: (query: LinkQuery) => boolean, math: boolean) {
  const [query, setQuery] = useState<LinkQuery>()
  const dismissed = useRef<LinkQuery>(undefined)
  const state = useRef({ choices, scope, explicit, prose, finish })
  state.current = { choices, scope, explicit, prose, finish }
  useEffect(() => {
    setQuery(undefined)
    if (disabled || (!explicit && !prose)) return
    let input = false, closing = false
    const dom = editor.view.dom
    const arm = (event: InputEvent) => {
      if (event.target !== dom) return
      input = true
      closing = event.inputType.startsWith('insert') && !!event.data?.endsWith(']')
    }
    const key = (event: KeyboardEvent) => {
      if (event.target !== dom) return
      input = event.key === 'Backspace' || event.key === 'Delete' ||
        (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.length === 1)
      closing = input && event.key === ']'
    }
    const refresh = () => {
      if (editor.isDestroyed || !editor.isEditable || editor.view.composing) return
      if (math && typingMathQuery(editor.state)) { setQuery(undefined); return }
      const latest = state.current
      const next = typingLinkQuery(editor.state, latest.explicit, latest.prose, term => hasChoice(latest.choices, term, latest.scope))
      if (dismissed.current && next?.from === dismissed.current.from && next.explicit === dismissed.current.explicit) return
      dismissed.current = undefined
      if (next?.closed && (!closing || latest.finish(next))) setQuery(undefined)
      else setQuery(next)
      closing = false
    }
    const changed = ({ transaction }: { transaction: import('@tiptap/pm/state').Transaction }) => {
      const cycle = suggestionCycle(transaction)
      if (cycle) {
        input = closing = false
        dismissed.current = undefined
        setQuery(cycle.link)
      } else if (transaction.docChanged && input) { input = false; refresh() }
      else if (transaction.selectionSet) { dismissed.current = undefined; setQuery(undefined) }
    }
    const composition = (event: CompositionEvent) => { if (event.target === dom) requestAnimationFrame(refresh) }
    editor.on('transaction', changed)
    dom.addEventListener('beforeinput', arm, true)
    dom.addEventListener('keydown', key, true)
    dom.addEventListener('compositionend', composition)
    return () => {
      editor.off('transaction', changed)
      dom.removeEventListener('beforeinput', arm, true)
      dom.removeEventListener('keydown', key, true)
      dom.removeEventListener('compositionend', composition)
    }
  }, [editor, explicit, prose, disabled, math])
  return { query, dismiss() { dismissed.current = query; setQuery(undefined) } }
}
