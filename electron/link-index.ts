import { t } from '../src/i18n'
import { stat } from 'node:fs/promises'
import type { TreeItem } from '../src/shared/api'
import { isLibraryId, libraryDestination } from '../src/shared/note-link'
import { pdfDestination } from '../src/shared/pdf-link'
import { namesakeLabels } from '../src/shared/tree'
import { destinationKey, LINK_PAGE_SIZE, CARD_HEADING_LIMIT, type ChangedLinkPage, type DocumentLink, type IndexedLinkPage,
  type LinkIndexUpdate, type LinkQuery, type LinkResponse, type OrphanNote, type PdfCard, type ReferenceCount } from '../src/shared/link-occurrences'

interface Entry { stamp: string; page?: IndexedLinkPage | null }
const byName = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })
function validCard(card: PdfCard) {
  return card && isLibraryId(card.file) && isLibraryId(card.reading) &&
    (card.pos === undefined || (Number.isSafeInteger(card.pos) && card.pos >= 0)) &&
    (card.heading === undefined || (typeof card.heading === 'string' && card.heading.length <= CARD_HEADING_LIMIT))
}

function validPage(page: IndexedLinkPage) {
  return page && isLibraryId(page.id) && (page.revision === null || typeof page.revision === 'string') &&
    (page.anchors === undefined || (Array.isArray(page.anchors) && page.anchors.every(key => typeof key === 'string'))) &&
    (page.pdfCards === undefined || (Array.isArray(page.pdfCards) && page.pdfCards.every(validCard))) &&
    (page.mediaCards === undefined || (Array.isArray(page.mediaCards) && page.mediaCards.every(card =>
      validCard(card) && card.pos !== undefined && card.heading !== undefined &&
      (card.kind === 'image' || card.kind === 'video' || card.kind === 'audio')))) &&
    Array.isArray(page.links) && page.links.every((link: DocumentLink) => link && Number.isSafeInteger(link.from) &&
      Number.isSafeInteger(link.to) && link.from >= 0 && link.to > link.from &&
      [link.href, link.label, link.before, link.after].every(value => typeof value === 'string'))
}

/** Derived, disposable data. Only the editor codec interprets document contents, including inert Markdown. */
export class LibraryLinkIndex {
  private entries = new Map<string, Entry>()
  private counts = new WeakMap<IndexedLinkPage, Map<string, number>>()

  constructor(private pagePath: (id: string) => string) {}

  async changed(items: TreeItem[], ids?: string[]) {
    if (ids !== undefined && (!Array.isArray(ids) || !ids.every(isLibraryId))) throw Error(t('Notas inválidas.'))
    const wanted = ids && new Set(ids)
    const all = new Set(items.filter(item => item.kind === 'page').map(item => item.id))
    for (const id of this.entries.keys()) if (!all.has(id)) this.entries.delete(id)
    const pages = wanted ? [...wanted].filter(id => all.has(id)) : [...all]
    const changed: ChangedLinkPage[] = []
    for (let i = 0; i < pages.length; i += 24) {
      await Promise.all(pages.slice(i, i + 24).map(async id => {
        try {
          const s = await stat(this.pagePath(id), { bigint: true })
          const stamp = [s.ino, s.mtimeNs, s.ctimeNs, s.size].join(':')
          const entry = this.entries.get(id)
          if (entry?.stamp !== stamp || entry.page === undefined) {
            this.entries.set(id, { stamp })
            changed.push({ id, stamp })
          }
        } catch {
          this.entries.set(id, { stamp: '', page: null })
        }
      }))
    }
    return changed
  }

  update(updates: LinkIndexUpdate[]) {
    if (!Array.isArray(updates) || updates.some(update => !update || !isLibraryId(update.id) ||
      typeof update.stamp !== 'string' || (update.page !== null && (!validPage(update.page) || update.page.id !== update.id))))
      throw Error(t('Índice de links inválido.'))
    for (const update of updates) {
      const entry = this.entries.get(update.id)
      if (entry?.stamp === update.stamp) entry.page = update.page
    }
  }

