import type { Editor } from '@tiptap/core'
import { t } from '../i18n'
import { searchMatches } from '../shared/search-text'
import { pdfButton } from './pdf-icon'
import { clearSearchMatches, editorMatches, showSearchMatches, type SearchMatch } from './search'
import './markdown-search.css'

export interface MarkdownSearchTarget {
  selection(): string
  find(term: string): number
  show(index: number, jump: boolean): void
  clear(): void
  focus(): void
}

export function visualSearch(editor: Editor): MarkdownSearchTarget {
  let hits: SearchMatch[] = []
  return {
    selection() {
      const { from, to, empty, $from, $to } = editor.state.selection
      return !empty && to - from <= 256 && $from.sameParent($to)
        ? editor.state.doc.textBetween(from, to, '\n', ' ') : ''
    },
    find(term) {
      hits = editorMatches(editor.state.doc, term)
      return hits.length
    },
    show(index, jump) {
      showSearchMatches(editor, hits, index, false)
      if (jump) editor.view.dom.querySelector('.search-hit-current')?.scrollIntoView({ block: 'center', inline: 'nearest' })
    },
    clear() { hits = []; clearSearchMatches(editor) },
    focus() { editor.view.dom.focus({ preventScroll: true }) },
  }
}

// Keep the native textarea and its undo stack intact. A noninteractive copy
// under the source pane supplies the rectangles for all visible matches.
export function sourceSearch(field: HTMLTextAreaElement, mirror: HTMLElement): MarkdownSearchTarget {
  return {
    selection() {
      const { selectionStart: from, selectionEnd: to } = field
      return to - from <= 256 ? field.value.slice(from, to) : ''
    },
    find(term) {
      const text = field.value
      const content = document.createDocumentFragment()
      let start = 0
      for (const { from, to } of searchMatches(text, term)) {
        content.append(text.slice(start, from))
        const span = content.appendChild(document.createElement('span'))
        span.className = 'search-hit'
        span.textContent = text.slice(from, to)
        start = to
      }
      content.append(text.slice(start), '\u200b')
      mirror.replaceChildren(content)
      mirror.hidden = !mirror.childElementCount
      mirror.scrollTop = field.scrollTop
      mirror.scrollLeft = field.scrollLeft
      return mirror.childElementCount
    },
    show(index, jump) {
      mirror.querySelector('.search-hit-current')?.classList.remove('search-hit-current')
      const active = mirror.children.item(index) as HTMLElement | null
      active?.classList.add('search-hit-current')
      if (jump && active) {
        field.scrollTop = active.offsetTop - (field.clientHeight - active.offsetHeight) / 2
        mirror.scrollTop = field.scrollTop
      }
    },
    clear() { mirror.hidden = true; mirror.replaceChildren() },
    focus() { field.focus({ preventScroll: true }) },
  }
}

export function markdownSearch(target: () => MarkdownSearchTarget, toggle?: () => void) {
  const label = t('Buscar neste Markdown')
  const button = pdfButton('Search', label, () => panel.hidden ? open() : close())
  button.title += ' (Ctrl+F)'
  button.className = 'markdown-search-toggle'
  button.setAttribute('aria-expanded', 'false')
  const panel = document.createElement('div')
  panel.className = 'markdown-search'
  panel.hidden = true
  const input = panel.appendChild(document.createElement('input'))
  input.type = 'search'
  input.placeholder = label
  input.setAttribute('aria-label', label)
  const count = panel.appendChild(document.createElement('span'))
  count.setAttribute('role', 'status')
  const prev = pdfButton('ChevronUp', t('Ocorrência anterior'), () => move(-1))
  const next = pdfButton('ChevronDown', t('Próxima ocorrência'), () => move(1))
  panel.append(prev, next, pdfButton('X', t('Fechar pesquisa'), () => close()))
  let total = 0
  let index = 0
  let timer: number | undefined

  function show(jump: boolean) {
    if (total) target().show(index, jump)
    count.textContent = total ? t('{0} de {1}', index + 1, total) : input.value.trim() ? t('Sem resultados') : ''
    prev.disabled = next.disabled = total < 2
  }

  function find(jump: boolean) {
    window.clearTimeout(timer)
    timer = undefined
    if (panel.hidden) return
    const term = input.value.trim()
    total = term ? target().find(term) : 0
    if (!total) target().clear()
    index = Math.min(index, Math.max(total - 1, 0))
    show(jump)
  }

  function schedule(jump: boolean) {
    if (panel.hidden) return
    window.clearTimeout(timer)
    timer = window.setTimeout(() => find(jump), 100)
  }
  function refresh() { schedule(false) }
  function move(step: number) {
    if (timer !== undefined) find(false)
    if (!total) return
    index = (index + step + total) % total
    show(true)
  }
  function open() {
    if (panel.hidden) {
      const selected = target().selection().trim()
      if (selected && !selected.includes('\n')) input.value = selected
      panel.hidden = false
      button.setAttribute('aria-expanded', 'true')
      toggle?.()
      index = 0
      find(true)
    }
    input.focus()
    input.select()
  }
  function close(focus = true) {
    if (panel.hidden) return
    panel.hidden = true
    button.setAttribute('aria-expanded', 'false')
    window.clearTimeout(timer)
    target().clear()
    toggle?.()
    if (focus) target().focus()
  }
  function keyDown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.altKey) return false
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'f') open()
    else if (event.key === 'Escape' && !panel.hidden) close()
    else if (event.target === input && event.key === 'Enter') move(event.shiftKey ? -1 : 1)
    else return false
    event.preventDefault()
    event.stopPropagation()
    return true
  }
  // Avoid decorating every match of the first letter in a long file while
  // typing. Enter still runs a pending search immediately.
  input.oninput = () => {
    index = 0
    if (input.value.trim()) schedule(true)
    else find(false)
  }
  panel.onkeydown = event => event.stopPropagation()
  function destroy() {
    window.clearTimeout(timer)
    button.remove()
    panel.remove()
  }
  return { button, panel, keyDown, refresh, close, destroy }
}
