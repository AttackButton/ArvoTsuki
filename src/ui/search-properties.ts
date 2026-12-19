import type { DesktopAPI, PageSearchHit } from '../shared/api'
import type { FileLocation } from '../shared/file-location'
import { type HeaderIndex, type HeaderValue, matchesHeader } from '../shared/header-index'
import { searchable } from '../shared/search-text'
import { locationCandidate, type SearchKind } from '../shared/search-content'

export interface SearchResult extends PageSearchHit {
  property?: HeaderValue
}

export function propertiesAtLocation(matches: HeaderIndex, location?: FileLocation) {
  if (!location) return matches
  const filtered: HeaderIndex = new Map()
  for (const [id, rows] of matches) {
    const found = rows.filter(row => locationCandidate(row.href, location))
    if (found.length) filtered.set(id, found)
  }
  return filtered
}

// The Main has already checked body matches. Only inspect materials of
// headers in the requested scope, after filtering by tag, date and field.
export async function missingProperties(hits: SearchResult[], check: DesktopAPI['attachmentLocations']) {
  const sources = new Set<string>()
  for (const { property } of hits) if (property?.href) sources.add(property.href)
  if (!sources.size) return hits
  const status = await check([...sources])
  return hits.filter(hit => !hit.property || hit.property.href && status[hit.property.href]?.available === false)
}

// Automatic fields (path, dates and tags) belong to the explicit header
// search. Including them in ordinary text searches would match whole folders.
export function propertyMatches(headers: HeaderIndex, term: string, types: SearchKind[], pageId?: string) {
  const matches = new Map<string, HeaderValue[]>()
  const needle = searchable(term)
  const pages = pageId ? [[pageId, headers.get(pageId) ?? []] as const] : headers
  for (const [id, rows] of pages) {
    const selected = rows.filter(row => {
      if (!row.key.startsWith('prop:')) return false
      if (!types.length) return searchable(row.label + ' ' + row.value).includes(needle)
      return row.kinds?.some(kind => types.includes(kind)) && matchesHeader(row, '', needle)
    })
    if (selected.length) matches.set(id, selected)
  }
  return matches
}

export function includeProperties(hits: PageSearchHit[], pages: PageSearchHit[], matches: Map<string, HeaderValue[]>, byObject: boolean): SearchResult[] {
  // Use the candidate order for both sources, including the order of open tabs.
  const body = new Map<string, PageSearchHit[]>()
  for (const hit of hits) {
    const existing = body.get(hit.id)
    if (existing) existing.push(hit)
    else body.set(hit.id, [hit])
  }
  const results: SearchResult[] = []
  for (const page of pages) {
    const occurrences = body.get(page.id)
    if (occurrences) {
      for (const hit of occurrences) results.push(hit)
      if (!byObject) continue
    }
    for (const property of matches.get(page.id) ?? []) {
      results.push({ ...page, property, kind: property.kinds?.at(-1) })
      if (!byObject) break
    }
  }
  return results
}
