import { t } from '../i18n'
import { reportLiveMedia } from './live-media'
import { attachmentReference, readingFor } from './attachment-reading'
import { blockResize } from './block-resize'
import { retainedView } from './retained-views'
import { Node } from '@tiptap/core'
import type { EditorView, NodeView } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { DesktopAPI, Preferences } from '../shared/api'
import { documentFormat, documentSource } from '../shared/document-file'
import { projectExtension, projectSource } from '../shared/project-file'
import { attachmentSourceURL } from '../shared/media-source-url'
import { projectCard } from './project-card'
import { closeHistory } from '@tiptap/pm/history'
import { markdownUpdate, type MarkdownAPI, type MarkdownReader } from './markdown-session'
import { renderMarkdownPreview } from './markdown-preview'
import { documentIdHTML, readDocumentId } from './attachment-node'
import { webAddress } from '../shared/web-links'
import { figureSizeAttributes, mediaSizeHTML, readMediaSize } from './media-size-attributes'
import { addKeepCopyControl, type CopyControls } from './keep-copy-control'
import './document-file.css'
import { pdfCard } from './pdf-card'
import { markdownFullscreen } from './markdown-fullscreen'
import type { PdfPoint } from './pdf-point'
import type { PdfReturns } from './pdf-return'
import type { openPDF } from './pdf-preview'
import { pdfIcon } from './pdf-icon'
import { updatePreviewSize } from './preview-size'

export interface DocumentViewOptions extends CopyControls, Partial<Pick<DesktopAPI, 'projectInfo' | 'openMediaInDefaultApp' | 'showInFolder' | 'copyAttachmentPath'>> {
  markdown?: MarkdownAPI & Partial<Pick<DesktopAPI, 'pasteInNote'>> & { persist(): Promise<void>; notify(error: unknown): void }
  openMarkdownFile?: DesktopAPI['openMarkdownFile']
  editMarkdown?(pos: number, node: PMNode, convert: boolean): void
  pdfReturns?: PdfReturns
  changeAttachmentFile?(pos: number, node: PMNode, action: Parameters<DesktopAPI['changeAttachmentFile']>[1]): Promise<void>
  attachmentDocument?: DesktopAPI['attachmentDocument']
  preferences(): Partial<Pick<Preferences, 'previewPdf' | 'previewMarkdown' | 'previewText' | 'previewAseprite' | 'pdfExpand' | 'markdownAutoEdit' | 'markdownAutoSaveLinked' | 'shortcuts'>>
  read: DesktopAPI['readDocument']
  cancelRead?: DesktopAPI['cancelDocumentRead']
  openLink(url: string): void
  saveFile(src: string, name: string): void
}

const formats = {
  pdf: { label: 'PDF', pref: 'previewPdf' },
  md: { label: 'Markdown', pref: 'previewMarkdown' },
  txt: { label: 'TXT', pref: 'previewText' },
} as const

export function refreshDocumentViews(view: EditorView) {
  for (const card of view.dom.querySelectorAll('figure.document-file')) card.dispatchEvent(new Event('document-preferences'))
}

export function readDocumentFigure(figure: Element) {
  const link = figure.firstElementChild
  if (!figure.matches('figure[data-notarium="document"]') || figure.childNodes.length !== 1 ||
      link?.tagName !== 'A' || link.children.length) return
  const src = link.getAttribute('href') ?? ''
  const name = link.textContent ?? ''
  if ((!documentSource(src) && !projectSource(src)) || !name.trim()) return
  if (projectSource(src) && (figure.hasAttribute('data-document-id') || figure.hasAttribute('data-source-url'))) return
  const documentId = readDocumentId(figure, src)
  if (documentId === undefined) return
  const origin = figure.getAttribute('data-source-url')
  const sourceUrl = attachmentSourceURL(src, origin)
  if (origin !== null && !sourceUrl) return
  const halfSize = figure.getAttribute('data-half-size')
  const pdf = documentFormat(src) === 'pdf'
  if (halfSize !== null && (halfSize !== 'true' || !pdf)) return
  const size = readMediaSize(figure, pdf && !halfSize ? 'viewport' : 'none')
  if (!size) return
  return { src, name, halfSize: halfSize === 'true', ...(sourceUrl && { sourceUrl }), ...(documentId && { documentId }), ...size }
}

