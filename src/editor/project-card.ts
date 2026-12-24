import type { EditorView, NodeView } from '@tiptap/pm/view'
import { getLanguage, t } from '../i18n'
import type { DesktopAPI } from '../shared/api'
import { externalProjectPath, projectExtension } from '../shared/project-file'
import { projectLabel } from '../shared/project-label'
import type { DocumentViewOptions } from './document-file'
import type { MediaOccurrence } from './media-actions'
import './project-card.css'

export type ProjectAction = 'copy' | Parameters<DesktopAPI['changeAttachmentFile']>[1]
const actions = new WeakMap<Node, (item: MediaOccurrence, action: ProjectAction) => Promise<void>>()

export function runProjectAction(view: EditorView, item: MediaOccurrence, action: ProjectAction) {
  if (view.isDestroyed || (!view.editable && action !== 'copy') || item.pos >= view.state.doc.content.size ||
      view.state.doc.nodeAt(item.pos) !== item.node) return
  const card = view.nodeDOM(item.pos)
  if (card) void actions.get(card)?.(item, action)
}

// Keep a folder full of sprites from triggering simultaneous decompression.
const waiting = new Set<() => Promise<void>>()
let reading = false
async function enqueue(read: () => Promise<void>) {
  waiting.add(read)
  if (reading) return
  reading = true
  try {
    for (const next of waiting) {
      waiting.delete(next)
      await next()
    }
  } finally { reading = false }
}

function fileSize(bytes: number) {
  const unit = bytes < 1024 ? 0 : bytes < 1024 ** 2 ? 1 : bytes < 1024 ** 3 ? 2 : 3
  return (bytes / 1024 ** unit).toLocaleString(getLanguage(), { maximumFractionDigits: 1 }) + ' ' + ['B', 'KB', 'MB', 'GB'][unit]
}

function projectIcon(ldtk: boolean, aseprite: boolean) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = svg.appendChild(document.createElementNS(ns, 'path'))
  path.setAttribute('d', ldtk
    ? 'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2ZM9 3v16m6-14v16'
    : aseprite ? 'M12 3 2 8l10 5 10-5ZM2 12l10 5 10-5M2 16l10 5 10-5'
    : 'M5 2h9l5 5v15H5ZM14 2v6h5M9 13h6M9 17h4')
  return svg
}

