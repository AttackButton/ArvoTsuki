import { t } from '../i18n'
import { TextLayer, type PDFDocumentProxy, type PDFPageProxy, type RenderTask } from 'pdfjs-dist'
import { loadPdfDocument } from './pdf-loader'
import type { Reading } from './attachment-reading'
import { pdfMarks } from './pdf-marks'
import { centerPdfInNote, markCenter, type PdfPoint } from './pdf-point'
import type { PdfReturnPoint } from './pdf-return'
import { pdfAppearance, watchPdfNightMode } from './pdf-night'
import { pdfNavigation } from './pdf-navigation'
import { pdfSearch } from './pdf-search'
import { pdfOcrPanel } from './pdf-ocr-panel'
import { restoreSelectionGaps } from './pdf-text-lines'
import { onOcrRescan } from './ocr-events'
import { pdfOutline } from './pdf-outline'
import './pdf-navigation.css'

interface PageControls {
  pinned?: number
  thumbnail?: boolean
  onPage(current: number, max: number, resume?: number): void
}

interface CardReading {
  resume?: PdfReturnPoint
  onRead(point: PdfReturnPoint): void
}

interface PageView {
  page?: PDFPageProxy
  paint?: RenderTask
  text?: TextLayer
  stopNight?: () => void
  overlay?: HTMLElement
  ready?: Promise<void>
}