  private countDestinations(page: IndexedLinkPage, requested: Map<string, number>) {
    let counts = this.counts.get(page)
    if (!counts) {
      counts = new Map<string, number>()
      for (const link of page.links) {
        const key = destinationKey(link.href)
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
      this.counts.set(page, counts)
    }
    // Note snapshots are immutable. Reuse their counts when the active note changes.
    for (const key of (counts.size < requested.size ? counts : requested).keys()) {
      const subtotal = counts.get(key)
      const accumulated = requested.get(key)
      if (subtotal && accumulated !== undefined) requested.set(key, accumulated + subtotal)
    }
  }

  query(items: TreeItem[], query: LinkQuery): LinkResponse {
    if (!query || (query.offset !== undefined && (!Number.isSafeInteger(query.offset) || query.offset < 0)) ||
      (query.review !== undefined && typeof query.review !== 'boolean') ||
      (query.pdfId !== undefined && !isLibraryId(query.pdfId)) ||
      (query.pdfCards !== undefined && typeof query.pdfCards !== 'boolean') ||
      (query.mediaCards !== undefined && typeof query.mediaCards !== 'boolean') ||
      (query.href !== undefined && typeof query.href !== 'string') ||
      (query.kind !== undefined && !['all', 'external', 'internal'].includes(query.kind)) ||
      (query.orphans !== undefined && typeof query.orphans !== 'boolean') ||
      (query.countHrefs !== undefined && (!Array.isArray(query.countHrefs) ||
        !query.countHrefs.every(href => typeof href === 'string'))) ||
      (query.descending !== undefined && typeof query.descending !== 'boolean') ||
      (query.drafts !== undefined && (!Array.isArray(query.drafts) || !query.drafts.every(validPage))))
      throw Error(t('Consulta de links inválida.'))
    const result: LinkResponse = { total: 0, destinationCounts: {}, matches: 0, unreadable: 0, rows: [] }
    if (query.pdfCards) result.pdfCards = {}
    if (query.mediaCards) result.mediaCards = {}
    // A single pass serves the whole trash. A link to an anchor belongs to the
    // group of its note, but keeps its original href for precise navigation.
    const groups = new Map<string, string>()
    const references = new Map<string, ReferenceCount>()
    if (query.referenceGroups !== undefined) {
      if (!query.referenceGroups || typeof query.referenceGroups !== 'object' || Array.isArray(query.referenceGroups))
        throw Error(t('Grupos de referências inválidos.'))
      for (const [root, ids] of Object.entries(query.referenceGroups)) {
        if (!isLibraryId(root) || !Array.isArray(ids) || !ids.includes(root) || !ids.every(isLibraryId))
          throw Error(t('Grupo de referências inválido.'))
        references.set(root, { links: 0, notes: 0 })
        for (const id of ids) {
          if (groups.has(id)) throw Error(t('Item repetido nos grupos de referências.'))
          groups.set(id, root)
        }
      }
      result.referenceCounts = Object.fromEntries(references)
    }
    const requested = new Map(query.countHrefs?.map(href => [destinationKey(href), 0]))
    const filter = query.href && destinationKey(query.href)
    const live = new Map(query.drafts?.map(page => [page.id, page]))
    const paths = new Map<string | null, string>([[null, '']])
    const nodes = new Map(items.map(item => [item.id, item]))
    const orphans = query.orphans ? new Map<string, OrphanNote>() : null
    if (orphans) for (const item of items) {
      if (item.kind === 'page') orphans.set(item.id, { id: item.id, isolated: true })
    }
    const labels = query.offset === undefined && !query.review && !query.pdfId ? new Map<string, string>() : namesakeLabels(items)
    function path(item: TreeItem): string {
      const cached = paths.get(item.id)
      if (cached) return cached
      const parent = item.parentId && nodes.get(item.parentId)
      const label = labels.get(item.id) ?? item.name
      const value = parent ? path(parent) + ' › ' + label : label
      paths.set(item.id, value)
      return value
    }
    for (const item of items) {
      if (item.kind !== 'page') continue
      const page = live.get(item.id) ?? this.entries.get(item.id)?.page
      if (!page) {
        orphans?.delete(item.id)
        if (!groups.has(item.id)) result.unreadable++
        continue
      }
      result.total += page.links.length
      if (result.pdfCards && page.pdfCards?.length) result.pdfCards[item.id] = page.pdfCards
      if (result.mediaCards && page.mediaCards?.length) result.mediaCards[item.id] = page.mediaCards
      if (requested.size) this.countDestinations(page, requested)
      if (orphans) {
        // Always inspect every source, even a note that already has an incoming link.
        const source = orphans.get(item.id)
        for (const link of page.links) {
          const target = libraryDestination(link.href)
          if (!target || target.kind === 'notebook' || target.id === item.id || nodes.get(target.id)?.kind !== 'page') continue
          orphans.delete(target.id)
          if (source) source.isolated = false
        }
      }
      let matching = page.links
      if (query.referenceGroups) {
        if (groups.has(item.id)) continue
        const seen = new Set<string>()
        matching = []
        for (const link of page.links) {
          const destination = libraryDestination(link.href)
          const group = destination && groups.get(destination.id)
          if (!group) continue
          const count = references.get(group)!
          count.links++
          if (!seen.has(group)) {
            count.notes++
            seen.add(group)
          }
          if (query.offset !== undefined || query.review) matching.push(link)
        }
      }
      if (query.pdfId) {
        matching = matching.filter(link => pdfDestination(link.href)?.reading === query.pdfId)
      } else if (query.review && !filter) {
        matching = matching.filter(link => {
          const dest = libraryDestination(link.href)
          if (!dest) return false
          const note = nodes.get(dest.id)
          if (dest.kind === 'notebook') return note?.kind !== 'notebook'
          if (note?.kind !== 'page') return true
          if ('anchorId' in dest) {
            const target = live.get(dest.id) ?? this.entries.get(dest.id)?.page
            return !!target?.anchors && !target.anchors.includes(dest.kind + '-' + dest.anchorId)
          }
          return !link.isMedia && link.label !== note.name
        })
      } else if (!query.review && query.offset === undefined) continue
      if (filter) matching = matching.filter(link => destinationKey(link.href) === filter)
      else if (query.kind && query.kind !== 'all') {
        const internal = query.kind === 'internal'
        matching = matching.filter(link => !!(libraryDestination(link.href) || pdfDestination(link.href)) === internal)
      }
      const repetitions = new Map<string, number>()
      const key = (link: DocumentLink) => JSON.stringify([destinationKey(link.href), link.label])
      for (const link of matching) repetitions.set(key(link), (repetitions.get(key(link)) ?? 0) + 1)
      const seen = new Map<string, number>()
      for (const link of matching) {
        const identity = key(link)
        const occurrenceNumber = (seen.get(identity) ?? 0) + 1
        seen.set(identity, occurrenceNumber)
        result.rows.push({ ...link, pageId: item.id, revision: page.revision, sourcePath: path(item),
          occurrenceNumber, repetitions: repetitions.get(identity)! })
      }
    }
    if (query.review || query.pdfId) result.matches = result.rows.length
    if (query.offset !== undefined) {
      result.matches = result.rows.length
      const sign = query.descending ? -1 : 1
      result.rows.sort((a, b) => sign * (byName.compare(a.label, b.label) || byName.compare(a.sourcePath, b.sourcePath))
        || a.pageId.localeCompare(b.pageId) || a.from - b.from)
      result.rows = result.rows.slice(query.offset, query.offset + LINK_PAGE_SIZE)
    }
    result.destinationCounts = Object.fromEntries(requested)
    if (orphans) result.orphans = [...orphans.values()]
    return result
  }
}
