import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { t } from '../i18n'
import type { DesktopAPI } from '../shared/api'
import { isLocalPdf } from '../shared/document-file'
import type { OcrResult } from '../shared/ocr'
import { insertionPoint, maskMixedPage, pdfSource, usableReplacement, type PdfSource } from './pdf-ocr-layout'

type PdfOcrApi = Pick<DesktopAPI, 'recognizePdfPage' | 'cancelPdfOcr'>
type PdfReadApi = Pick<DesktopAPI, 'readDocument' | 'cancelDocumentRead'>
type Progress = (page: number, total: number) => void
export interface PdfPageText {
  text: string
  words?: OcrResult['words']
  partial?: boolean
  cached?: boolean
  emptyOcr?: boolean
  inserted?: { from: number; to: number }
}

export async function withPdfDocument<T>(bytes: Uint8Array<ArrayBuffer>, signal: AbortSignal,
  run: (file: PDFDocumentProxy) => Promise<T>): Promise<T> {
  const { loadPdfDocument } = await import('./pdf-loader')
  signal.throwIfAborted()
  const loading = loadPdfDocument(bytes)
  // PDF.js can terminate its worker without settling every pending page
  // promise. Always let a superseding search release this document.
  let stop!: () => void
  const aborted = new Promise<never>((_, reject) => { stop = () => reject(signal.reason) })
  signal.addEventListener('abort', stop, { once: true })
  try {
    const scan = loading.promise.then(file => {
      signal.throwIfAborted()
      return run(file)
    })
    return await Promise.race([scan, aborted])
  } finally {
    signal.removeEventListener('abort', stop)
    await loading.destroy()
  }
}

// Scans may have a selectable page number or running header. Keep that text
// but omit it from the raster so a footer never appears twice in search.
async function raster(page: PDFPageProxy, signal: AbortSignal, source: PdfSource) {
  const imagesOnly = source.mode === 'margins' || source.mode === 'mixed'
  signal.throwIfAborted()
  const natural = page.getViewport({ scale: 1 })
  const { width, height } = natural
  if (!(width > 0 && height > 0 && Number.isFinite(width * height))) throw Error('Invalid PDF page size')
  const scale = Math.min(4, 4096 / Math.max(width, height), Math.sqrt(3_000_000 / (width * height)))
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  try {
    let operationsFilter
    if (imagesOnly) {
      const { OPS } = await import('pdfjs-dist')
      signal.throwIfAborted()
      const text = new Set([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText])
      operationsFilter = (index: number, list: { fnArray: number[] }) => !text.has(list.fnArray[index])
    }
    const task = page.render({ canvas, viewport, recordImages: imagesOnly, operationsFilter })
    const stop = () => task.cancel()
    signal.addEventListener('abort', stop, { once: true })
    try {
      await task.promise
    } finally {
      signal.removeEventListener('abort', stop)
    }
    signal.throwIfAborted()
    if (imagesOnly && !page.imageCoordinates?.length) return
    if (source.mode === 'mixed' && !maskMixedPage(canvas, page.imageCoordinates, source.spans!)) return
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw Error('PDF rasterization failed')
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    canvas.width = canvas.height = 0
  }
}

