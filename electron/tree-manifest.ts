import { t } from '../src/i18n'
import { randomUUID } from 'node:crypto'
import type { TreeItem } from '../src/shared/api'
import { MAX_NOTEBOOK_DEPTH, notebookDepthLimit, normalizeName, validateMoveMany } from '../src/shared/tree'
import { isId } from './preferences'

export type ManifestItem =
  | { kind: 'notebook'; name: string; children?: ManifestItem[] }
  | { kind: 'page'; name: string; markdown?: string }

export interface TreeManifest {
  parentId?: string
  items: ManifestItem[]
}

export interface ImportResult {
  created: number
  reused: number
  items: TreeItem[]
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error(t('Esperado um objeto no manifesto.'))
  return value as Record<string, unknown>
}

function checkFields(value: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw Error(t('Campo desconhecido no manifesto: {0}', key))
  }
}

function parseItems(value: unknown, level: number): ManifestItem[] {
  if (!Array.isArray(value)) throw Error(t('Os itens do manifesto precisam estar em uma lista.'))
  const names = new Set<string>()
  const result: ManifestItem[] = []
  for (const valueItem of value) {
    const item = record(valueItem)
    const name = normalizeName(item.name)
    if (/\p{Surrogate}/u.test(name)) throw Error(t('O nome contém Unicode inválido.'))
    if (names.has(name)) throw Error(t('Nome repetido no mesmo nível do manifesto: {0}', name))
    names.add(name)
    if (item.kind === 'notebook') {
      checkFields(item, ['kind', 'name', 'children'])
      if (level > MAX_NOTEBOOK_DEPTH) throw Error(notebookDepthLimit())
      const notebook: ManifestItem = { kind: 'notebook', name }
      if (Object.hasOwn(item, 'children')) notebook.children = parseItems(item.children, level + 1)
      result.push(notebook)
    } else if (item.kind === 'page') {
      checkFields(item, ['kind', 'name', 'markdown'])
      const page: ManifestItem = { kind: 'page', name }
      if (Object.hasOwn(item, 'markdown')) {
        if (typeof item.markdown !== 'string' || /\p{Surrogate}/u.test(item.markdown))
          throw Error(t('O Markdown da nota precisa ser texto Unicode válido: {0}', name))
        page.markdown = item.markdown
      }
      result.push(page)
    } else {
      throw Error(t('Tipo de item inválido no manifesto: {0}', name))
    }
  }
  return result
}

export function parseTreeManifest(value: unknown): TreeManifest {
  const manifest = record(value)
  checkFields(manifest, ['parentId', 'items'])
  if (Object.hasOwn(manifest, 'parentId')) {
    if (!isId(manifest.parentId)) throw Error(t('Identificador do caderno de destino inválido.'))
    return { parentId: manifest.parentId, items: parseItems(manifest.items, 2) }
  }
  return { items: parseItems(manifest.items, 1) }
}

export function planTreeImport(manifest: TreeManifest, existing: TreeItem[]) {
  const parentId = manifest.parentId ?? null
  if (parentId && !existing.some((node) => node.id === parentId && node.kind === 'notebook'))
    throw Error(t('O destino precisa ser um caderno existente.'))

  // Name lookup must also distinguish duplicate names allowed by the desktop interface.
  const names = new Map<string | null, Map<string, TreeItem | null>>()
  const positions = new Map<string | null, number>()
  for (const node of existing) {
    const siblings = names.get(node.parentId) ?? new Map<string, TreeItem | null>()
    siblings.set(node.name, siblings.has(node.name) ? null : node)
    names.set(node.parentId, siblings)
    positions.set(node.parentId, Math.max(positions.get(node.parentId) ?? 0, node.position + 1))
  }

  const items: TreeItem[] = []
  const additions: TreeItem[] = []
  const newPages: { item: TreeItem; markdown: string }[] = []
  const existingPages: { item: TreeItem; markdown?: string }[] = []
  const visit = (entry: ManifestItem, parent: string | null) => {
    let node = names.get(parent)?.get(entry.name)
    if (node === null) throw Error(t('Nome ambíguo no destino: {0}', entry.name))
    if (node) {
      if (node.kind !== entry.kind) throw Error(t('Já existe outro tipo de item com o nome: {0}', entry.name))
      if (entry.kind === 'page') existingPages.push({ item: node, markdown: entry.markdown })
    } else {
      const position = positions.get(parent) ?? 0
      node = { id: randomUUID(), parentId: parent, kind: entry.kind, name: entry.name, position }
      positions.set(parent, position + 1)
      additions.push(node)
      if (entry.kind === 'page') newPages.push({ item: node, markdown: entry.markdown ?? '' })
    }
    items.push(node)
    if (entry.kind === 'notebook') {
      for (const child of entry.children ?? []) visit(child, node.id)
    }
    return node.id
  }
  const roots = manifest.items.map((entry) => visit(entry, parentId))
  if (roots.length) {
    const invalid = validateMoveMany([...existing, ...additions], roots, parentId)
    if (invalid) throw Error(invalid)
  }
  return { items, additions, newPages, existingPages }
}