function documentView(node: PMNode, view: EditorView, getPos: () => number | undefined, options?: DocumentViewOptions): NodeView {
  const { name } = node.attrs
  let src = node.attrs.src
  let markdown: MarkdownReader | undefined
  let stopPreviewSearch: (() => void) | undefined
  let updating: PMNode | undefined
  const project = options && projectSource(src) ? projectCard(src, name, options) : undefined
  if (project && (!options?.openMarkdownFile || !['md', 'markdown'].includes(projectExtension(src) ?? ''))) return project
  const web = webAddress(src)
  const format = project ? 'md' : documentFormat(src)
  const dom = project?.dom ?? document.createElement('figure')
  dom.classList.add('document-file')
  dom.toggleAttribute('data-half-size', !!node.attrs.halfSize)
  dom.contentEditable = 'false'
  const caption = dom.querySelector('figcaption') ?? dom.appendChild(document.createElement('figcaption'))
  if (!project) caption.appendChild(document.createElement('strong')).textContent = name
  if (!format || !options) return { dom }
  const { label, pref } = formats[format]
  if (!project) {
    const meta = caption.appendChild(document.createElement('span'))
    meta.className = 'document-type'
    meta.textContent = [label, web?.host, node.attrs.documentId && t('Cópia independente')].filter(Boolean).join(' · ')
  }
  const sizing = blockResize(view, dom, getPos, node)
  const controls = caption.querySelector<HTMLElement>('.media-file-actions') ?? caption.appendChild(document.createElement('span'))
  controls.className = 'media-file-actions'
  const action = document.createElement('button')
  controls.prepend(action)
  action.type = 'button'
  const tools: HTMLButtonElement[] = []
  if (format === 'md' && !web && options.editMarkdown) {
    for (const convert of [true, false]) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = convert ? t('Transformar em nota') : t('Editar')
      button.setAttribute('aria-label', button.textContent + ' · ' + name)
      if (!convert) button.title = [t('Código-fonte'), t('Lado a lado'), t('Visual')].join(' · ')
      button.onclick = async () => {
        try { await markdown?.flush() } catch { return }
        const pos = getPos()
        if (pos !== undefined && !view.isDestroyed && view.editable && view.state.doc.nodeAt(pos) === node)
          options.editMarkdown!(pos, node, convert)
      }
      action.after(button)
      tools.push(button)
    }
  }
  const original = document.createElement('button')
  if (!project) controls.append(original)
  original.type = 'button'
  original.textContent = web ? t('Abrir link') : t('Salvar arquivo')
  original.setAttribute('aria-label', original.textContent + ' · ' + name)
  original.onclick = () => web ? options.openLink(web.href) : options.saveFile(src, name)
  const copy = web && addKeepCopyControl(controls, dom, name, options, getPos, () => node)
  const status = dom.appendChild(document.createElement('span'))
  status.className = 'media-file-status'
  status.setAttribute('role', 'status')
  const preview = dom.appendChild(document.createElement('section'))
  preview.className = 'document-preview'
  preview.tabIndex = 0
  preview.setAttribute('aria-label', t('Prévia de {0}', name))
  let request: string | undefined
  let reader: ReturnType<typeof openPDF> | undefined
  let pendingPoint: PdfPoint | undefined
  let loading: Promise<void> | undefined
  const pdfReturns = format === 'pdf' ? options.pdfReturns : undefined
  const pdf = format === 'pdf' ? pdfCard(dom, controls, status, preview, action, original,
    attachmentReference(node), view, getPos, openPreview) : undefined
  const fullscreen = format === 'md' ? markdownFullscreen(dom, controls, status, preview, view, getPos, openPreview) : undefined

  function refresh() {
    action.hidden = options!.preferences()[pref] === false
    fullscreen?.refresh(action.hidden)
    for (const tool of tools) tool.hidden = action.hidden || !view.editable
    if (action.hidden && request) collapse()
    const expanded = !!request
    const resume = pdfReturns?.get(node)
    action.textContent = expanded ? t('Recolher documento') :
      resume ? t('Retomar') + t(' · página {0}', resume.page) : t('Abrir {0} na nota', label)
    action.setAttribute('aria-label', action.textContent + ' · ' + name)
    action.setAttribute('aria-expanded', String(expanded))
    if (pdf) {
      // Chromium starts dragging the outer ProseMirror atom before the PDF
      // text layer can extend its native selection.
      dom.draggable = !expanded
      action.prepend(pdfIcon(expanded ? 'ChevronUp' : 'ChevronDown'))
      pdf.refresh()
    }
    preview.hidden = !expanded
    if (format === 'md') dom.draggable = !expanded
    markdown?.refresh()
    status.hidden = !status.textContent
    const id = request
    reportLiveMedia(dom, id ? {
      kind: format === 'pdf' ? 'pdf' : 'document', title: name, playing: false,
      status: status.textContent ? t('Carregando…') : t('Aberto'), position: getPos,
      close() { if (request === id) collapse() },
    } : undefined)
  }
  function collapse() {
    if (markdown) {
      const active = markdown
      void active.flush().then(() => {
        if (markdown === active) releaseReader()
      }, () => {})
      return
    }
    pdfReturns?.clear(node)
    releaseReader()
  }
  function releaseReader() {
    stopPreviewSearch?.()
    stopPreviewSearch = undefined
    window.removeEventListener('markdown-file-saved', updateMarkdown)
    markdown?.destroy()
    markdown = undefined
    pdf?.exit()
    fullscreen?.exit()
    const id = request
    request = undefined
    loading = undefined
    if (id) void options!.cancelRead?.(id).catch(() => {})
    reader?.destroy()
    reader = undefined
    pendingPoint = undefined
    preview.replaceChildren()
    status.textContent = ''
    refresh()
  }
  async function expand() {
    const id = crypto.randomUUID()
    request = id
    status.textContent = t('Carregando documento…')
    refresh()
    try {
      if (format === 'md' && !web && options!.markdown) {
        const { openMarkdownReader } = await import('./markdown-reader')
        if (request !== id) return
        const api = options!.markdown
        const active = await openMarkdownReader({
          view, preview, controls, name, src, base: node.attrs.sourceUrl, api,
          preferences: options!.preferences, openLink: options!.openLink, notify: api.notify,
          current: () => request === id,
          occurrence: () => node,
          commit(next) {
            const pos = getPos()
            const changed = () => Error(t('A nota mudou durante a operação. Confira a versão atual antes de repetir.'))
            if (view.isDestroyed || pos === undefined || view.state.doc.nodeAt(pos) !== node) throw changed()
            const tr = view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: next, documentId: null })
            updating = tr.doc.nodeAt(pos)!
            try {
              view.dispatch(closeHistory(tr).setMeta(markdownUpdate, true))
              if (node !== updating) throw changed()
            } finally { updating = undefined }
          },
        })
        if (request !== id) { active?.destroy(); return }
        markdown = active
        if (project) window.addEventListener('markdown-file-saved', updateMarkdown)
        status.textContent = ''
        refresh()
        return
      }
      const data = project
        ? { format: 'md' as const, text: (await options!.openMarkdownFile!(src)).text }
        : await options!.read(src, id)
      if (request !== id) return
      if (data.format === 'pdf') {
        const { openPDF } = await import('./pdf-preview')
        if (request !== id) return
        reader = openPDF(preview, data.bytes, readingFor(node, options!.attachmentDocument), {
          resume: pdfReturns?.get(node),
          onRead: point => pdfReturns?.set(node, point),
        })
        if (pendingPoint) reader.showPoint(pendingPoint)
        pendingPoint = undefined
        await reader.ready
      } else if (data.format === 'md') {
        const { previewSearch } = await import('./markdown-card-search')
        if (request !== id) return
        const body = preview.appendChild(document.createElement('div'))
        body.className = 'document-markdown'
        renderMarkdownPreview(body, data.text, web?.href || node.attrs.sourceUrl, options!.openLink)
        stopPreviewSearch = previewSearch(preview, controls, body)
        if (project) window.addEventListener('markdown-file-saved', updateMarkdown)
      } else {
        const text = preview.appendChild(document.createElement('pre'))
        text.className = 'document-text'
        text.textContent = data.text
      }
      if (request === id) { status.textContent = ''; refresh() }
    } catch (error) {
      if (request !== id) return
      collapse()
      status.textContent = error instanceof Error ? error.message : t('Não foi possível abrir o documento.')
      refresh()
    }
  }
  function updateMarkdown(event: Event) {
    const update = (event as CustomEvent<{ src: string; except?: MarkdownReader }>).detail
    if (update.src === src && request && update.except !== markdown) {
      const top = preview.scrollTop
      releaseReader()
      void openPreview()?.then(() => { preview.scrollTop = top })
    }
  }
  function openPreview(usePreference = true, point?: PdfPoint): Promise<void> | undefined {
    if (action.hidden) return
    if (point) {
      if (reader) reader.showPoint(point)
      else pendingPoint = point
    }
    if (!request) {
      loading = expand()
      if (usePreference && options!.preferences().pdfExpand) pdf?.fill()
    }
    return loading
  }
  const open = () => { void openPreview() }
  action.onclick = () => { if (request) collapse(); else open() }
  if (pdf || format === 'md') {
    dom.addEventListener('open-preview', open)
    dom.addEventListener('close-preview', collapse)
  }
  dom.addEventListener('document-preferences', refresh)
  refresh()
  return {
    dom,
    update(next) {
      const top = preview.scrollTop
      if (next === updating) {
        // This write replaces the asset reference only. Keep selection,
        // scroll position and undo history in the nested editor.
        node = next
        src = next.attrs.src
        return true
      }
      if (!updatePreviewSize(dom, node, next)) return false
      if (top && next.attrs.halfSize !== node.attrs.halfSize)
        preview.scrollTop = top * (next.attrs.halfSize ? .5 : 2)
      sizing?.update(next)
      pdfReturns?.resize(node, next)
      node = next
      return true
    },
    stopEvent: event => event.target instanceof Element &&
      !!event.target.closest('button, .document-preview, .pdf-export-dialog, .markdown-fullscreen-tools'),
    ignoreMutation: record => record.type !== 'selection' || preview.contains(record.target),
    destroy() {
      project?.destroy?.()
      sizing?.destroy()
      dom.removeEventListener('open-preview', open)
      dom.removeEventListener('close-preview', collapse)
      dom.removeEventListener('document-preferences', refresh)
      releaseReader()
      copy?.destroy()
    },
  }
}

