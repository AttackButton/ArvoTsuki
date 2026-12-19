import type { PDFDocumentProxy } from 'pdfjs-dist'
import { t } from '../i18n'
import { searchMatches } from '../shared/search-text'
import { onOcrCleared } from './ocr-events'
import { pdfButton } from './pdf-icon'
import { readPdfPageText, type PdfPageText } from './pdf-ocr'
import { pdfWorkspace } from './pdf-workspace'

interface Result extends PdfPageText { page: number; count: number }
interface Match { from: number; to: number }

// A line break separates words when searching, but PDF.js renders it as a
// <br>, which has no offset in the text nodes of the selection layer.
export function pdfMatchRange(layer: Element, text: string, match: Match, inserted?: Match) {
  // A scan inserted before a selectable caption isn't a DOM text node.
  const offset = (index: number) => {
    const before = inserted && inserted.from < index
      ? text.slice(0, inserted.from) + text.slice(inserted.to, index)
      : text.slice(0, index)
    return before.replaceAll('\n', '').length
  }
  const from = offset(match.from), to = offset(match.to)
  const doc = layer.ownerDocument
  const range = doc.createRange()
  const walker = doc.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
  let start = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const end = start + (node.nodeValue?.length ?? 0)
    if (from >= start && from < end) range.setStart(node, from - start)
    if (to > start && to <= end) {
      range.setEnd(node, to - start)
      return range
    }
    start = end
  }
}

function* matches(text: string, query: string) {
  yield* searchMatches(text.replaceAll('\n', ' '), query)
}