export function projectCard(src: string, name: string, options: DocumentViewOptions): NodeView & { dom: HTMLElement } {
  const extension = projectExtension(src)
  const ldtk = extension === 'ldtk'
  const aseprite = extension === 'ase' || extension === 'aseprite'
  const generic = !ldtk && !aseprite
  const dom = document.createElement('figure')
  dom.className = 'document-file project-card'
  dom.toggleAttribute('data-generic', generic)
  dom.contentEditable = 'false'
  const icon = dom.appendChild(document.createElement('span'))
  icon.className = 'project-icon'
  icon.appendChild(projectIcon(ldtk, aseprite))
  const caption = dom.appendChild(document.createElement('figcaption'))
  caption.appendChild(document.createElement('strong')).textContent = name
  const meta = caption.appendChild(document.createElement('span'))
  meta.className = 'document-type'
  const external = externalProjectPath.test(src)
  const location = external ? t('Vínculo externo') : t('Cópia no {app}')
  const type = projectLabel(src)
  const details = (size?: string) => {
    meta.textContent = [type, size, location].filter(Boolean).join(' · ')
  }
  details()
  const controls = caption.appendChild(document.createElement('span'))
  controls.className = 'media-file-actions'
  const status = caption.appendChild(document.createElement('span'))
  status.setAttribute('role', 'status')
  const feedback = caption.appendChild(document.createElement('span'))
  feedback.setAttribute('role', 'status')
  let clearFeedback: ReturnType<typeof setTimeout> | undefined
  actions.set(dom, async ({ pos, node }, action) => {
    if (dom.hasAttribute('aria-busy')) return
    dom.setAttribute('aria-busy', 'true')
    clearTimeout(clearFeedback)
    feedback.textContent = ''
    try {
      if (action === 'copy' && options.copyAttachmentPath) {
        await options.copyAttachmentPath(src)
        if (destroyed) return
        feedback.textContent = t('Caminho copiado')
        clearFeedback = setTimeout(() => { feedback.textContent = '' }, 2000)
      } else if (action !== 'copy' && external && options.changeAttachmentFile) {
        if (action !== 'relink') feedback.textContent = t('Guardando cópia…')
        await options.changeAttachmentFile(pos, node, action)
        feedback.textContent = ''
      }
    } catch (error) {
      feedback.textContent = error instanceof Error ? error.message : t('Arquivo indisponível')
    } finally { dom.removeAttribute('aria-busy') }
  })

  function action(text: string, label: string, run?: (source: string) => Promise<void>) {
    if (!run) return
    const button = controls.appendChild(document.createElement('button'))
    button.type = 'button'
    button.title = label
    button.setAttribute('aria-label', label + ' · ' + name)
    button.textContent = text
    button.onclick = async () => {
      try { await run(src) }
      catch (error) { status.textContent = error instanceof Error ? error.message : t('Arquivo indisponível') }
    }
  }
  action(t('Abrir'), t('Abrir no aplicativo padrão'), options.openMediaInDefaultApp)
  action(t('Mostrar na pasta'), t('Mostrar na pasta'), options.showInFolder)
  const menu = controls.appendChild(document.createElement('button'))
  menu.type = 'button'
  menu.className = 'project-options'
  menu.title = t('Opções do arquivo')
  menu.setAttribute('aria-label', menu.title + ' · ' + name)
  menu.setAttribute('aria-haspopup', 'menu')
  menu.textContent = '⋯'
  menu.onclick = () => {
    const rect = menu.getBoundingClientRect()
    // Use the same note menu as a right click, including read-only commands.
    menu.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2, clientX: rect.left, clientY: rect.bottom - 1,
    }))
  }

  let visible = false
  let destroyed = false
  let revision = 0
  function clear() {
    icon.querySelector('img')?.remove()
    dom.removeAttribute('data-unavailable')
    details()
    status.textContent = ''
  }
  async function read() {
    if (!options.projectInfo) return
    const current = revision
    try {
      const info = await options.projectInfo(src)
      if (current !== revision) return
      clear()
      if (ldtk) {
        if (info.levels !== undefined) details(info.levels === 1 ? t('1 nível') : t('{0} níveis', info.levels))
        return
      }
      if (generic) {
        if (info.size !== undefined) details(fileSize(info.size))
      } else if (info.width && info.height) details(info.width + ' × ' + info.height + ' px')
      const png = generic ? info.icon : info.src
      if (!png?.startsWith('data:image/png;base64,')) {
        if (aseprite) status.textContent = t('Prévia indisponível')
        return
      }
      if (aseprite && info.partial) status.textContent = t('Prévia parcial')
      const image = icon.appendChild(document.createElement('img'))
      image.className = generic ? 'project-file-icon' : 'project-preview'
      image.alt = generic ? '' : t('Prévia de {0}', name)
      image.draggable = false
      image.onerror = () => {
        if (current !== revision) return
        image.remove()
        if (aseprite) status.textContent = t('Prévia indisponível')
      }
      image.src = png
    } catch {
      if (current !== revision) return
      clear()
      dom.setAttribute('data-unavailable', '')
      status.textContent = t('Arquivo indisponível')
    }
  }
  function refresh() {
    revision++
    waiting.delete(read)
    if (aseprite && options.preferences().previewAseprite === false) clear()
    else if (visible) void enqueue(read)
  }
  function setVisible(next: boolean) {
    if (destroyed || visible === next) return
    visible = next
    // Changes made in the native editor appear when returning to the app.
    if (visible) window.addEventListener('focus', refresh)
    else {
      window.removeEventListener('focus', refresh)
      icon.querySelector('img')?.remove()
    }
    refresh()
  }
  const observer = typeof IntersectionObserver === 'undefined' ? undefined :
    new IntersectionObserver(entries => setVisible(!!entries.at(-1)?.isIntersecting))
  dom.addEventListener('document-preferences', refresh)
  if (observer) observer.observe(dom)
  else setVisible(true)
  return {
    dom,
    stopEvent: event => event.target instanceof Element && !!event.target.closest('button'),
    ignoreMutation: record => record.type !== 'selection',
    destroy() {
      destroyed = true
      clearTimeout(clearFeedback)
      actions.delete(dom)
      revision++
      observer?.disconnect()
      waiting.delete(read)
      dom.removeEventListener('document-preferences', refresh)
      window.removeEventListener('focus', refresh)
    },
  }
}
