import { linkPrefix, linkPrefixPattern } from './link-scheme'
import type { PdfDestination } from './pdf-link'

export const CARD_HEADING_LIMIT = 120
export type AttachmentCard = Pick<PdfDestination, 'file' | 'reading'> & {
  /** Filled by the document index. An identity alone has no location. */
  pos?: number
  heading?: string
}
export type PdfCard = AttachmentCard
export type MediaCard = Required<AttachmentCard> & { kind: 'image' | 'video' | 'audio' }

export function readingKey({ file, reading }: AttachmentCard) {
  return file + '/' + reading
}

/** A range in the editor's ProseMirror document. Context distinguishes repeated citations after edits. */
export interface DocumentLink {
  from: number
  to: number
  href: string
  label: string
  /** A mixed or non-text label must not be replaced with a note title. */
  isMedia?: boolean
  before: string
  after: string
}
export interface IndexedLinkPage {
  id: string
  revision: string | null
  links: DocumentLink[]
  anchors?: string[]
  /** Local PDF cards, keyed by file and reading. These are not outgoing links. */
  pdfCards?: PdfCard[]
  /** Local images, videos and audio, in document order, including inline images. */
  mediaCards?: MediaCard[]
}
export interface ChangedLinkPage { id: string; stamp: string }
export interface LinkIndexUpdate extends ChangedLinkPage { page: IndexedLinkPage | null }
export interface LibraryOccurrence extends DocumentLink {
  pageId: string
  revision: string | null
  sourcePath: string
  occurrenceNumber: number
  repetitions: number
}
export type LinkKindFilter = 'all' | 'external' | 'internal'
export interface OrphanNote {
  id: string
  /** No links to another active note in either direction. */
  isolated: boolean
}
export interface ReferenceCount {
  links: number
  notes: number
}
export interface LinkQuery {
  pdfId?: string
  pdfCards?: boolean
  mediaCards?: boolean
  /** Return all internal links needing review, or every occurrence of an explicit href. */
  review?: boolean
  /** No page of results is materialized for a count-only request. */
  offset?: number
  href?: string
  kind?: LinkKindFilter
  /** Destinations of the visible links whose citation counts are needed. */
  countHrefs?: string[]
  /** Group IDs and their members. Count links from outside the groups, including section and table links. */
  referenceGroups?: Record<string, string[]>
  /** Return IDs of notes with no incoming links from another active note. */
  orphans?: boolean
  descending?: boolean
  drafts?: IndexedLinkPage[]
}
export interface LinkResponse {
  total: number
  pdfCards?: Record<string, PdfCard[]>
  mediaCards?: Record<string, MediaCard[]>
  destinationCounts: Record<string, number>
  referenceCounts?: Record<string, ReferenceCount>
  matches: number
  unreadable: number
  rows: LibraryOccurrence[]
  orphans?: OrphanNote[]
}
export const LINK_PAGE_SIZE = 40

const internalPrefix = new RegExp('^' + linkPrefixPattern, 'i')

export function destinationKey(href: string) {
  return internalPrefix.test(href) ? href.toLowerCase().replace(internalPrefix, linkPrefix) : href
}

export function resolveOccurrence(links: DocumentLink[], row: LibraryOccurrence, revision: string | null) {
  const candidates = links.filter(link => destinationKey(link.href) === destinationKey(row.href) && link.label === row.label)
  if (row.revision && row.revision === revision) return candidates.find(link => link.from === row.from)
  const context = candidates.filter(link => link.before === row.before && link.after === row.after)
  if (context.length === 1) return context[0]
  if (row.repetitions === 1 && candidates.length === 1) return candidates[0]
}
