import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { t } from '../i18n'
import { pdfDestination, type PdfDestination } from '../shared/pdf-link'
import { documentLinks } from './link-occurrences'
import { pdfIcon } from './pdf-icon'
import { pdfWorkspace } from './pdf-workspace'

const key = new PluginKey<DecorationSet>('pdfCitationDecoration')
const cleanup = new WeakMap<Node, () => void>()

// Place the action outside the anchor, ahead of any citation count. Expanding
// changes only the widget, so the note's Markdown, selection and undo stay intact.
function foldButton(href: string) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'pdf-citation-fold'
  button.hidden = true
  function toggle(open: boolean) {
    button.setAttribute('aria-expanded', String(open))
    button.title = open ? t('Recolher citação') : t('Expandir citação')
    button.setAttribute('aria-label', button.title)
    button.replaceChildren(pdfIcon(open ? 'ChevronUp' : 'ChevronDown'))
  }
  toggle(false)
  button.onmousedown = event => event.preventDefault()
  const measure = () => {
    const panel = button.previousElementSibling
    if (panel && button.getAttribute('aria-expanded') !== 'true')
      button.hidden = panel.scrollHeight <= panel.clientHeight + 1
  }
  button.onclick = event => {
    event.preventDefault()
    event.stopPropagation()
    const panel = button.previousElementSibling
    if (panel) panel.scrollTop = 0
    toggle(button.getAttribute('aria-expanded') !== 'true')
    measure()
  }
  let observer: ResizeObserver | undefined
  const mount = () => {
    const panel = button.previousElementSibling
    if (!cleanup.has(button) || !panel || panel.getAttribute('href') !== href || typeof ResizeObserver === 'undefined') return
    observer = new ResizeObserver(measure)
    observer.observe(panel)
  }
  queueMicrotask(mount)
  cleanup.set(button, () => { observer?.disconnect(); cleanup.delete(button) })
  return button
}

function widgets(doc: PMNode) {
  const list: Decoration[] = []
  for (const { href, from, to, isMedia, label } of documentLinks(doc)) {
    if (isMedia || pdfDestination(href)?.format !== 'panel') continue
    list.push(Decoration.widget(to, () => foldButton(href), {
      key: JSON.stringify([href, from, label]), side: -2, marks: [], ignoreSelection: true,
      stopEvent: () => true, destroy: node => cleanup.get(node)?.(),
    }))
  }
  return DecorationSet.create(doc, list)
}

function hoverPreview(view: EditorView) {
  const root = view.dom
  let active: HTMLAnchorElement | undefined
  let job: AbortController | undefined
  function dismiss() {
    job?.abort()
    active = undefined
    job = undefined
  }
  function enter(event: Event) {
    if (!(event.target instanceof Element)) return
    const link = event.target.closest<HTMLAnchorElement>('a[href]')
    if (!link || link === active || !root.contains(link)) return
    const dest = pdfDestination(link.getAttribute('href')!)
    if (!dest) return
    dismiss()
    active = link
    job = new AbortController()
    const { signal } = job
    const timer = window.setTimeout(() => { void preview(link, dest, signal).catch(() => {}) }, 300)
    signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true })
    document.addEventListener('scroll', dismiss, { capture: true, signal })
    window.addEventListener('resize', dismiss, { signal })
  }
  function leave(event: MouseEvent | FocusEvent) {
    if (event.relatedTarget instanceof Node && active?.contains(event.relatedTarget)) return
    dismiss()
  }
  const listeners = new AbortController()
  const { signal } = listeners
  root.addEventListener('mouseover', enter, { signal })
  root.addEventListener('focusin', enter, { signal })
  root.addEventListener('mouseout', leave, { signal })
  root.addEventListener('focusout', leave, { signal })
  root.addEventListener('pointerdown', dismiss, { signal })
  root.addEventListener('keydown', dismiss, { signal })
  return {
    update() { if (active && !root.contains(active)) dismiss() },
    destroy() { listeners.abort(); dismiss() },
  }
}

async function preview(link: HTMLAnchorElement, dest: PdfDestination, signal: AbortSignal) {
  const workspace = pdfWorkspace()
  if (!workspace || signal.aborted || !link.isConnected) return
  const { api } = workspace
  const src = '../assets/' + dest.file + '.pdf'
  const reading = await api.attachmentDocument({ src, name: 'PDF', documentId: dest.reading })
  if (signal.aborted || !link.isConnected || workspace !== pdfWorkspace()) return
  const mark = reading.marks.find(item => item.id === dest.mark)
  if (!mark || (mark.kind !== 'crop' && dest.format === 'panel')) return
  const tip = document.createElement('div')
  tip.className = 'pdf-citation-preview'
  tip.setAttribute('role', 'tooltip')
  if (dest.color !== 'none') tip.style.borderInlineStartColor = '#' + dest.color
  const box = mark.kind === 'crop' && mark.boxes[0]
  if (box && workspace.preferences()?.previewPdf !== false) {
    const id = crypto.randomUUID()
    const cancel = () => { void api.cancelDocumentRead(id).catch(() => {}) }
    signal.addEventListener('abort', cancel, { once: true })
    const file = await api.readDocument(src, id).finally(() => signal.removeEventListener('abort', cancel))
    if (file.format !== 'pdf' || signal.aborted) return
    const { cropPreview } = await import('./pdf-crop-preview')
    if (signal.aborted) return
    const image = await cropPreview(file.bytes, mark.page, box, signal)
    if (!image || signal.aborted) return
    tip.append(image)
  }
  if (signal.aborted || !link.isConnected || !link.getClientRects().length || workspace !== pdfWorkspace()) return
  const text = mark.kind === 'comment' ? mark.comment || mark.label : mark.label
  tip.appendChild(document.createElement('span')).textContent = text.slice(0, 600)
  tip.appendChild(document.createElement('small')).textContent = reading.name + ' · ' + t('Pág.') + ' ' + mark.page
  document.body.append(tip)
  signal.addEventListener('abort', () => tip.remove(), { once: true })
  const bounds = link.getBoundingClientRect()
  const top = bounds.bottom + 7 + tip.offsetHeight <= innerHeight ? bounds.bottom + 7 : bounds.top - 7 - tip.offsetHeight
  tip.style.left = Math.max(4, Math.min(bounds.left, innerWidth - tip.offsetWidth - 4)) + 'px'
  tip.style.top = Math.max(4, top) + 'px'
}

export const PdfCitationDecoration = Extension.create({
  name: 'pdfCitationDecoration',
  addProseMirrorPlugins() {
    return [new Plugin({
      key,
      state: {
        init: (_, state) => widgets(state.doc),
        apply: (tr, old) => tr.docChanged ? widgets(tr.doc) : old,
      },
      props: { decorations: state => key.getState(state) },
      view: hoverPreview,
    })]
  },
})
