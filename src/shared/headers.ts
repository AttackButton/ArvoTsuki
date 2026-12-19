import { t } from '../i18n'
import { attachmentId } from './attachment-identity'
import { avKind } from './av-media'
import { documentFormat } from './document-file'
import { isLibraryId } from './note-link'
import { projectSource } from './project-file'
import { searchable } from './search-text'
import { webAddress } from './web-links'
import { webMedia } from './web-media'

export const headerGlyphs = [
  'text', 'number', 'date', 'checkbox', 'person', 'book', 'star', 'pin', 'flag', 'folder', 'clock', 'link',
  'image', 'video', 'audio', 'file', 'code', 'formula', 'globe', 'heart', 'briefcase', 'location', 'graduation', 'bookmark',
] as const
export type HeaderGlyph = typeof headerGlyphs[number]

type Property = {
  kind: 'text' | 'number' | 'date' | 'checkbox' | 'file' | 'url' | 'formula' | 'note'
  name: string
  value: string
  display?: 'link' | 'thumbnail'
  title?: string
  mark?: number
  referenceId?: string
  documentId?: string
}
export type HeaderField = { kind: 'name' | 'created' | 'path' | 'tags' } | Property

export function isMaterial(kind: Property['kind']) {
  return kind === 'file' || kind === 'url' || kind === 'formula' || kind === 'note'
}

export function materialMarkKind(field: Pick<Property, 'kind' | 'value'>) {
  if ((field.kind !== 'url' && field.kind !== 'file') || !field.value) return
  if (documentFormat(field.value) === 'pdf') return 'page'
  if (avKind(field.value) || webMedia(field.value)) return 'time'
}

export interface HeaderLayout { fields: HeaderField[]; hidden?: boolean }
export interface HeaderTemplate { id: string; name: string; fields: HeaderField[]; body: string }
export interface HeaderState {
  revision: number
  pages: Record<string, HeaderLayout>
  templates: HeaderTemplate[]
  createdAt: Record<string, string>
  glyphs?: Record<string, HeaderGlyph>
}
export type HeaderAction =
  | { type: 'page'; pageId: string; layout: HeaderLayout | null }
  | { type: 'reference'; pageId: string; name: string; id: string }
  | { type: 'glyph'; name: string; glyph: HeaderGlyph | null }
  | { type: 'saveTemplate'; template: HeaderTemplate }
  | { type: 'deleteTemplate'; id: string }

const fieldNames = {
  name: 'Nome da nota', created: 'Data de criação', path: 'Caminho da nota', tags: 'Tags da nota',
} as const

export const headerFieldLabels = {
  get name() { return t(fieldNames.name) },
  get created() { return t(fieldNames.created) },
  get path() { return t(fieldNames.path) },
  get tags() { return t(fieldNames.tags) },
}

export function validHeaderDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function line(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length <= limit && !/[\x00-\x1f\x7f\u2028\u2029]/.test(value)
}

const builtinNames = new Set(Object.values(fieldNames).map(searchable))

export function propertyKey(name: string) {
  return 'prop:' + searchable(name.trim())
}

export function validatedPropertyKey(name: string) {
  if (!line(name, 80) || !searchable(name.trim()) || name.includes(':'))
    throw Error(t('Use um nome de propriedade de até 80 caracteres, sem dois-pontos nem quebra de linha.'))
  const key = searchable(name.trim())
  if (['@nome', '@data', '@caminho', '@tags'].includes(key))
    throw Error(t('“{0}” é um campo automático. Escolha outro nome para a propriedade.', name))
  if (builtinNames.has(key)) throw Error(t('O nome “{0}” já é usado no cabeçalho.', name))
  return propertyKey(name)
}

const materialKeys = new Set(['name', 'kind', 'value', 'title', 'display', 'mark', 'referenceId', 'documentId'])

