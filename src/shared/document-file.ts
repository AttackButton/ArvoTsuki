import { webAddress } from './web-links'
import { hasProjectPrefix } from './link-scheme'

export const documentFormats = ['pdf', 'md', 'txt'] as const
export type DocumentFormat = typeof documentFormats[number]
export type DocumentPreview =
  | { format: 'pdf'; bytes: Uint8Array<ArrayBuffer> }
  | { format: 'md' | 'txt'; text: string }

export const documentAssetPath = /^\.\.\/assets\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:pdf|md|markdown|txt))$/

export function isLocalPdf(src: unknown): src is string {
  return typeof src === 'string' && src.endsWith('.pdf') && documentAssetPath.test(src)
}

export function documentExtension(src: string) {
  if (typeof src !== 'string' || hasProjectPrefix(src)) return
  const path = /^https?:/i.test(src) ? webAddress(src)?.pathname : src
  const ext = path?.match(/\.(pdf|md|markdown|txt)$/i)?.[1].toLowerCase()
  if (ext === 'pdf' || ext === 'md' || ext === 'markdown' || ext === 'txt') return ext
}

export function documentFormat(src: string): DocumentFormat | undefined {
  const extension = documentExtension(src)
  return extension === 'markdown' ? 'md' : extension
}

export function documentSource(src: unknown): src is string {
  return typeof src === 'string' && (documentAssetPath.test(src) || !!(webAddress(src) && documentFormat(src)))
}