export const DocumentFile = Node.create<{ documents?: DocumentViewOptions }>({
  name: 'documentFile', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({
    src: { default: '', rendered: false },
    name: { default: '', rendered: false },
    sourceUrl: { default: null, rendered: false },
    documentId: { default: null, rendered: false, parseHTML: () => null },
    halfSize: { default: false, rendered: false },
    ...figureSizeAttributes,
  }),
  parseHTML: () => [{ tag: 'figure[data-notarium="document"]', getAttrs: elem => readDocumentFigure(elem) ?? false }],
  renderHTML: ({ node }) => {
    const sourceUrl = attachmentSourceURL(node.attrs.src, node.attrs.sourceUrl)
    return ['figure', { 'data-notarium': 'document', ...documentIdHTML(node.attrs), ...(sourceUrl && { 'data-source-url': sourceUrl }),
      ...(documentFormat(node.attrs.src) === 'pdf' &&
        (node.attrs.halfSize === true ? { 'data-half-size': 'true' } : mediaSizeHTML(node.attrs, 'viewport'))) },
      ['a', { href: node.attrs.src }, node.attrs.name]]
  },
  renderText: ({ node }) => node.attrs.name,
  addNodeView() { return ({ node, view, getPos }) => retainedView(view, node, getPos, pos => documentView(node, view, pos, this.options.documents)) },
})
