import { avKind } from './av-media'
import { documentFormat } from './document-file'
import { fileLocation, type FileLocation } from './file-location'
import { libraryDestination } from './note-link'
import { externalProjectPath, projectSource } from './project-file'
import { searchMatches } from './search-text'
import { webAddress } from './web-links'
import { webMedia } from './web-media'

export const searchKinds = ['text', 'table', 'formula', 'note', 'web', 'image', 'video', 'youtube', 'audio', 'spotify', 'pdf', 'file'] as const
export type SearchKind = typeof searchKinds[number]
export interface SearchEntry {
  kinds: SearchKind[]
  text: string
  href?: string
  /** When an image links elsewhere, its storage is independent of the destination. */
  fileSrc?: string
}

const locationKinds: SearchKind[] = ['file', 'image', 'web']

// Searching by location alone still counts objects, not prose matches.
export function objectKinds(kinds: SearchKind[], location?: FileLocation) {
  return location && !kinds.length ? locationKinds : kinds
}

// The missing filter verifies local candidates in the Main, never on the web.
export function locationCandidate(src: string | undefined, location?: FileLocation) {
  if (!location) return true
  const origin = fileLocation(src)
  return location === 'missing' ? origin === 'library' || origin === 'external' : origin === location
}

// A single occurrence can match more than one choice. Classify addresses
// locally, without opening a file, following a link or loading a player.
export function linkKinds(href: string): SearchKind[] {
  const linked = externalProjectPath.exec(href)?.[1]
  if (linked) return linkKinds('../assets/' + linked)
  if (projectSource(href)) return ['file']
  if (libraryDestination(href)) return ['note']
  const url = webAddress(href)
  if (!url && !/^mailto:/i.test(href) && /^[a-z][a-z\d+.-]*:/i.test(href)) return []
  const kinds: SearchKind[] = url || /^mailto:/i.test(href) ? ['web'] : []
  const media = url && webMedia(href)
  if (media?.kind === 'youtube') return [...kinds, 'video', 'youtube']
  if (media?.kind === 'spotify') return [...kinds, 'audio', 'spotify']
  const path = url?.pathname ?? href.split(/[?#]/, 1)[0]
  const format = documentFormat(path)
  const videoOrAudio = avKind(path)
  const image = /\.(png|jpe?g|webp|gif|svg)$/i.test(path)
  if (format || videoOrAudio || image || path.startsWith('../assets/')) kinds.push('file')
  if (format === 'pdf') kinds.push('pdf')
  if (videoOrAudio) kinds.push(videoOrAudio)
  if (image) kinds.push('image')
  return kinds
}

export function entryMatches(entry: SearchEntry, kinds: readonly SearchKind[], term: string): boolean {
  if (kinds.length && !entry.kinds.some(kind => kinds.includes(kind))) return false
  return !term || !!searchMatches(entry.text, term).next().value ||
    !!(kinds.length && entry.href && searchMatches(entry.href, term).next().value)
}

export function entrySnippet(entry: SearchEntry, term: string): string {
  const text = entry.text.trim()
  const match = term && searchMatches(text, term).next().value
  const source = text && (match || !term) ? text : entry.href || text
  const range = match || (term ? searchMatches(source, term).next().value : undefined)
  const start = Math.max(0, (range?.from ?? 0) - 45)
  const end = Math.min(source.length, start + 160)
  return (start ? '…' : '') + source.slice(start, end).replace(/\s+/gu, ' ').trim() + (end < source.length ? '…' : '')
}
