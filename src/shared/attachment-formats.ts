import { normalizeExtension } from './file-associations'
import { avFormats } from './av-media'
import { documentFormats } from './document-file'

export const attachmentFormats = ['gif', 'webp', 'png', 'jpeg', 'svg', ...avFormats, ...documentFormats, 'aseprite', 'ldtk'] as const
export type AttachmentFormat = typeof attachmentFormats[number] | `.${string}`
export type AttachmentMode = 'copy' | 'link' | 'rules'

export function availableFormats(rules: Record<string, unknown>): AttachmentFormat[] {
  const known = new Set<string>([...attachmentFormats, 'jpg', 'ase', 'markdown'])
  const extra = Object.keys(rules).filter(ext => !known.has(ext) && normalizeExtension(ext) === ext)
  return [...attachmentFormats, ...extra.sort().map(ext => `.${ext}` as const)]
}
