import { searchable } from '../shared/search-text'
import { tagPath, type Tag } from '../shared/tags'
import { matchesHeader, type HeaderValue } from '../shared/header-index'
import { webAddress } from '../shared/web-links'

export type LinkScope = 'name' | 'tags' | 'both'
export interface LinkFields {
  name: boolean
  tags: boolean
  /** Undefined means no free-text header lookup. Empty string means all fields. */
  headerKey?: string
  options: Pick<HeaderValue, 'key' | 'label'>[]
}
export interface LinkTag { path: string; folded: string; color: string }
interface SearchChoice { names: string[]; path: string; tags: LinkTag[]; headers?: HeaderValue[] }
interface HeaderFilter { key: string; term: string }
interface Search {
  name: string | null
  tags: string[]
  either: boolean
  heading?: { page: string; term: string }
  headers?: HeaderFilter[]
  explicitHeaders?: boolean
}

function searchFields(scope: LinkScope | LinkFields): LinkFields {
  return typeof scope === 'string' ? { name: scope !== 'tags', tags: scope !== 'name', options: [] } : scope
}

export function indexLinkTags(tags: readonly Tag[]) {
  const byPage = new Map<string, LinkTag[]>()
  for (const tag of tags) {
    if (!tag.pageIds.length) continue
    const path = tagPath(tags, tag.id)
    const entry = { path, folded: searchable(path), color: tag.color }
    for (const id of tag.pageIds) {
      const group = byPage.get(id) ?? []
      group.push(entry)
      byPage.set(id, group)
    }
  }
  return byPage
}

function nearWord(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0, j = 0, differences = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue }
    if (++differences > 1) return false
    if (a.length >= b.length) i++
    if (b.length >= a.length) j++
  }
  return differences + (a.length - i) + (b.length - j) <= 1
}

function matchRank(name: string, term: string) {
  if (name === term) return 0
  if (name.startsWith(term)) return 1
  if (name.includes(term)) return 2
  if (term.length >= 4 && nearWord(name, term)) return 3
  return 4
}

function tagTerm(value: string) {
  return value.trim().replace(/^["“]|["”]$/g, '').trim().replace(/\s*\/\s*/g, '/')
}

/** Check prose one suffix at a time, without sorting or materializing the results. */
export function hasChoice(choices: SearchChoice[], query: string, scope: LinkScope | LinkFields) {
  const term = searchable(query)
  const path = tagTerm(term)
  const { name, tags, headerKey } = searchFields(scope)
  return choices.some(choice =>
    name && choice.names.some(alias => matchRank(alias, term) < 4) ||
    tags && choice.tags.some(tag => tag.folded.includes(path)) ||
    headerKey !== undefined && choice.headers?.some(field => matchesHeader(field, headerKey, term)))
}

