import { isLibraryId } from './note-link'
import { linkPrefix, linkPrefixes } from './link-scheme'

const pdfPrefixes = linkPrefixes.map(prefix => prefix + 'pdf/')

export const pdfFormats = ['panel', 'text', 'page', 'title', 'dots'] as const
export type PdfFormat = typeof pdfFormats[number]
export interface PdfDestination {
  reading: string
  mark: string
  origin: string
  file: string
  occurrence: string
  page: number
  format: PdfFormat
  color: string
}

// The page records where the annotation was cited. Navigation requires
// the live annotation even when the original page still exists.
// The reading ID distinguishes independent copies sharing the same file.
export function pdfHref(d: PdfDestination) {
  const ids = [d.reading, d.mark, d.origin, d.file, d.occurrence].map(id => id.toLowerCase())
  return linkPrefix + 'pdf/' + [...ids, d.page, d.format, d.color].join('/')
}

export function pdfDestination(href: string): PdfDestination | undefined {
  if (typeof href !== 'string' || href.length > 245) return
  const prefix = pdfPrefixes.find(value => href.startsWith(value))
  if (!prefix) return
  const parts = href.slice(prefix.length).split('/')
  const [page, format, color] = parts.slice(5)
  if (parts.length !== 8 || !parts.slice(0, 5).every(isLibraryId) || !/^[1-9]\d{0,8}$/.test(page) ||
      !pdfFormats.includes(format as PdfFormat) || !/^(?:[\da-f]{6}|none)$/i.test(color)) return
  const [reading, mark, origin, file, occurrence] = parts.slice(0, 5).map(id => id.toLowerCase())
  return { reading, mark, origin, file, occurrence, page: Number(page), format: format as PdfFormat, color }
}
