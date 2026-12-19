import { t } from '../i18n'
import type { TreeItem } from './api'
import { attachmentId } from './attachment-identity'
import { avFormat, avKind } from './av-media'
import { documentFormat } from './document-file'
import { headerFieldLabels, isMaterial, propertyKey, type HeaderField, type HeaderGlyph, type HeaderState } from './headers'
import { assetPath } from './image-asset'
import { destinationKey } from './link-occurrences'
import { projectSource } from './project-file'
import { projectLabel } from './project-label'
import { searchable } from './search-text'
import { linkKinds, type SearchKind } from './search-content'
import { tagPath, type Tag } from './tags'
import { webAddress } from './web-links'
import { webMedia } from './web-media'

export interface HeaderValue { key: string; label: string; value: string; terms?: string[]; material?: string; kinds?: SearchKind[]; href?: string }
export interface HeaderSearch { key: string; value?: string; material?: string }
export type HeaderIndex = Map<string, HeaderValue[]>
export type PropertyField = Extract<HeaderField, { name: string }>
export type BuiltinKind = keyof typeof headerFieldLabels
export const builtinKinds = Object.keys(headerFieldLabels) as BuiltinKind[]
export const defaultFields: HeaderField[] = builtinKinds.map(kind => ({ kind }))

export function headerKey(field: HeaderField) {
  return 'name' in field ? propertyKey(field.name) : field.kind
}
export function headerLabel(field: HeaderField) {
  return 'name' in field ? field.name : headerFieldLabels[field.kind]
}
export function propertyDisplay(field: PropertyField, noteName?: string) {
  if (field.kind === 'checkbox') return field.value === 'true' ? t('Sim') : t('Não')
  if (field.kind === 'date') return field.value.split('-').reverse().join('/')
  if (!field.value) return ''
  if (field.title?.trim()) return field.title
  if (field.kind === 'note' && noteName) return noteName
  if (field.kind === 'file' && (attachmentId(field.value) || projectSource(field.value)))
    return field.value.slice(field.value.lastIndexOf('/') + 1)
  return field.value
}

export function materialGlyph(field: PropertyField): HeaderGlyph {
  const { kind, value } = field
  if (kind === 'note') return 'book'
  if (kind !== 'file' && kind !== 'url') return kind
  const media = webMedia(value)
  if (media) return media.kind === 'youtube' ? 'video' : 'audio'
  const av = avKind(value)
  if (av) return av
  if (assetPath.test(value)) return 'image'
  const format = documentFormat(value)
  if (format === 'txt' && /\.js$/i.test(field.title ?? '')) return 'code'
  return format || kind === 'file' ? 'file' : 'link'
}

// The target stays the same across field names, captions, different pages and time marks.
export function materialIdentity(field: PropertyField) {
  const { kind, value } = field
  if (!value || !isMaterial(kind)) return
  if (kind === 'note') return 'note:' + value.toLowerCase()
  if (kind === 'formula') return 'formula:' + value
  if (projectSource(value)) return 'project:' + destinationKey(value)
  const id = attachmentId(value, field.documentId)
  if (id) return 'asset:' + id
  const media = webMedia(value)
  if (media) return media.kind + ':' + media.id
  return 'url:' + (webAddress(value)?.href ?? value)
}

export function materialSearch(field: PropertyField, noteName?: string): HeaderSearch {
  const material = materialIdentity(field)
  const value = propertyDisplay(field, noteName)
  return material ? { key: '', value, material } : { key: headerKey(field), value }
}

