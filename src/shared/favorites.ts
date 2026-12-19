import { t } from '../i18n'
import { isLibraryId } from './note-link'
import { childrenByParent, isItemName, namesakeLabels, normalizeName, validateSelection } from './tree'

export type FavoriteEntry =
  | { id: string; parentId: string | null; kind: 'folder'; name: string }
  | { id: string; parentId: string | null; kind: 'shortcut'; targetId: string }

function isFavoriteEntry(value: unknown): value is FavoriteEntry {
  if (!value || typeof value !== 'object' || !('id' in value) || !isLibraryId(value.id)
    || !('parentId' in value) || (value.parentId !== null && !isLibraryId(value.parentId)) || !('kind' in value)) return false
  if (value.kind === 'folder') return 'name' in value && isItemName(value.name)
  return value.kind === 'shortcut' && 'targetId' in value && isLibraryId(value.targetId)
}

/** Visit in sidebar order, independent of the order of entries under different parents. */
export function* favoritesInTreeOrder<T extends FavoriteEntry>(entries: readonly T[]) {
  const children = childrenByParent(entries)
  const stack = (children.get(null) ?? []).slice().reverse()
  while (stack.length) {
    const entry = stack.pop()!
    yield entry
    const nested = entry.kind === 'folder' ? children.get(entry.id) : undefined
    if (nested) for (let i = nested.length - 1; i >= 0; i--) stack.push(nested[i])
  }
}

export function favoriteFolderPaths(entries: FavoriteEntry[]): Map<string | null, string> {
  const folders = entries.flatMap((entry, position) => entry.kind === 'folder' ? [{ ...entry, position }] : [])
  const labels = namesakeLabels(folders)
  const paths = new Map<string | null, string>([[null, t('Favoritos')]])
  for (const folder of favoritesInTreeOrder(folders)) {
    paths.set(folder.id, paths.get(folder.parentId) + ' / ' + (labels.get(folder.id) ?? folder.name))
  }
  return paths
}

export function validFavorites(value: unknown): value is FavoriteEntry[] {
  if (!Array.isArray(value) || !value.every(isFavoriteEntry)) return false
  const ids = new Set<string>()
  const shortcuts = new Set<string>()
  for (const entry of value) {
    if (!entry || ids.has(entry.id)) return false
    ids.add(entry.id)
    if (entry.kind === 'shortcut') {
      const key = entry.parentId + '/' + entry.targetId
      if (shortcuts.has(key)) return false
      shortcuts.add(key)
    }
  }
  // With unique IDs, anything unreachable from the root is orphaned, cyclic
  // or parented by a shortcut. None of those can be displayed in the tree.
  let reached = 0
  for (const _entry of favoritesInTreeOrder(value)) reached++
  return reached === value.length
}

function requireFolder(entries: FavoriteEntry[], parentId: string | null) {
  if (parentId !== null && !entries.some(entry => entry.id === parentId && entry.kind === 'folder')) {
    throw Error(t('Escolha uma pasta de favoritos como destino.'))
  }
}

export function createFavoriteFolder(entries: FavoriteEntry[], parentId: string | null, name: string): FavoriteEntry[] {
  requireFolder(entries, parentId)
  return [...entries, { id: crypto.randomUUID(), parentId, kind: 'folder', name: normalizeName(name) }]
}

export function addFavoriteTargets(entries: FavoriteEntry[], parentId: string | null, targetIds: readonly string[]): FavoriteEntry[] {
  requireFolder(entries, parentId)
  const pending = new Set(targetIds)
  for (const id of pending) if (!isLibraryId(id)) throw Error(t('O destino do atalho é inválido.'))
  for (const entry of entries) {
    if (entry.parentId === parentId && entry.kind === 'shortcut') pending.delete(entry.targetId)
  }
  if (!pending.size) return entries
  const additions = Array.from(pending, targetId => ({ id: crypto.randomUUID(), kind: 'shortcut' as const, parentId, targetId }))
  return [...entries, ...additions]
}

function selectedFavorites(entries: FavoriteEntry[], ids: readonly string[]) {
  const error = validateSelection(entries, ids)
  if (error) throw Error(error)
  const selected = new Set(ids)
  const roots: FavoriteEntry[] = []
  const subtree = new Set<string>()
  for (const entry of favoritesInTreeOrder(entries)) {
    if (entry.parentId !== null && subtree.has(entry.parentId)) subtree.add(entry.id)
    else if (selected.has(entry.id)) {
      roots.push(entry)
      subtree.add(entry.id)
    }
  }
  return { roots, subtree }
}

export function moveFavorites(entries: FavoriteEntry[], ids: readonly string[], parentId: string | null, beforeId: string | null = null): FavoriteEntry[] {
  requireFolder(entries, parentId)
  const { roots, subtree } = selectedFavorites(entries, ids)
  if (parentId !== null && subtree.has(parentId)) throw Error(t('Uma pasta não pode ser movida para dentro de si mesma.'))
  if (beforeId !== null && !entries.some(entry => entry.id === beforeId && entry.parentId === parentId)) {
    throw Error(t('Escolha uma posição dentro da pasta de destino.'))
  }
  if (beforeId !== null && subtree.has(beforeId)) return entries

  const rootIds = new Set(roots.map(entry => entry.id))
  const remaining = entries.filter(entry => !rootIds.has(entry.id))
  const occupied = new Set(remaining.flatMap(entry => entry.parentId === parentId && entry.kind === 'shortcut' ? [entry.targetId] : []))
  for (const entry of roots) {
    if (entry.kind !== 'shortcut') continue
    if (occupied.has(entry.targetId)) throw Error(t('A pasta de destino já contém um atalho para esse item.'))
    occupied.add(entry.targetId)
  }
  const index = beforeId === null ? remaining.length : remaining.findIndex(entry => entry.id === beforeId)
  return [...remaining.slice(0, index), ...roots.map(entry => ({ ...entry, parentId })), ...remaining.slice(index)]
}

export function removeFavorites(entries: FavoriteEntry[], ids: readonly string[]): FavoriteEntry[] {
  const { subtree } = selectedFavorites(entries, ids)
  return entries.filter(entry => !subtree.has(entry.id))
}

export function renameFavoriteFolder(entries: FavoriteEntry[], id: string, name: string): FavoriteEntry[] {
  requireFolder(entries, id)
  const newName = normalizeName(name)
  return entries.map(entry => entry.kind === 'folder' && entry.id === id ? { ...entry, name: newName } : entry)
}