function validateMaterial(field: Property) {
  const { name, kind, value, title, display, mark, referenceId, documentId } = field
  if (Object.keys(field).some(key => !materialKeys.has(key))) throw Error(t('Opção de material inválida em “{0}”.', name))
  if (title !== undefined && !line(title, 1000))
    throw Error(t('Use até 1000 caracteres em uma linha no título de “{0}”.', name))
  if (display !== undefined && display !== 'link' && display !== 'thumbnail')
    throw Error(t('Exibição inválida em “{0}”.', name))
  if (referenceId !== undefined && !isLibraryId(referenceId))
    throw Error(t('Identificador da referência inválido em “{0}”.', name))
  if (kind === 'formula') {
    if (typeof value !== 'string' || value.length > 8000 || /[\x00-\x08\x0b-\x1f\x7f]/.test(value))
      throw Error(t('Use uma fórmula de até 8000 caracteres em “{0}”.', name))
  } else if (!line(value, 8192)) {
    throw Error(t('Use até 8192 caracteres em uma linha em “{0}”.', name))
  } else if (kind === 'note' && value && !isLibraryId(value)) {
    throw Error(t('Identificador de nota inválido em “{0}”.', name))
  } else if (kind === 'url' && value && !webAddress(value)) {
    throw Error(t('Informe um link HTTP ou HTTPS válido em “{0}”.', name))
  } else if (kind === 'file' && value && !attachmentId(value) && !projectSource(value)) {
    const format = documentFormat(value)
    if (!webAddress(value) || !(format === 'pdf' || format === 'txt' || avKind(value)))
      throw Error(t('Escolha um anexo ou um link direto para PDF, TXT, áudio ou vídeo em “{0}”.', name))
  }
  if (documentId !== undefined && (kind !== 'file' || !isLibraryId(documentId) || !attachmentId(value)))
    throw Error(t('Identificador de anexo inválido em “{0}”.', name))
  if (mark !== undefined) {
    const unit = materialMarkKind(field)
    if (!unit) throw Error(t('Só é possível marcar uma página de PDF ou um tempo de áudio e vídeo.'))
    if (!Number.isSafeInteger(mark) || mark < (unit === 'page' ? 1 : 0))
      throw Error(unit === 'page' ? t('Informe uma página inteira a partir de 1.') : t('Informe o tempo em segundos inteiros a partir de 0.'))
  }
}

export function validateHeaderLayout(layout: HeaderLayout): void {
  if (!layout || !Array.isArray(layout.fields) || layout.fields.length > 64)
    throw Error(t('Use no máximo 64 campos no cabeçalho.'))
  if (layout.hidden !== undefined && typeof layout.hidden !== 'boolean')
    throw Error(t('Visibilidade das propriedades inválida.'))
  const names = new Set<string>()
  const builtins = new Set<string>()
  for (const field of layout.fields) {
    if (!field || typeof field.kind !== 'string') throw Error(t('Campo de cabeçalho inválido.'))
    if (Object.hasOwn(headerFieldLabels, field.kind)) {
      if (Object.keys(field).length !== 1) throw Error(t('Os campos da nota são preenchidos automaticamente.'))
      if (builtins.has(field.kind)) throw Error(t('Há um campo repetido no cabeçalho.'))
      builtins.add(field.kind)
      continue
    }
    if (!('name' in field) || !('value' in field)) throw Error(t('Tipo de propriedade inválido.'))
    const { name, value } = field
    const key = validatedPropertyKey(name)
    if (names.has(key)) throw Error(t('O nome “{0}” já é usado no cabeçalho.', name))
    names.add(key)
    if (isMaterial(field.kind)) {
      validateMaterial(field)
      continue
    }
    if (!['text', 'number', 'date', 'checkbox'].includes(field.kind) ||
        Object.keys(field).length !== 3) throw Error(t('Tipo de propriedade inválido.'))
    if (!line(value, 1000)) throw Error(t('Use até 1000 caracteres em uma linha para “{0}”.', name))
    if (field.kind === 'number' && value !== '' &&
        (!/^[+-]?\d+(?:[.,]\d+)?$/.test(value) || !Number.isFinite(Number(value.replace(',', '.')))))
      throw Error(t('Informe um número válido em “{0}”.', name))
    if (field.kind === 'date' && value !== '' && !validHeaderDate(value))
      throw Error(t('Use uma data válida no formato AAAA-MM-DD em “{0}”.', name))
    if (field.kind === 'checkbox' && value !== 'true' && value !== 'false')
      throw Error(t('Valor da caixa de seleção inválido em “{0}”.', name))
  }
}

export function validateHeaderTemplate(template: HeaderTemplate): void {
  if (!template || !isLibraryId(template.id)) throw Error(t('Identificador de modelo inválido.'))
  if (!line(template.name, 80) || !searchable(template.name.trim()))
    throw Error(t('Use um nome de modelo de até 80 caracteres.'))
  if (typeof template.body !== 'string' || template.body.length > 50_000 || template.body.includes('\0'))
    throw Error(t('Use até 50.000 caracteres no texto do modelo.'))
  validateHeaderLayout(template)
}
