import { readPdfPageText, withPdfDocument } from '../editor/pdf-ocr'
import type { DesktopAPI, PageSearchHit, PageSearchResponse } from '../shared/api'
import { isLocalPdf } from '../shared/document-file'
import { entrySnippet } from '../shared/search-content'
import { searchMatches } from '../shared/search-text'

export type PdfSearchApi = Pick<DesktopAPI, 'readDocument' | 'cancelDocumentRead' | 'recognizePdfPage' | 'cancelPdfOcr'>

// Keep only the text of complete documents while the find bar stays open.
// Refining a query need not re-render hundreds of pages to check raster hashes.
const maxTextSize = 4_000_000
export class PdfSearchCache {
  private entries = new Map<string, { pages: string[]; size: number }>()
  private size = 0

  get(key: string) { return this.entries.get(key)?.pages }
  put(key: string, pages: string[], size: number) {
    if (size > maxTextSize || this.entries.has(key)) return
    this.size += size
    this.entries.set(key, { pages, size })
    while (this.size > maxTextSize || this.entries.size > 64) {
      const oldest = this.entries.keys().next().value!
      this.size -= this.entries.get(oldest)!.size
      this.entries.delete(oldest)
    }
  }
}

// Group references to a shared attachment before opening it. Keep one PDF
// and one raster in flight. Publish early matches while reading later pages.
export async function searchPdfAttachments(api: PdfSearchApi, candidates: PageSearchResponse,
  term: string, signal: AbortSignal, cache: PdfSearchCache, update: (matches: PageSearchHit[]) => void) {
  const documents = new Map<string, PageSearchHit[]>()
  for (const hit of candidates.results) {
    if (!isLocalPdf(hit.pdfSrc)) continue
    const refs = documents.get(hit.pdfSrc) ?? []
    refs.push(hit)
    documents.set(hit.pdfSrc, refs)
  }
  let failed = candidates.unreadable > 0
  const results: PageSearchHit[] = []
  for (const [src, refs] of documents) {
    signal.throwIfAborted()
    const id = crypto.randomUUID()
    const cancel = () => { void api.cancelDocumentRead(id).catch(() => {}) }
    try {
      signal.addEventListener('abort', cancel, { once: true })
      const doc = await api.readDocument(src, id)
      signal.throwIfAborted()
      if (doc.format !== 'pdf') { failed = true; continue }
      const key = new Uint8Array(await crypto.subtle.digest('SHA-256', doc.bytes)).join('.')
      signal.throwIfAborted()
      function collect(text: string, pdfPage: number) {
        if (!searchMatches(text, term).next().value) return
        const snippet = entrySnippet({ kinds: ['pdf'], text }, term)
        for (const ref of refs) {
          results.push({ ...ref, pdfPage, snippet })
          if (results.length >= 1000) break
        }
      }
      const cached = cache.get(key)
      if (cached) {
        const start = results.length
        for (let i = 0; i < cached.length && results.length < 1000; i++) collect(cached[i], i + 1)
        if (results.length > start) update(results.slice())
        if (results.length >= 1000) return true
        continue
      }
      await withPdfDocument(doc.bytes, signal, async file => {
        const pages: string[] = []
        let size = 0
        for (let i = 1; i <= file.numPages; i++) {
          signal.throwIfAborted()
          const page = await file.getPage(i).catch(() => undefined)
          if (!page) { signal.throwIfAborted(); failed = true; continue }
          try {
            const data = await readPdfPageText(page, api, signal)
            signal.throwIfAborted()
            const text = data.text.replaceAll('\n', ' ')
            size += text.length + 32
            if (data.partial) failed = true
            else if (size <= maxTextSize) pages.push(text)
            const start = results.length
            collect(text, i)
            if (results.length > start) update(results.slice())
            if (results.length >= 1000) return
          } catch {
            signal.throwIfAborted()
            failed = true
          } finally { page.cleanup() }
        }
        if (pages.length === file.numPages) cache.put(key, pages, size)
      })
      if (results.length >= 1000) return true
    } catch {
      signal.throwIfAborted()
      failed = true
    } finally { signal.removeEventListener('abort', cancel) }
  }
  return failed
}
