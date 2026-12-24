import { toMarkdown } from 'mdast-util-to-markdown'
import { t } from '../i18n'
import { markdownMenu } from './markdown-menu'
import { pdfButton } from './pdf-icon'
import { runClipboardCopy } from './write-editor-clipboard'
import './markdown-anchors.css'

function fragment(href: string) {
  if (!href.startsWith('#')) return ''
  try { return decodeURIComponent(href.slice(1)).normalize('NFC').toLowerCase().replace(/ /g, '-') }
  catch { return '' }
}

// Both renderers number repeated headings in document order, including
// headings with no incoming links. Never create IDs in the surrounding note.
export class MarkdownSections<T> {
  private suffixes = new Map<string, number>()
  private links = new Set<string>()
  private headings = new Map<string, T>()

  link(href: string) {
    const name = fragment(href)
    if (name) this.links.add(name)
  }

  heading(text: string, value: T) {
    const base = text.trim().normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '').replace(/ /g, '-')
    if (!base) return
    let name = base, suffix = this.suffixes.get(base) ?? 0
    while (this.headings.has(name)) name = base + '-' + ++suffix
    if (suffix) this.suffixes.set(base, suffix)
    this.headings.set(name, value)
    return name
  }

  *destinations() {
    for (const [name, value] of this.headings) if (this.links.has(name)) yield [name, value] as const
  }
}

function sectionLink(heading: HTMLElement) {
  const url = '#' + heading.dataset.markdownSection
  const label = heading.textContent.trim().replace(/[\r\n]+/g, ' ')
  // Bare template expressions make the whole paragraph opaque on reload.
  const code = /\{\{[^{}]+\}\}/.test(label)
  const text = toMarkdown({ type: 'link', url, children: [{ type: code ? 'inlineCode' : 'text', value: label }] }, {
    unsafe: [{ character: '~' }, { character: '$' }],
  }).trimEnd()
  return { url, label, text, code }
}

// Only promote the exact Markdown for an existing heading. Pasted prose,
// arbitrary URLs and links to other files retain their usual text behavior.
export function pastedSectionLink(root: HTMLElement, text: string) {
  if (!text.startsWith('[') || !text.endsWith(')')) return
  const start = text.lastIndexOf('](#')
  if (start < 2) return
  const name = text.slice(start + 3, -1)
  for (const heading of root.querySelectorAll<HTMLElement>('[data-markdown-section]')) {
    if (heading.dataset.markdownSection !== name) continue
    const link = sectionLink(heading)
    return link.text === text ? link : undefined
  }
}

export function markdownSectionCopy(event: MouseEvent) {
  const root = event.currentTarget
  const heading = event.target instanceof Element && event.target.closest<HTMLElement>('[data-markdown-section]')
  if (!(root instanceof HTMLElement) || !heading || !root.contains(heading)) return
  return () => {
    const parent = root.parentElement
    if (!parent || !root.contains(heading)) return
    let copied = false
    try {
      const { text } = sectionLink(heading)
      copied = runClipboardCopy(root.ownerDocument, e => e.clipboardData!.setData('text/plain', text))
    } catch { /* Report failure without changing the selection. */ }
    parent.querySelector(':scope > .markdown-copy-feedback')?.remove()
    const feedback = parent.appendChild(document.createElement('span'))
    feedback.className = 'markdown-copy-feedback'
    feedback.popover = 'manual'
    feedback.setAttribute('aria-live', 'polite')
    feedback.showPopover()
    feedback.textContent = copied ? t('Link do título copiado.') : t('Não foi possível copiar o texto.')
    window.setTimeout(() => feedback.remove(), 1800)
  }
}

const markdownAnchorSelector = '.markdown-link[title^="#"]'
// Source edits rebuild the preview. Keep the occurrence for this pane,
// without holding on to detached links or buttons from the previous render.
type Origin = { index: number; label: string; offset?: number }
const origins = new WeakMap<HTMLElement, Map<string, Origin>>()
// Focus can move to another pane before the reader restores the card.
export const lastMarkdownJump = new WeakMap<Element, HTMLElement>()