async function recognizePage(page: PDFPageProxy, api: PdfOcrApi, signal: AbortSignal, source: PdfSource, rescan: boolean, onOcr?: () => void) {
  const bytes = await raster(page, signal, source)
  signal.throwIfAborted()
  if (!bytes) return
  onOcr?.()
  signal.throwIfAborted()
  const requestId = crypto.randomUUID()
  const cancel = () => { void api.cancelPdfOcr(requestId).catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const result = await api.recognizePdfPage(bytes, requestId, rescan)
    signal.throwIfAborted()
    return result
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

export async function readPdfPageText(page: PDFPageProxy, api: PdfOcrApi | undefined,
  signal: AbortSignal, onOcr?: () => void, rescan = false, forReview = false): Promise<PdfPageText> {
  const source = await pdfSource(page, signal, !!api, forReview)
  const { text, mode } = source
  if (!api || mode === 'native') return { text }
  try {
    const ocr = await recognizePage(page, api, signal, source, rescan, onOcr)
    if (!ocr) return { text }
    if (mode === 'scan') return ocr
    if (mode === 'damaged') return usableReplacement(text, ocr) ? ocr : { text, partial: true }
    const offset = insertionPoint(source, ocr)
    const prefix = text.slice(0, offset) + (offset === text.length ? '\n' : '')
    const suffix = offset < text.length ? '\n' + text.slice(offset) : ''
    return {
      ...(ocr.cached && { cached: true }),
      ...(!ocr.text.trim() && { emptyOcr: true }),
      ...(suffix && { inserted: { from: offset, to: offset + ocr.text.length + 1 } }),
      text: prefix + ocr.text + suffix,
      words: ocr.words.map(word => ({ ...word, from: word.from + prefix.length, to: word.to + prefix.length })),
    }
  } catch (error) {
    if (!text.trim() || signal.aborted) throw error
    return { text, partial: true }
  }
}

// A PDF may be much larger than the cache. Hold one raster at a time and
// always release the worker, including when cancelled between pages.
async function visitPdfPages(api: PdfReadApi, src: string, signal: AbortSignal,
  pages: readonly number[] | undefined, onProgress: Progress | undefined,
  visit: (page: PDFPageProxy, number: number) => Promise<void>) {
  signal.throwIfAborted()
  if (!isLocalPdf(src)) throw Error(t('Escolha um documento PDF, Markdown ou TXT.'))
  const id = crypto.randomUUID()
  const cancel = () => { void api.cancelDocumentRead(id).catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  const doc = await api.readDocument(src, id).finally(() => signal.removeEventListener('abort', cancel))
  signal.throwIfAborted()
  if (doc.format !== 'pdf') throw Error(t('O conteúdo do arquivo não corresponde ao formato PDF.'))
  return withPdfDocument(doc.bytes, signal, async file => {
    const total = pages?.length ?? file.numPages
    let failed = 0
    for (let i = 0; i < total; i++) {
      signal.throwIfAborted()
      const number = pages ? pages[i] : i + 1
      onProgress?.(i + 1, total)
      signal.throwIfAborted()
      try {
        const page = await file.getPage(number)
        try {
          signal.throwIfAborted()
          await visit(page, number)
        } finally { page.cleanup() }
      } catch {
        signal.throwIfAborted()
        failed++
      }
    }
    return { total, failed }
  })
}

// The cache has always used the rendered PNG digest. A matching page can
// therefore be found even if it was read before OCR management was added.
export async function inspectPdfOcr(api: PdfReadApi, src: string, signal: AbortSignal, onProgress?: Progress,
  only?: ReadonlySet<number>) {
  const pages: { page: number; hash: string }[] = []
  if (only?.size === 0) return { pages, total: 0, failed: 0 }
  const stats = await visitPdfPages(api, src, signal, only && [...only], onProgress, async (page, number) => {
    const source = await pdfSource(page, signal, true)
    if (source.mode === 'native') return
    const bytes = await raster(page, signal, source)
    signal.throwIfAborted()
    if (!bytes) return
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    signal.throwIfAborted()
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    pages.push({ page: number, hash })
  })
  return { ...stats, pages }
}

export async function scanPdfOcr(api: PdfReadApi & PdfOcrApi, src: string, signal: AbortSignal,
  pages: readonly number[], onProgress?: Progress) {
  if (!pages.length) return { done: 0, failed: 0 }
  const { total, failed } = await visitPdfPages(api, src, signal, [...new Set(pages)], onProgress, async page => {
    const result = await readPdfPageText(page, api, signal)
    if (!result.words || result.partial) throw Error(t('Não foi possível reconhecer o texto desta página.'))
  })
  return { done: total - failed, failed }
}
