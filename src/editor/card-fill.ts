import type { EditorView } from '@tiptap/pm/view'
import { t } from '../i18n'
import { rememberCardPosition } from './card-fullscreen'
import { restoreExpandedCard } from './selection-focus'
import { pdfButton, pdfIcon } from './pdf-icon'

export function cardFill(card: HTMLElement, controls: HTMLElement, preview: HTMLElement, view: EditorView,
  open: () => void, markdown?: { focus(): void; remember(): (() => void) | undefined }) {
  const button = controls.appendChild(pdfButton('Maximize2', t('Ocupar toda a nota'), toggle))
  button.className = 'card-fill'
  const expanded = () => card.hasAttribute('data-preview-expanded')
  let returnToCard: (() => void) | undefined

  function refresh() {
    button.disabled = document.fullscreenElement === card
    button.title = expanded() ? t('Restaurar tamanho') : t('Ocupar toda a nota')
    button.setAttribute('aria-label', button.title)
    button.setAttribute('aria-pressed', String(expanded()))
    button.replaceChildren(pdfIcon(expanded() ? 'Minimize2' : 'Maximize2'), expanded() ? button.title : '')
  }
  function fill() {
    if (expanded() || document.fullscreenElement || button.hidden) return
    if (!card.closest('.paper-scroll')) return
    restoreExpandedCard(view)
    returnToCard = rememberCardPosition(card, view)
    card.setAttribute('data-preview-expanded', '')
    refresh()
    if (markdown) markdown.focus()
    else preview.focus({ preventScroll: true })
  }
  function restore() {
    if (!expanded()) return
    card.removeAttribute('data-preview-expanded')
    refresh()
    returnToCard?.()
    returnToCard = undefined
  }
  function toggle() {
    if (document.fullscreenElement || button.hidden) return
    const align = markdown?.remember()
    if (expanded()) {
      restore()
      markdown?.focus()
    } else {
      open()
      fill()
    }
    align?.()
  }
  card.addEventListener('fullscreenchange', refresh)
  card.addEventListener('preview-restore', restore)
  // The nested Markdown editor consumes Escape before it bubbles. Let its
  // search box and popovers handle the first Escape when they are open.
  card.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || !expanded() ||
      document.fullscreenElement || card.querySelector('dialog[open], :popover-open:not(.markdown-copy-feedback), .markdown-search:not([hidden])')) return
    event.preventDefault()
    event.stopPropagation()
    toggle()
    if (!markdown) button.focus({ preventScroll: true })
  }, !!markdown)
  refresh()
  return { button, expanded, fill, restore }
}