function linksTo(root: HTMLElement, name: string) {
  return [...root.querySelectorAll<HTMLElement>(markdownAnchorSelector)].filter(item => fragment(item.title) === name)
}

function scrollPanel(target: HTMLElement) {
  return target.closest<HTMLElement>('.document-preview, .md-visual, .md-panes > .document-markdown')
}

function distanceFromTop(target: HTMLElement, panel: HTMLElement) {
  return (target.getBoundingClientRect().top - panel.getBoundingClientRect().top) / (panel.currentCSSZoom || 1)
}

function reveal(target: HTMLElement, offset?: number) {
  const body = target.closest('.document-markdown')
  if (body) lastMarkdownJump.set(body, target)
  const panel = scrollPanel(target)
  if (panel) {
    const bar = panel.querySelector('.markdown-reading-bar')
    const inset = bar ? bar.getBoundingClientRect().height / (panel.currentCSSZoom || 1) : 0
    const height = target.getBoundingClientRect().height / (panel.currentCSSZoom || 1)
    const top = offset !== undefined && offset >= inset && offset + height <= panel.clientHeight
      ? offset : inset + (panel.clientHeight - inset) / 6
    panel.scrollTop += distanceFromTop(target, panel) - top
  }
  // The card itself can be partly outside the visible portion of a note.
  target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  target.animate?.([{ backgroundColor: 'var(--accent-soft)' }, { backgroundColor: 'transparent' }], 1500)
}

export function markdownReturn(root: HTMLElement, name: string) {
  const button = pdfButton('Undo2', t('Voltar ao link de origem'))
  button.className = 'markdown-return'
  button.dataset.section = name
  button.onmousedown = event => event.preventDefault()
  button.onclick = event => {
    event.preventDefault()
    event.stopPropagation()
    const last = origins.get(root)?.get(name)
    const links = linksTo(root, name)
    const link = last && links[last.index]?.textContent === last.label ? links[last.index]
      : links.find(item => item.textContent === last?.label) ?? links[0]
    if (!link) return
    if (!event.detail) (link.tabIndex >= 0 ? link : root).focus({ preventScroll: true })
    reveal(link, last?.offset)
  }
  return button
}

export function markdownAnchor(event: MouseEvent) {
  const root = event.currentTarget
  const link = event.target instanceof Element && event.target.closest<HTMLElement>(markdownAnchorSelector)
  if (!link || !(root instanceof HTMLElement)) return
  const name = fragment(link.title)
  const button = [...root.querySelectorAll<HTMLButtonElement>('.markdown-return')].find(item => item.dataset.section === name)
  return {
    label: button ? t('Ir para a seção') : t('Seção não encontrada'),
    enabled: !!button,
    run() {
      if (!button || !root.contains(button) || !root.contains(link)) return
      const panel = scrollPanel(link)
      const visits = origins.get(root) ?? new Map<string, Origin>()
      visits.set(name, { index: linksTo(root, name).indexOf(link), label: link.textContent,
        offset: panel ? distanceFromTop(link, panel) : undefined })
      origins.set(root, visits)
      if (!event.detail && event.type === 'click') button.focus({ preventScroll: true })
      reveal(button.parentElement!)
    },
  }
}

// The inline card has its own clipboard menu. The other Markdown views
// only need a transient popover, outside the editing host.
export function markdownAnchorMenu(event: MouseEvent) {
  const action = markdownAnchor(event)
  const copy = event.type === 'contextmenu' && markdownSectionCopy(event)
  if (!action && !copy) return
  event.preventDefault()
  event.stopPropagation()
  const root = event.currentTarget as HTMLElement
  const { menu, item, show } = markdownMenu(root.parentElement!)
  menu.ontoggle = e => { if (e.newState === 'closed') menu.remove() }
  if (action) item(action.label, action.run, action.enabled)
  if (copy) item(t('Copiar link da seção'), copy)
  show(event.clientX, event.clientY, true)
}

export function followMarkdownAnchor(event: MouseEvent) {
  const action = markdownAnchor(event)
  if (!action) return
  event.preventDefault()
  event.stopPropagation()
  if (action.enabled) action.run()
  else markdownAnchorMenu(event)
}
