import type { PDFDocumentProxy } from 'pdfjs-dist'
import { t } from '../i18n'
import { pdfButton, pdfIcon } from './pdf-icon'
import './pdf-outline.css'

type Chapter = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number]

// Named destinations, zero-based page numbers and indirect page references
// all occur in PDF outlines. Only navigate inside the open document.
export async function chapterTarget(file: PDFDocumentProxy, destination: Chapter['dest']) {
  const dest = typeof destination === 'string' ? await file.getDestination(destination) : destination
  if (!Array.isArray(dest) || dest.length < 2) return
  const [ref, fit] = dest
  const index = typeof ref === 'number' ? ref :
    ref && Number.isInteger(ref.num) && Number.isInteger(ref.gen) ? await file.getPageIndex(ref) : -1
  if (!Number.isInteger(index) || index < 0 || index >= file.numPages) return
  const page = index + 1
  const x = ['XYZ', 'FitV', 'FitBV', 'FitR'].includes(fit?.name) ? dest[2] : null
  const top = fit?.name === 'XYZ' ? dest[3] : fit?.name === 'FitR' ? dest[5] :
    ['FitH', 'FitBH'].includes(fit?.name) ? dest[2] : null
  if (!Number.isFinite(x) && !Number.isFinite(top)) return { page }
  const view = (await file.getPage(page)).getViewport({ scale: 1 })
  // Respect the CropBox and page rotation. A PDF has its origin at the
  // bottom, while the reader accepts a fraction from the top of the page.
  if (!Number.isFinite(view.rotation % 180 ? x : top)) return { page }
  const y = view.convertToViewportPoint(Number.isFinite(x) ? x : 0, Number.isFinite(top) ? top : 0)[1]
  let start = y
  if (fit.name === 'FitR' && Number.isFinite(dest[4]) && Number.isFinite(dest[3])) {
    start = Math.min(y, view.convertToViewportPoint(dest[4], dest[3])[1])
  }
  return { page, y: Math.max(0, Math.min(1, start / view.height)) }
}

export function pdfOutline(root: HTMLElement, nav: HTMLElement, mode: HTMLElement,
  show: (page: number, y?: number) => void, signal: AbortSignal) {
  const title = t('Sumário do PDF')
  const toggle = pdfButton('BookOpen', title, () => panel.hidden ? open() : close())
  mode.after(toggle)
  toggle.disabled = true
  const panel = nav.appendChild(document.createElement('section'))
  panel.className = 'pdf-outline'
  panel.id = 'pdf-outline-' + crypto.randomUUID()
  panel.setAttribute('aria-label', title)
  panel.hidden = true
  toggle.setAttribute('aria-controls', panel.id)
  toggle.setAttribute('aria-expanded', 'false')
  const heading = panel.appendChild(document.createElement('div'))
  const label = document.createElement('strong')
  label.textContent = title
  heading.append(label, pdfButton('X', t('Fechar'), () => close()))
  const message = panel.appendChild(document.createElement('div'))
  message.setAttribute('role', 'status')
  let pdf: PDFDocumentProxy
  let loaded = false, request = 0
  let current: { button: HTMLButtonElement; page: number } | undefined

  function clearCurrent() {
    current?.button.removeAttribute('aria-current')
    current = undefined
  }
  async function jump(button: HTMLButtonElement, destination: Chapter['dest']) {
    const token = ++request
    const target = await chapterTarget(pdf, destination).catch(() => undefined)
    if (signal.aborted || token !== request) return
    if (!target) {
      message.textContent = t('Destino indisponível neste PDF.')
      return
    }
    message.textContent = ''
    clearCurrent()
    current = { button, page: target.page }
    button.setAttribute('aria-current', 'location')
    if (root.clientWidth < 840) close(false)
    show(target.page, target.y)
    root.focus({ preventScroll: true })
  }

  // Create descendants only when their heading is expanded. Closing the
  // sidebar leaves its scroll position and expanded branches intact.
  function tree(chapters: Chapter[]) {
    const list = document.createElement('ul')
    for (const chapter of chapters) {
      const item = list.appendChild(document.createElement('li'))
      const row = item.appendChild(document.createElement('div'))
      const name = chapter.title?.trim() || t('Sem título')
      const link = document.createElement('button')
      link.type = 'button'
      link.className = 'pdf-chapter'
      link.textContent = name
      if (chapter.dest != null) link.onclick = () => void jump(link, chapter.dest)
      if (chapter.items?.length) {
        const expand = row.appendChild(pdfButton('ChevronRight', t('Expandir') + ' · ' + name))
        expand.setAttribute('aria-expanded', 'false')
        let children: HTMLUListElement | undefined
        expand.onclick = () => {
          if (!children) children = item.appendChild(tree(chapter.items))
          else children.hidden = !children.hidden
          expand.title = (children.hidden ? t('Expandir') : t('Recolher')) + ' · ' + name
          expand.setAttribute('aria-label', expand.title)
          expand.setAttribute('aria-expanded', String(!children.hidden))
          expand.replaceChildren(pdfIcon(children.hidden ? 'ChevronRight' : 'ChevronDown'))
        }
        if (!link.onclick) link.onclick = () => expand.click()
      }
      if (!link.onclick) link.disabled = true
      row.append(link)
    }
    return list
  }
  async function open() {
    nav.dispatchEvent(new Event('pdf-close-panel'))
    panel.hidden = false
    toggle.setAttribute('aria-expanded', 'true')
    heading.querySelector('button')!.focus({ preventScroll: true })
    if (loaded) return
    loaded = true
    message.textContent = t('Carregando…')
    try {
      const chapters = await pdf.getOutline()
      if (signal.aborted) return
      message.textContent = chapters?.length ? '' : t('Este PDF não tem sumário.')
      if (chapters?.length) panel.append(tree(chapters))
    } catch {
      loaded = false
      message.textContent = t('Não foi possível ler o sumário deste PDF.')
    }
  }
  function close(focus = true) {
    if (panel.hidden) return false
    request++
    panel.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
    if (focus) toggle.focus({ preventScroll: true })
    return true
  }
  nav.addEventListener('pdf-close-outline', () => close(false), { signal })
  const observer = new ResizeObserver(() => {
    panel.style.maxHeight = Math.max(60, root.clientHeight - nav.offsetHeight - 4) + 'px'
  })
  observer.observe(root)
  observer.observe(nav)
  signal.addEventListener('abort', () => observer.disconnect())
  return {
    ready(file: PDFDocumentProxy) { pdf = file; toggle.disabled = false },
    page(number: number) { if (current && number !== current.page) clearCurrent() },
    close,
  }
}