export function pdfSearch(root: HTMLElement, pages: HTMLElement, tools: HTMLElement,
  documentFile: () => PDFDocumentProxy | undefined,
  show: (page: number, y?: number, remember?: boolean) => void,
  signal: AbortSignal,
  local = false,
) {
  const panel = document.createElement('div')
  panel.className = 'pdf-search'
  panel.hidden = true
  const toggle = pdfButton('Search', t('Buscar neste PDF'), () => panel.hidden ? open() : close())
  toggle.title += ' (Ctrl+F)'
  toggle.setAttribute('aria-expanded', 'false')
  tools.append(toggle)
  const input = panel.appendChild(document.createElement('input'))
  input.type = 'search'
  input.placeholder = t('Neste PDF')
  input.setAttribute('aria-label', t('Buscar neste PDF'))
  const count = panel.appendChild(document.createElement('span'))
  count.setAttribute('role', 'status')
  const progress = panel.appendChild(document.createElement('span'))
  progress.hidden = true
  const previous = pdfButton('ChevronUp', t('Ocorrência anterior'), () => move(-1))
  const next = pdfButton('ChevronDown', t('Próxima ocorrência'), () => move(1))
  const list = pdfButton('List', t('Resultados neste PDF'), () => expand(!!results.hidden))
  const results = document.createElement('div')
  results.className = 'pdf-results'
  panel.append(previous, next, list, pdfButton('X', t('Fechar'), () => close()), results)
  let records: Result[] = []
  let total = 0, index = 0, timer = 0
  let scanning: AbortController | undefined
  let active: { record: Result; match: Match } | undefined
  let query = ''
  let cacheKey = ''
  const cache = new Map<number, PdfPageText>()
  function ocrOptions() {
    const workspace = local ? pdfWorkspace() : undefined
    const prefs = workspace?.preferences()
    return prefs?.enablePdfOCR ? { api: workspace?.api, key: prefs.ocrLanguages.join('+') } : { api: undefined, key: '' }
  }
  function expand(show: boolean) {
    results.hidden = !show || !records.length
    list.setAttribute('aria-expanded', String(!results.hidden))
  }
  function update() {
    count.textContent = total ? (index + 1) + ' ' + t('de') + ' ' + total : ''
    previous.disabled = next.disabled = total < 2
    list.disabled = !total
  }
  function reset() {
    window.clearTimeout(timer)
    scanning?.abort()
    scanning = undefined
    progress.hidden = true
    index = total = 0
    records = []
    active = undefined
    pendingPage = undefined
    results.replaceChildren()
    expand(false)
    clearHits()
    update()
  }
  function clearHits() {
    pages.querySelectorAll('.pdf-search-hit').forEach(hit => hit.remove())
  }
  function open() {
    panel.hidden = false
    toggle.setAttribute('aria-expanded', 'true')
    input.focus({ preventScroll: true })
    input.select()
  }
  function find(term: string, page: number) {
    reset()
    input.value = query = term.trim()
    open()
    void run(page)
  }
  function close(focus = true) {
    if (panel.hidden) return false
    reset()
    cache.clear()
    panel.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
    input.value = query = ''
    if (focus) root.focus({ preventScroll: true })
    return true
  }
  function paint(page: number, jump = false) {
    if (!active || active.record.page !== page) return
    const frame = pages.querySelector<HTMLElement>('[data-page="' + page + '"]')
    const layer = frame?.querySelector('.pdf-text-layer')
    if (!frame || !layer) return
    const { record, match } = active
    const boxes = record.words?.filter(word => word.from < match.to && match.from < word.to) ?? []
    clearHits()
    const bounds = frame.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    // PDF.js supplies selectable ranges for digital text. Scans instead have
    // word boxes relative to the entire original page, independent of zoom.
    const highlights = boxes.length ? boxes :
      Array.from(pdfMatchRange(layer, record.text, match, record.inserted)?.getClientRects() ?? [], rect => ({
        x: (rect.left - bounds.left) / bounds.width, y: (rect.top - bounds.top) / bounds.height,
        width: rect.width / bounds.width, height: rect.height / bounds.height,
      }))
    let first: HTMLElement | undefined
    for (const { x, y, width, height } of highlights) {
      if (!width || !height) continue
      const marker = frame.appendChild(document.createElement('div'))
      marker.className = 'pdf-search-hit'
      first ??= marker
      Object.assign(marker.style, {
        left: x * 100 + '%', top: y * 100 + '%', width: width * 100 + '%', height: height * 100 + '%',
      })
    }
    if (jump && first) {
      const rect = first.getBoundingClientRect()
      show(page, (rect.top - bounds.top) / bounds.height, false)
      const viewport = root.getBoundingClientRect()
      if (rect.left < viewport.left || rect.right > viewport.right) {
        root.scrollLeft += (rect.left - viewport.left) * root.offsetWidth / viewport.width - 24
      }
    }
  }
  let pendingPage: number | undefined
  function move(delta: number) {
    if (!total) return
    index = (index + delta + total) % total
    update()
    let offset = index
    for (const record of records) {
      if (offset >= record.count) { offset -= record.count; continue }
      for (const match of matches(record.text, query)) {
        if (offset-- > 0) continue
        active = { record, match }
        clearHits()
        pendingPage = record.page
        show(record.page, undefined, false)
        if (pages.querySelector('[data-page="' + record.page + '"][data-rendered]')) rendered(record.page)
        return
      }
    }
  }
  function rendered(page: number) {
    paint(page, pendingPage === page)
    if (pendingPage === page) pendingPage = undefined
  }
  function ready() {
    if (!panel.hidden && query && !total) {
      window.clearTimeout(timer)
      void run()
    }
  }
  async function run(firstPage = 1) {
    const file = documentFile()
    if (!file || !query || signal.aborted) return
    scanning?.abort()
    scanning = new AbortController()
    const request = scanning.signal
    const { api: ocr, key } = ocrOptions()
    if (key !== cacheKey) {
      cache.clear()
      cacheKey = key
    }
    let hasText = false, failed = false
    // When following a library result, start with that page so an earlier
    // scan cannot delay navigation. Continue in page order, wrapping once.
    for (let i = 0; i < file.numPages; i++) {
      const page = (firstPage - 1 + i) % file.numPages + 1
      let data = cache.get(page)
      if (!data) {
        try {
          const source = await file.getPage(page)
          try {
            data = await readPdfPageText(source, ocr, request, () => {
              progress.hidden = false
              progress.textContent = 'OCR ' + (i + 1) + ' / ' + file.numPages
            })
          } finally {
            if (!pages.querySelector('.document-pdf-page[data-page="' + page + '"]')) source.cleanup?.()
          }
          if (request.aborted) return
          if (data.partial) failed = true
          else {
            if (cache.size >= 96) cache.delete(cache.keys().next().value!)
            cache.set(page, data)
          }
        } catch {
          if (request.aborted) return
          failed = true
          data = { text: '' }
        }
      }
      progress.hidden = true
      const { text } = data
      if (text.trim()) hasText = true
      const start = total
      let example = ''
      for (const match of matches(text, query)) {
        if (!example) example = text.slice(Math.max(0, match.from - 28), match.to + 48).replace(/\s+/g, ' ')
        total++
      }
      if (total > start) {
        records.push({ page, count: total - start, ...data })
        const item = results.appendChild(document.createElement('button'))
        item.type = 'button'
        item.textContent = t('Pág.') + ' ' + page + ' · ' + example
        item.onclick = () => { move(start - index); expand(false) }
        if (!start) move(0)
        update()
      }
      if (!total) count.textContent = (i + 1) + ' / ' + file.numPages + '…'
      // A cached document can have thousands of pages. Yield even if all
      // text is already in memory, so a new query can supersede this one.
      if (i % 24 === 23) await new Promise(resolve => setTimeout(resolve, 0))
      if (request.aborted) return
    }
    scanning = undefined
    if (total && failed) {
      progress.textContent = t('Não foi possível ler todas as páginas.')
      progress.hidden = false
    }
    if (!total) count.textContent = failed ? t('Não foi possível ler todas as páginas.') :
      hasText ? t('Nenhum resultado.') : t('PDF sem texto pesquisável.')
  }
  input.oninput = () => {
    reset()
    query = input.value.trim()
    if (query) {
      count.textContent = t('Carregando…')
      timer = window.setTimeout(() => void run(), 180)
    }
  }
  input.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    if (!total && query && !scanning) {
      reset()
      void run()
    } else move(event.shiftKey ? -1 : 1)
  }
  input.onclick = () => expand(true)
  root.closest('figure')?.addEventListener('document-preferences', () => {
    if (panel.hidden || !query || ocrOptions().key === cacheKey) return
    reset()
    void run()
  }, { signal })
  root.ownerDocument.addEventListener('pointerdown', event => {
    if (!results.hidden && !panel.contains(event.target as Node)) expand(false)
  }, { signal, capture: true })
  if (local) onOcrCleared(pdfs => { if (pdfs && cacheKey) close(false) }, signal)
  signal.addEventListener('abort', () => { window.clearTimeout(timer); scanning?.abort(); cache.clear() })
  reset()
  function refresh(page: number) {
    cache.delete(page)
    if (panel.hidden || !query) return
    reset()
    void run(page)
  }
  return { panel, open, close, rendered, ready, find, refresh }
}
