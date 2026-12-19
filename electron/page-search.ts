import { t } from '../src/i18n'
import { readFile, stat } from 'node:fs/promises'
import type { DesktopAPI, PageSearchHit, PageSearchQuery, PageSearchResponse, SearchPeriod, SearchScope, TreeItem } from '../src/shared/api'
import { namesakeLabels, pagesInTabOrder } from '../src/shared/tree'
import { tagMatches, type Tag } from '../src/shared/tags'
import { searchMatches } from '../src/shared/search-text'
import { isOCRImage } from '../src/shared/image-asset'
import { isLocalPdf } from '../src/shared/document-file'
import { entryMatches, entrySnippet, locationCandidate, objectKinds, searchKinds, type SearchEntry, type SearchKind } from '../src/shared/search-content'
import { readSearchDocument } from './search-document'
import { OCRUnavailableError } from './image-ocr'
import { withoutPageDate } from './page-date-header'
import { isId } from './preferences'

export type SearchTreeItem = TreeItem & { createdAt: string | null }

interface SearchDocument { text: string; images: string[]; pdfs?: string[]; entries?: SearchEntry[] }

// Check inode and nanosecond timestamps as external editors can replace a file
// without using the API. Limit both cache memory and the number of empty entries.
export class SearchTextCache {
  private entries = new Map<string, { stamp: string; document: SearchDocument; size: number }>()
  private size = 0

  async read(path: string, signal?: AbortSignal) {
    const info = await stat(path, { bigint: true })
    signal?.throwIfAborted()
    const stamp = [info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
    const cached = this.entries.get(path)
    if (cached?.stamp === stamp) {
      this.entries.delete(path)
      this.entries.set(path, cached)
      return cached.document
    }
    const bytes = await readFile(path, { signal })
    signal?.throwIfAborted()
    const markdown = withoutPageDate(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)).replace(/^\uFEFF/, '')
    const document = readSearchDocument(markdown)
    const imageLength = document.images.reduce((n, src) => n + src.length, document.text.length)
    const textLength = (document.pdfs ?? []).reduce((n, src) => n + src.length, imageLength)
    // Count entry overhead too, including pages full of empty images.
    const size = document.entries.reduce((n, entry) => n + 64 + entry.text.length + (entry.href?.length ?? 0) + (entry.fileSrc?.length ?? 0), textLength)
    const previous = this.entries.get(path)
    if (previous) {
      this.size -= previous.size
      this.entries.delete(path)
    }
    if (size <= 4_000_000) {
      this.entries.set(path, { stamp, document, size })
      this.size += size
      while (this.size > 4_000_000 || this.entries.size > 2_000) {
        const oldest = this.entries.keys().next().value!
        this.size -= this.entries.get(oldest)!.size
        this.entries.delete(oldest)
      }
    }
    return document
  }
}