function indexProperty(field: PropertyField, byId: Map<string, TreeItem>): HeaderValue {
  const { name: label, kind, value } = field
  const key = headerKey(field)
  const note = kind === 'note' && byId.get(value.toLowerCase())
  const row: HeaderValue = { key, label, value: propertyDisplay(field, note && note.kind === 'page' ? note.name : undefined) }
  if (!isMaterial(kind)) return row
  row.material = materialIdentity(field)
  if (kind === 'url' || kind === 'file') row.href = value
  if (value) row.kinds = kind === 'note' || kind === 'formula' ? [kind] : linkKinds(value)
  const terms = new Set<string>([value, field.title ?? ''])
  const reference = field.referenceId && byId.get(field.referenceId.toLowerCase())
  if (reference && reference.kind === 'page') terms.add(reference.name)
  if (kind === 'note') {
    terms.add(t('Nota'))
    if (note && note.kind === 'page') terms.add(note.name)
  } else if (kind === 'formula') {
    terms.add(t('Fórmula'))
  } else {
    terms.add(kind === 'file' ? t('Arquivo') : t('Link'))
    const service = webMedia(value)?.kind
    const format = documentFormat(value) ?? avFormat(value)
    const glyph = materialGlyph(field)
    if (service) terms.add(service)
    if (format) terms.add(format)
    if (projectSource(value)) terms.add(projectLabel(value))
    if (format === 'md') terms.add('Markdown')
    if (glyph === 'code') terms.add('JavaScript')
    if (glyph === 'video') terms.add(t('Vídeo'))
    if (glyph === 'audio') terms.add(t('Áudio'))
    if (glyph === 'image') terms.add(t('Imagem'))
  }
  terms.delete('')
  terms.delete(row.value)
  row.terms = [...terms]
  return row
}

/** Both the link picker and library search receive an already normalized needle. */
export function matchesHeader(row: HeaderValue, key: string, needle: string) {
  if (key && key !== row.key) return false
  return !needle || searchable(key ? row.value : row.label + ': ' + row.value).includes(needle) ||
    !!row.terms?.some(term => searchable(term).includes(needle))
}

// A type filter can yield several materials from the same header.
export function matchingHeaders(headers: HeaderIndex, key: string, term: string, exact: boolean, material?: string, kinds?: SearchKind[]) {
  const needle = searchable(term)
  const matches: HeaderIndex = new Map()
  for (const [id, rows] of headers) {
    const hits = rows.filter(row => {
      if (kinds?.length && !row.kinds?.some(kind => kinds.includes(kind))) return false
      if (material) return row.material === material
      if (key && exact) return row.key === key && (term ? searchable(row.value) === needle : !row.value)
      return matchesHeader(row, key, needle)
    })
    if (hits.length) matches.set(id, hits)
  }
  return matches
}

export function headerOptions(headers: HeaderIndex) {
  const fields = new Map<string, string>()
  for (const values of headers.values()) {
    for (const { key, label } of values) if (!fields.has(key)) fields.set(key, label)
  }
  return Array.from(fields, ([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
}

// Display preferences and per-note visibility don't change the available search fields.
export function buildHeaderIndex(items: TreeItem[], tags: Tag[], state: HeaderState): HeaderIndex {
  const index: HeaderIndex = new Map()
  const byId = new Map(items.map(item => [item.id, item]))
  const byPage = new Map<string, string[]>()
  for (const tag of tags) {
    if (!tag.pageIds.length) continue
    const name = tagPath(tags, tag.id)
    for (const id of tag.pageIds) {
      const paths = byPage.get(id) ?? []
      paths.push(name)
      byPage.set(id, paths)
    }
  }
  const date = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
  for (const item of items) {
    if (item.kind !== 'page') continue
    const path = [item.name]
    let parent = item.parentId && byId.get(item.parentId)
    while (parent && path.length <= byId.size) {
      path.unshift(parent.name)
      parent = parent.parentId && byId.get(parent.parentId)
    }
    const timestamp = Date.parse(state.createdAt[item.id])
    const props = (state.pages[item.id]?.fields ?? []).filter((field): field is PropertyField => 'name' in field)
    const values: Record<BuiltinKind, string> = {
      name: item.name, path: path.join(' › '), created: Number.isFinite(timestamp) ? date.format(timestamp) : '',
      tags: byPage.get(item.id)?.join(', ') ?? '',
    }
    index.set(item.id, [
      ...builtinKinds.map(key => ({ key, label: headerFieldLabels[key], value: values[key] })),
      ...props.map(field => indexProperty(field, byId)),
    ])
  }
  return index
}
