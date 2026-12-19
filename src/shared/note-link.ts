import { t } from '../i18n'
import { linkPrefix, linkPrefixPattern } from './link-scheme'

export type LibraryAnchor = { kind: 'heading' | 'table'; id: string; anchorId: string }

export type LibraryDestination =
  | { kind: 'note' | 'notebook'; id: string }
  | LibraryAnchor

export function isLibraryId(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 &&
    /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)
}

export function noteLink(id: string): string {
  if (!isLibraryId(id)) throw Error(t('Identificador de nota inválido.'))
  return linkPrefix + 'note/' + id.toLowerCase()
}

export function notebookLink(id: string): string {
  if (!isLibraryId(id)) throw Error(t('Identificador de caderno inválido.'))
  return linkPrefix + 'notebook/' + id.toLowerCase()
}

export function headingLink(pageId: string, anchorId: string): string {
  if (!isLibraryId(anchorId)) throw Error(t('Identificador de título inválido.'))
  return noteLink(pageId) + '#heading-' + anchorId.toLowerCase()
}

export function tableLink(pageId: string, anchorId: string): string {
  if (!isLibraryId(anchorId)) throw Error(t('Identificador de tabela inválido.'))
  return noteLink(pageId) + '#table-' + anchorId.toLowerCase()
}

const libraryLink = new RegExp('^' + linkPrefixPattern + /(note|notebook)\/([\da-f-]+)(?:#(heading|table)-([\da-f-]+))?$/.source, 'i')

export function libraryDestination(href: string): LibraryDestination | null {
  if (typeof href !== 'string') return null
  const parts = libraryLink.exec(href)
  if (!parts || parts[0] !== href || !isLibraryId(parts[2])) return null
  const id = parts[2].toLowerCase()
  const kind = parts[1].toLowerCase() === 'note' ? 'note' : 'notebook'
  if (!parts[3]) return { kind, id }
  if (kind !== 'note' || !isLibraryId(parts[4])) return null
  return { kind: parts[3].toLowerCase() === 'table' ? 'table' : 'heading', id, anchorId: parts[4].toLowerCase() }
}

export function noteIdFromLink(href: string): string | null {
  const target = libraryDestination(href)
  return target?.kind === 'note' ? target.id : null
}
