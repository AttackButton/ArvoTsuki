import { t } from '../i18n'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { ArrowLeftRight } from 'lucide-react'
import { useLayoutEffect, useState } from 'react'
import { keyboardAction, shortcutLabel, type Bindings } from '../editor/shortcut-map'
import { cycleSuggestion, suggestionMode, type SuggestionMode, type SuggestionQuery } from '../editor/suggestion-cycle'

interface Props {
  editor: Editor
  query: SuggestionQuery
  bindings: Bindings
  links: boolean
  tags: boolean
  math: boolean
}

const modes: SuggestionMode[] = ['link', 'tag', 'math']
const labels = { link: t('Mudar para link'), tag: t('Mudar para tag'), math: t('Mudar para fórmula') }

export function SuggestionCycle({ editor, query, bindings, links, tags, math }: Props) {
  const [failed, setFailed] = useState<SuggestionQuery>()
  const shortcut = shortcutLabel('cycleSuggestion', bindings)
  const available = { link: links, tag: tags, math }
  const index = modes.indexOf(suggestionMode(query))
  const targets = [...modes.slice(index + 1), ...modes.slice(0, index)].filter(mode => available[mode])
  const change = (options: SuggestionMode[]) => {
    if (editor.isDestroyed || !editor.isEditable || editor.view.composing) return
    for (const target of options) {
      const tr = cycleSuggestion(editor.state, query, target)
      if (!tr) continue
      editor.view.dispatch(tr)
      editor.view.dispatch(closeHistory(editor.state.tr))
      editor.view.focus()
      return
    }
    setFailed(query)
  }
  useLayoutEffect(() => {
    if (!shortcut || !targets.length) return
    const dom = editor.view.dom
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.target !== dom || editor.view.composing ||
          keyboardAction(event, bindings) !== 'cycleSuggestion') return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!event.repeat) change(targets)
    }
    dom.addEventListener('keydown', key, true)
    return () => dom.removeEventListener('keydown', key, true)
  }, [editor, query, bindings, shortcut, links, tags, math])
  if (!targets.length) return null
  return <div className="suggestion-cycle">
    {targets.map((target, i) => <button type="button" key={target} onMouseDown={e => e.preventDefault()}
      onClick={() => change([target])} aria-label={labels[target]}>
      <ArrowLeftRight size={14} aria-hidden="true" />{labels[target]}
      {!i && shortcut && <kbd>{shortcut}</kbd>}
    </button>)}
    {failed === query && <small role="alert">{t('A troca mudaria parte do texto. Confira os delimitadores e o início do trecho.')}</small>}
  </div>
}