function noteQuery(text: string, scope: LinkScope, allowHeading: boolean): Search {
  const sharp = text.indexOf('#')
  const fields = text.split(/(?:^|\s+)#/)
  const first = fields.shift()!
  // Turning a field off should relax a combined search without requiring
  // the user to erase part of the query and type it back in later.
  if (fields.length && first && !first.includes('#')) {
    return { name: scope === 'tags' ? null : first, tags: scope === 'name' ? [] : fields.map(tagTerm), either: false }
  }
  // A space separates a tag filter from the name. Keep Nota#Título and #Título
  // compatible, even when the current page has a heading named like a tag.
  const heading = allowHeading && scope !== 'tags' && sharp >= 0 &&
    (scope === 'name' || (sharp === 0 ? fields.length === 1 : !/\s/.test(text[sharp - 1])))
    ? { page: text.slice(0, sharp).trim(), term: text.slice(sharp + 1).trim() } : undefined
  if (heading && (scope === 'name' || heading.page || !heading.term))
    return { heading, name: null, tags: [], either: false }
  if (scope === 'name') return { name: text, tags: [], either: false }
  if (scope === 'tags') return { name: null, tags: (fields.length ? fields : [first]).map(tagTerm), either: false }
  if (fields.length) return { heading, name: first || null, tags: fields.map(tagTerm), either: false }
  return { name: text, tags: text ? [tagTerm(text)] : [], either: true }
}

/** A known label at the beginning, or @Label after a name or another filter,
 * selects a property. An unrelated colon in a title stays part of the name. */
function headerQuery(text: string, fields: LinkFields): Search | undefined {
  if (!fields.options.length || !text.includes(':')) return
  const headers: HeaderFilter[] = []
  const tags: string[] = []
  const names: string[] = []
  for (const [i, part] of text.split(/\s+(?=[@#])/u).entries()) {
    const colon = part.indexOf(':')
    if (colon > 0 && (!i || part.startsWith('@'))) {
      const label = part.slice(0, colon).replace(/^@/, '').trim()
      const option = fields.options.find(field => searchable(field.label) === label)
      if (option) {
        headers.push({ key: option.key, term: part.slice(colon + 1).trim().replace(/^["“]|["”]$/g, '') })
        continue
      }
    }
    if (part.startsWith('#')) tags.push(tagTerm(part.slice(1)))
    else names.push(part)
  }
  if (!headers.length) return
  return { name: fields.name && names.length ? names.join(' ') : null,
    tags: fields.tags ? tags : [], headers, explicitHeaders: true, either: false }
}

export function linkQuery(query: string, scope: LinkScope | LinkFields, allowHeading = true): Search {
  const text = searchable(query.trim())
  const fields = searchFields(scope)
  const explicit = headerQuery(text, fields)
  if (explicit) return explicit
  const headers = fields.headerKey === undefined ? undefined : [{ key: fields.headerKey, term: text }]
  if (!fields.name && !fields.tags) return { name: null, tags: [], either: false, headers }
  // A URL fragment in a pasted address belongs to the link, not a note heading or tag.
  if (headers && text.includes('#') && webAddress(text))
    return { name: fields.name ? text : null, tags: [], headers, either: true }
  const basic = noteQuery(text, fields.name ? fields.tags ? 'both' : 'name' : 'tags', allowHeading)
  if (!headers || text.includes('#')) return basic
  if (!text && fields.headerKey) return { name: null, tags: [], headers, either: false }
  return { ...basic, headers, either: true }
}

/** Rank names and aliases before tags, then headers. Explicit filters are cumulative. */
export function matchedChoices<T extends SearchChoice>(choices: T[], query: Search, includePath = false) {
  const { name, tags, either, headers } = query
  const rows: { choice: T & { matchedTags?: LinkTag[]; matchedHeaders?: HeaderValue[] }; rank: number }[] = []
  if (name === null && !tags.length && !headers?.length) return []
  for (const choice of choices) {
    let rank = 4
    if (name !== null) {
      if (includePath) {
        if (choice.names.some(text => text.includes(name)) || searchable(choice.path).includes(name)) rank = 0
      } else {
        for (const alias of choice.names) rank = Math.min(rank, matchRank(alias, name))
      }
    }
    if (rank === 4 && name !== null && !either) continue
    const tagMatch = tags.length > 0 && tags.every(term => choice.tags.some(tag => tag.folded.includes(term)))
    if (!either && tags.length && !tagMatch) continue
    const matchedTags = tagMatch ? choice.tags.filter(tag => tags.some(term => tag.folded.includes(term))) : undefined
    if (headers?.length && (!either || (rank === 4 && !tagMatch))) {
      const matchedHeaders = headers.map(({ key, term }) =>
        choice.headers?.find(field => matchesHeader(field, key, term))).filter(field => field !== undefined)
      if (matchedHeaders.length !== headers.length) continue
      rows.push({ choice: { ...choice, matchedTags, matchedHeaders }, rank: rank === 4 && !tagMatch ? 5 : rank })
    } else if (tagMatch) rows.push({ choice: { ...choice, matchedTags }, rank })
    else if (rank < 4) rows.push({ choice, rank })
  }
  return rows.sort((a, b) => a.rank - b.rank).map(row => row.choice)
}