export function openPDF(root: HTMLElement, bytes: Uint8Array<ArrayBuffer>, reading?: Reading, options?: PageControls | CardReading) {
  const loading = loadPdfDocument(bytes)

  const controls = options && 'onPage' in options ? options : undefined
  const card = options && 'onRead' in options ? options : undefined
  let fingerprint: string | null = null
  const thumbnail = !!controls?.thumbnail
  const abort = new AbortController()
  const { signal } = abort
  const viewer = root.appendChild(document.createElement('div'))
  viewer.className = 'document-pdf'
  const nav = viewer.appendChild(document.createElement('div'))
  nav.className = 'document-pdf-nav'
  const pages = viewer.appendChild(document.createElement('div'))
  pages.className = 'pdf-pages'
  const slots: HTMLElement[] = [] // One-based, like PDF.js.
  const mounted = new Map<number, PageView>()
  let pdf: PDFDocumentProxy | undefined
  let current = 0, continuous = !thumbnail
  let resume: number | undefined
  let top = 0, fraction = 0, scheduled = 0
  let columnWidth = 0, visibleHeight = 0
  let targetY: number | undefined
  let pending: PdfPoint | undefined
  let visit = 0
  const navigation = !thumbnail && pdfNavigation(root, nav, pages, !!controls, {
    jump: show, zoom, mode, search: () => search?.open(),
    dismiss: (): boolean => !!(appearance?.close() || review?.close() || search?.close() || outline?.close()),
  }, signal)
  const outline = navigation ? pdfOutline(root, nav, navigation.mode, show, signal) : undefined
  const marks = reading && pdfMarks(nav, pages, reading, showPoint)
  const tools = document.createElement('div')
  tools.className = 'pdf-nav-options'
  const search = thumbnail ? undefined : pdfSearch(root, pages, tools, () => pdf, show, signal, !!reading)
  const review = !thumbnail && reading?.ref ? pdfOcrPanel(root, tools, reading.ref.src, () => pdf, signal) : undefined
  if (review && search) onOcrRescan(change => {
    if (change && change.src === reading?.ref.src) search.refresh(change.page)
  }, signal)
  if (search) nav.addEventListener('pdf-open-search', event => {
    const { page, query } = (event as CustomEvent).detail
    if (!pdf || !Number.isInteger(page) || !slots[page] || typeof query !== 'string' || !query.trim()) return
    show(page, undefined, false)
    search.find(query, page)
  }, { signal })
  const appearance = thumbnail ? undefined : pdfAppearance(viewer, tools, signal)
  if (search && appearance) nav.append(tools, search.panel, appearance.panel)
  if (review) nav.append(review.panel)

  function fitText(view: PageView) {
    const overlay = view.overlay
    if (overlay?.offsetWidth) overlay.style.transform = 'scale(' + overlay.parentElement!.clientWidth / overlay.offsetWidth + ')'
  }

  function unmount(number: number, view: PageView) {
    mounted.delete(number)
    view.stopNight?.()
    view.paint?.cancel()
    view.text?.cancel()
    view.page?.cleanup()
    const frame = slots[number]
    frame.classList.remove('document-pdf-page')
    frame.removeAttribute('data-rendered')
    frame.replaceChildren()
  }

  async function render(number: number, view: PageView) {
    const frame = slots[number]
    const active = () => mounted.get(number) === view
    try {
      const page = await pdf!.getPage(number)
      if (!active()) return
      view.page = page
      const natural = page.getViewport({ scale: 1 })
      // Preserve the visible page when a neighbouring slot turns out to
      // have a different paper size or orientation from the first page.
      const before = slots[current].offsetTop
      frame.style.aspectRatio = natural.width + ' / ' + natural.height
      if (number === current && targetY != null) position(frame.offsetTop + pageOffset(frame, targetY))
      else if (slots[current].offsetTop !== before) position(top + slots[current].offsetTop - before)
      const viewport = page.getViewport({ scale: Math.min((thumbnail ? 512 : 1600) / natural.width, 3000 / natural.height) })
      const canvas = frame.appendChild(document.createElement('canvas'))
      canvas.setAttribute('aria-label', t('Página') + ' ' + number)
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      canvas.className = 'pdf-painting'
      view.paint = page.render({ canvas, viewport, recordImages: !thumbnail })
      await view.paint.promise
      if (!active()) return
      if (!thumbnail) view.stopNight = watchPdfNightMode(canvas, page.imageCoordinates, viewer)
      canvas.classList.remove('pdf-painting')
      if (thumbnail) return

      const overlay = view.overlay = frame.appendChild(document.createElement('div'))
      overlay.className = 'document-pdf-overlay'
      overlay.style.width = viewport.width + 'px'
      overlay.style.height = viewport.height + 'px'
      const layer = overlay.appendChild(document.createElement('div'))
      layer.className = 'pdf-text-layer'
      layer.style.setProperty('--total-scale-factor', String(viewport.scale * page.userUnit))
      view.text = new TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport })
      fitText(view)
      await view.text.render().catch(() => {}) // Scans may have no usable text.
      if (!active()) return
      if (viewport.viewBox) restoreSelectionGaps(layer, viewport.viewBox[3] - viewport.viewBox[1])
      frame.toggleAttribute('data-rendered', true)
      marks?.paint()
      search?.rendered(number)
    } catch {
      if (active()) frame.textContent = t('Não foi possível exibir esta página.')
    }
  }
  function mount(number: number) {
    const existing = mounted.get(number)
    if (existing) return existing.ready
    const view: PageView = {}
    mounted.set(number, view)
    slots[number].classList.add('document-pdf-page')
    return view.ready = render(number, view)
  }

  // The sticky toolbar consumes the same space before and over the pages.
  // All vertical coordinates here are local CSS pixels, even in a zoomed note.
  function height() { return Math.max(1, root.clientHeight - nav.offsetHeight) }
  function at(y: number) {
    if (!continuous) return current
    let lo = 1, hi = slots.length - 1
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if (slots[mid].offsetTop <= y) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  function updateVisible() {
    if (!current || signal.aborted) return
    const task = mount(current)
    const visible = continuous && root.clientWidth > 0
    const first = visible ? Math.max(1, at(root.scrollTop) - 1) : current
    const last = visible ? Math.min(slots.length - 1, at(root.scrollTop + height()) + 1) : current
    const selection = root.ownerDocument.getSelection()
    for (const [number, view] of mounted) {
      if (number === current || (first <= number && number <= last)) continue
      const frame = slots[number]
      if (continuous && selection && !selection.isCollapsed && selection.containsNode(frame, true)) continue
      unmount(number, view)
    }
    for (let number = first; number <= last; number++) mount(number)
    return task
  }
  function position(y: number) {
    columnWidth = pages.clientWidth
    visibleHeight = height()
    root.scrollTop = y
    top = root.scrollTop
    const frame = slots[current]
    // Keep the requested reading point when a narrow column fits the last
    // page entirely. Its clamped scrollTop can be well above that page.
    if (frame.offsetHeight) fraction = (Math.max(y, top) - frame.offsetTop) / frame.offsetHeight
  }
  function activate(number: number, remember: boolean) {
    outline?.page(number)
    slots[current]?.removeAttribute('data-current')
    current = number
    review?.update(number)
    slots[number].toggleAttribute('data-current', true)
    if (navigation) navigation.page(current, pdf!.numPages)
    marks?.page(number, remember)
    if (remember) resume = number
    if (fingerprint) card?.onRead({ page: number, fingerprint })
    controls?.onPage(number, pdf!.numPages, resume)
  }
  function pageOffset(frame: HTMLElement, y?: number) {
    return y == null ? 0 : Math.max(0, y * frame.offsetHeight - height() * .25)
  }
  function show(number: number, y?: number, remember = true) {
    if (!pdf || !Number.isInteger(number) || !slots[number] || signal.aborted) return
    visit++
    activate(number, remember)
    const frame = slots[number]
    targetY = y != null && Number.isFinite(y) ? Math.max(0, Math.min(1, y)) : undefined
    position(frame.offsetTop + pageOffset(frame, targetY))
    return updateVisible()
  }
  function showPoint(point: PdfPoint, remember = false) {
    if (signal.aborted || point.signal?.aborted || !Number.isInteger(point.page)) return
    if (!pdf) {
      pending = point
      return
    }
    if (root.clientWidth < 665) nav.dispatchEvent(new Event('pdf-close-panel'))
    if (root.clientWidth < 840) outline?.close(false)
    const mark = marks?.find(point.id)
    const number = mark?.page ?? point.page
    const task = show(number, mark?.point?.[1] ?? mark?.boxes[0]?.[1], remember)
    if (!task) return
    const request = visit
    // Wait for PDF.js, the text layer and the card's loading label to settle.
    // A later page choice, scroll or zoom supersedes this navigation.
    void task.then(() => requestAnimationFrame(() => {
      if (signal.aborted || point.signal?.aborted || request !== visit || !root.isConnected || !root.clientWidth) return
      const frame = slots[number]
      if (!frame.hasAttribute('data-rendered')) return
      const room = height()
      const center = mark && markCenter(mark, frame.clientWidth, frame.clientHeight, room)
      if (center) {
        const left = nav.querySelector<HTMLElement>('.pdf-outline:not([hidden])')?.offsetWidth ?? 0
        const right = nav.querySelector<HTMLElement>('.pdf-side')?.offsetWidth ?? 0
        root.scrollLeft = pages.offsetLeft + center.x - (root.clientWidth + left - right) / 2
        position(frame.offsetTop + center.y - room / 2)
        updateVisible()
      }
      centerPdfInNote(root, frame, center?.y ?? Math.min(frame.clientHeight, room) / 2)
      root.focus({ preventScroll: true })
      if (mark) marks?.pulse(mark.id)
    }))
    return task
  }
  function scrolled() {
    scheduled = 0
    if (!current || signal.aborted || !root.clientWidth || root.scrollTop === top) return
    // Chromium can clamp scrollTop before ResizeObserver runs. The resulting
    // scroll event is a layout adjustment, not a request to change page.
    if (pages.clientWidth !== columnWidth || height() !== visibleHeight) return refreshSize()
    visit++
    targetY = undefined
    const number = root.scrollTop + root.clientHeight >= root.scrollHeight - 1 && continuous && root.scrollHeight > 0
      ? slots.length - 1 : at(root.scrollTop + height() * .3)
    if (number !== current) activate(number, true)
    position(root.scrollTop)
    updateVisible()
  }
  root.addEventListener('scroll', () => {
    if (!scheduled) scheduled = requestAnimationFrame(scrolled)
  }, { signal, passive: true })

  function mode(enabled: boolean) {
    continuous = enabled
    pages.toggleAttribute('data-single', !enabled)
    refreshSize()
  }
  function zoom(percent: number, point?: { clientX: number; clientY: number }) {
    if (!current || !root.clientWidth) return
    visit++
    targetY = undefined
    const bounds = root.getBoundingClientRect()
    const ratio = root.offsetWidth / bounds.width
    const x = point ? (point.clientX - bounds.left) * ratio : root.clientWidth / 2
    const y = point ? Math.max(0, (point.clientY - bounds.top) * ratio - nav.offsetHeight) : height() / 2
    const frame = slots[at(root.scrollTop + y)]
    const fx = (root.scrollLeft + x - pages.offsetLeft) / pages.offsetWidth
    const fy = (root.scrollTop + y - frame.offsetTop) / frame.offsetHeight
    viewer.style.width = Math.max(percent, 100) + '%'
    pages.style.width = Math.min(percent, 100) + '%'
    root.scrollLeft = fx * pages.offsetWidth + pages.offsetLeft - x
    position(frame.offsetTop + fy * frame.offsetHeight - y)
    for (const view of mounted.values()) fitText(view)
    updateVisible()
  }
  function refreshSize() {
    if (!current || signal.aborted || !root.clientWidth) return
    const frame = slots[current]
    position(frame.offsetTop + fraction * frame.offsetHeight)
    for (const view of mounted.values()) fitText(view)
    updateVisible()
  }
  const size = new ResizeObserver(refreshSize)
  if (!thumbnail) {
    size.observe(root)
    size.observe(nav)
    // A docked annotations panel can resize only the page column.
    size.observe(pages)
  }
  const ready = loading.promise.then(async file => {
    if (signal.aborted) return
    const valid = (number?: number): number is number => !!number && Number.isInteger(number) && number > 0 && number <= file.numPages
    const lastPage = await marks?.load()
    if (signal.aborted) return
    if (valid(lastPage)) resume = lastPage
    // A URL may now serve a different PDF. Verify the document only after
    // the user asks to reopen it, and give explicit link targets precedence.
    if (card && (!marks || lastPage !== undefined)) fingerprint = file.fingerprints[1] ?? file.fingerprints[0]
    const previous = card?.resume
    const pin = previous ? (previous.fingerprint === fingerprint ? previous.page : 1) : controls?.pinned
    const requested = pending && !pending.signal?.aborted ? pending.page : undefined
    const initial = valid(requested) ? requested : valid(pin) ? pin : reading?.preferences()?.pdfResume === false ? 1 : resume ?? 1
    const sample = await file.getPage(initial).catch(() => undefined)
    if (signal.aborted) return
    pdf = file
    outline?.ready(file)
    const natural = sample?.getViewport({ scale: 1 })
    if (natural) pages.style.setProperty('--pdf-paper', natural.width + ' / ' + natural.height)
    for (let number = thumbnail ? initial : 1; number <= (thumbnail ? initial : file.numPages); number++) {
      const frame = slots[number] = pages.appendChild(document.createElement('div'))
      frame.className = 'pdf-page-slot'
      frame.dataset.page = String(number)
    }
    const first = pending && !pending.signal?.aborted && valid(pending.page)
      ? showPoint(pending) : show(initial, undefined, false)
    pending = undefined
    search?.ready()
    await first
  }).catch(error => {
    if (signal.aborted) return
    if (error?.name === 'PasswordException') throw Error(t('Este PDF exige uma senha. Você pode abri-lo no aplicativo padrão.'))
    throw Error(t('Não foi possível exibir o PDF.'))
  })
  return {
    ready,
    showPoint,
    showPage(number: number, remember = true) { show(number, undefined, remember) },
    destroy() {
      abort.abort()
      cancelAnimationFrame(scheduled)
      marks?.destroy()
      size.disconnect()
      for (const [number, view] of mounted) unmount(number, view)
      void loading.destroy()
    },
  }
}
