import type { Link } from 'mdast'
import { isLibraryId } from './note-link'
import { linkPrefix, linkPrefixes } from './link-scheme'
import { tagParts } from './tags'

export interface InlineTagData {
  id: string
  path: string
}

export const inlineTagPrefix = linkPrefix + 'tag/'
export const inlineTagPrefixes = linkPrefixes.map(prefix => prefix + 'tag/')

// A saved label is already canonical. Never silently repair an ambiguous
// path from an imported document or clipboard.
export function isInlineTagPath(path: unknown): path is string {
  if (typeof path !== 'string') return false
  try {
    return tagParts(path).join('/') === path
  } catch {
    return false
  }
}

export function readInlineTagLabel(id: unknown, label: string): InlineTagData | null {
  if (!isLibraryId(id) || !label.startsWith('#')) return null
  const path = label.slice(1)
  return isInlineTagPath(path) ? { id: id.toLowerCase(), path } : null
}

export function readInlineTagLink(link: Link): InlineTagData | null {
  const prefix = inlineTagPrefixes.find(value => link.url.startsWith(value))
  if (!prefix || link.title != null || link.children.length !== 1) return null
  const label = link.children[0]
  return label.type === 'text' ? readInlineTagLabel(link.url.slice(prefix.length), label.value) : null
}