function validDay(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function validList<T>(value: T[], check: (item: T) => boolean) {
  if (!Array.isArray(value)) return false
  // Structured cloning can preserve holes that Array.every would skip.
  for (const item of value) if (!check(item)) return false
  return true
}

function validKinds(value: SearchKind[]) {
  return Array.isArray(value) && value.length <= searchKinds.length && new Set(value).size === value.length &&
    validList(value, kind => searchKinds.includes(kind))
}

function validEntry(entry: SearchEntry) {
  return !!entry && typeof entry.text === 'string' && (entry.href === undefined || typeof entry.href === 'string') &&
    (entry.fileSrc === undefined || typeof entry.fileSrc === 'string') &&
    validKinds(entry.kinds) && entry.kinds.length > 0
}

function validateQuery(query: PageSearchQuery) {
  if (!query || typeof query.text !== 'string' || !['both', 'name', 'content', 'images', 'pdfs'].includes(query.field) ||
      (query.fileLocation !== undefined && !['library', 'external', 'web', 'missing'].includes(query.fileLocation)) ||
      (query.kinds !== undefined && !validKinds(query.kinds)))
    throw Error(t('Pesquisa inválida.'))
  const { activePage } = query
  if (activePage !== undefined && (!activePage || !isId(activePage.id) || typeof activePage.text !== 'string' ||
    (activePage.entries !== undefined && !validList(activePage.entries, validEntry)) ||
    (activePage.pdfs !== undefined && !validList(activePage.pdfs, isLocalPdf)) ||
    (activePage.images !== undefined && !validList(activePage.images, isOCRImage))))
    throw Error(t('Nota atual inválida.'))
}

function validateLocation(scope: SearchScope, period: SearchPeriod) {
  if (!scope || typeof scope !== 'object' || !(scope.kind === 'library' ||
    ((scope.kind === 'custom' || scope.kind === 'tabs') && Array.isArray(scope.ids) && scope.ids.every(isId)) ||
    ('id' in scope && ['page', 'folder', 'notebook'].includes(scope.kind) && isId(scope.id))))
    throw Error(t('Escopo de pesquisa inválido.'))
  const filter = scope.tagFilter
  if (filter !== undefined && (!filter || !Array.isArray(filter.ids) || !filter.ids.length ||
    !filter.ids.every(isId) || !['all', 'any'].includes(filter.mode) || typeof filter.descendants !== 'boolean'))
    throw Error(t('Filtro de tags inválido.'))
  if (scope.headerPageIds !== undefined && (!Array.isArray(scope.headerPageIds) || !scope.headerPageIds.every(isId)))
    throw Error(t('Filtro de cabeçalho inválido.'))
  if (!period || typeof period !== 'object' || !(period.kind === 'all' ||
    ((period.kind === 'before' || period.kind === 'after') && validDay(period.date)) ||
    (period.kind === 'between' && validDay(period.from) && validDay(period.to) && period.from <= period.to)))
    throw Error(t('Período de pesquisa inválido.'))
}

function withinPeriod(createdAt: string, period: SearchPeriod) {
  if (period.kind === 'all') return true
  const date = new Date(createdAt)
  const day = [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-')
  switch (period.kind) {
    case 'before': return day < period.date
    case 'after': return day > period.date
    case 'between': return day >= period.from && day <= period.to
  }
}

export function searchCandidates(items: SearchTreeItem[], scope: SearchScope, period: SearchPeriod, tags: Tag[] = []): PageSearchHit[] {
  validateLocation(scope, period)
  const filter = scope.tagFilter
  if (filter) {
    const available = new Set(tags.map(tag => tag.id))
    if (filter.ids.some(id => !available.has(id))) throw Error(t('Uma tag deixou de existir. Revise os filtros da busca.'))
  }
  const selected = new Set(scope.kind === 'custom' || scope.kind === 'tabs' ? scope.ids : [])
  const headerPages = scope.headerPageIds && new Set(scope.headerPageIds)
  const labels = namesakeLabels(items)
  const children = new Map<string | null, SearchTreeItem[]>()
  for (const item of items) {
    const group = children.get(item.parentId)
    if (group) group.push(item)
    else children.set(item.parentId, [item])
  }
  const pages: PageSearchHit[] = []
  function visit(parent: string | null, path: string, wholeBranch: boolean) {
    for (const item of children.get(parent) ?? []) {
      const itemPath = path + '/' + (labels.get(item.id) ?? item.name)
      const include = wholeBranch || (selected.has(item.id) && (scope.kind === 'custom' || item.kind === 'page'))
      if (item.kind === 'notebook') {
        visit(item.id, itemPath, include || (scope.kind === 'notebook' && scope.id === item.id))
      } else if (include || (scope.kind === 'folder' && scope.id === parent) || (scope.kind === 'page' && scope.id === item.id)) {
        if ((!headerPages || headerPages.has(item.id)) && item.createdAt && withinPeriod(item.createdAt, period) &&
          (!filter || tagMatches(tags, item.id, filter.ids, filter.mode, filter.descendants)))
          pages.push({ id: item.id, name: item.name, path: itemPath, createdAt: item.createdAt, snippet: '' })
      }
    }
  }
  visit(null, '', scope.kind === 'library')
  return scope.kind === 'tabs' ? pagesInTabOrder(pages, scope.ids) : pages
}

function excerpt(text: string, from: number, to: number) {
  const start = Math.max(0, from - 45)
  const end = Math.min(text.length, Math.min(to, from + 110) + 55)
  return (start ? '…' : '') + text.slice(start, end).replace(/\s+/gu, ' ').trim() + (end < text.length ? '…' : '')
}

// Prefer the service or format over the broader link/file category.
const specificKinds: SearchKind[] = ['youtube', 'spotify', 'pdf', 'video', 'audio', 'image', 'note', 'file', 'web', 'formula', 'table', 'text']

export async function searchPageFiles(
  items: SearchTreeItem[], query: PageSearchQuery, read: (id: string) => Promise<SearchDocument>, signal?: AbortSignal,
  recognize?: (src: string, signal?: AbortSignal) => Promise<string>,
  tags?: Tag[], check?: DesktopAPI['attachmentLocations'],
): Promise<PageSearchResponse> {
  validateQuery(query)
  signal?.throwIfAborted()
  const term = query.text.trim()
  const result: PageSearchResponse = { results: [], unreadable: 0 }
  const pages = searchCandidates(items, query.scope, query.period, tags)
  // The renderer uses the same PDF.js loader as the reader. Return only local
  // cards in scope, never arbitrary Markdown links or external URLs.
  if (query.field === 'pdfs') {
    if (!term || query.fileLocation && query.fileLocation !== 'library' ||
        query.kinds?.length && !query.kinds.some(kind => kind === 'pdf' || kind === 'file')) return result
    for (const page of pages) {
      signal?.throwIfAborted()
      try {
        const doc = query.activePage?.id === page.id ? query.activePage : await read(page.id)
        for (const pdfSrc of new Set(doc.pdfs)) result.results.push({ ...page, kind: 'pdf', pdfSrc })
      } catch {
        signal?.throwIfAborted()
        result.unreadable++
      }
    }
    return result
  }
  if (query.field === 'images') {
    if (query.fileLocation && query.fileLocation !== 'library') return result
    if (!recognize || !term || (query.kinds?.length && !query.kinds.includes('image'))) return result
    // Text matches are shown first in the UI. Scan images sequentially and
    // share the excerpt across notes referring to the same attachment.
    const excerpts = new Map<string, string>()
    const started = Date.now()
    let failed = 0
    for (const page of pages) {
      signal?.throwIfAborted()
      let images: string[]
      try {
        images = query.activePage?.id === page.id ? query.activePage.images ?? [] : (await read(page.id)).images
      } catch {
        signal?.throwIfAborted()
        result.unreadable++
        continue
      }
      for (const src of new Set(images)) {
        signal?.throwIfAborted()
        if (Date.now() - started > 60_000 || result.results.length >= 1_000) {
          result.imageWarning = t('Resultados parciais de imagens. Restrinja o escopo ou repita a busca para usar o texto já reconhecido.')
          return result
        }
        let snippet = excerpts.get(src)
        if (snippet === undefined) {
          try {
            const text = (await recognize(src, signal)).replace(/\s+/gu, ' ').trim()
            signal?.throwIfAborted()
            const match = searchMatches(text, term).next().value
            snippet = match ? excerpt(text, match.from, match.to) : ''
          } catch (error) {
            signal?.throwIfAborted()
            if (error instanceof OCRUnavailableError) {
              result.imageWarning = error.message
              return result
            }
            snippet = ''
            failed++
          }
          excerpts.set(src, snippet)
        }
        if (snippet) result.results.push({ ...page, imageSrc: src, snippet })
      }
    }
    if (failed) result.imageWarning = failed === 1 ? t('Não foi possível ler 1 imagem.') : t('Não foi possível ler {0} imagens.', failed)
    return result
  }
  const kinds = objectKinds(query.kinds ?? [], query.fileLocation)
  if (!term && !kinds.length) {
    if (query.period.kind !== 'all' || query.scope.tagFilter || query.scope.headerPageIds) result.results = pages
    return result
  }

  const pending = new Map<PageSearchHit, string>()
  const missing = new Map<string, boolean>()
  async function find(page: PageSearchHit): Promise<PageSearchHit[]> {
    // A type restriction always inspects the document, even for a name match.
    if (query.field === 'name' && term && !searchMatches(page.name, term).next().value) return []
    if (!kinds.length && (query.field === 'name' || (query.field === 'both' && searchMatches(page.name, term).next().value)))
      return [page]
    let doc: Pick<SearchDocument, 'text' | 'entries'>
    try {
      doc = query.activePage?.id === page.id ? query.activePage : await read(page.id)
    } catch {
      signal?.throwIfAborted()
      result.unreadable++
      return []
    }
    signal?.throwIfAborted()
    if (!kinds.length) {
      const match = searchMatches(doc.text, term).next().value
      return match ? [{ ...page, snippet: excerpt(doc.text, match.from, match.to) }] : []
    }
    const needle = query.field === 'name' ? '' : term
    const hits: PageSearchHit[] = []
    let ordinal = 0
    for (const entry of doc.entries ?? []) {
      if (!entryMatches(entry, kinds, needle)) continue
      // Opening a hit resolves this ordinal in the editor's list of typed
      // matches, without a second filesystem check or any path in the result.
      const occurrence = ordinal++
      const source = entry.fileSrc ?? entry.href
      if (!locationCandidate(source, query.fileLocation)) continue
      const kind = specificKinds.find(type => entry.kinds.includes(type))
      const hit = { ...page, kind, occurrence, snippet: entrySnippet(entry, needle) }
      if (query.fileLocation === 'missing' && source) pending.set(hit, source)
      hits.push(hit)
    }
    return hits
  }
  for (let index = 0; index < pages.length; index += 8) {
    signal?.throwIfAborted()
    const batch = await Promise.all(pages.slice(index, index + 8).map(find))
    if (pending.size) {
      if (!check) throw Error(t('Pesquisa inválida.'))
      const sources = [...new Set(pending.values())].filter(source => !missing.has(source))
      for (let i = 0; i < sources.length; i += 64) {
        signal?.throwIfAborted()
        const group = sources.slice(i, i + 64)
        const status = await check(group)
        signal?.throwIfAborted()
        for (const src of group) missing.set(src, status[src]?.available === false)
      }
    }
    for (const hits of batch) for (const hit of hits) {
      const source = pending.get(hit)
      if (!source || missing.get(source)) result.results.push(hit)
    }
    pending.clear()
  }
  return result
}
