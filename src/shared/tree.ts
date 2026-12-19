import { t } from '../i18n'
import type { SiblingDirection, TrashEntry, TreeItem } from './api'

export const MAX_NOTEBOOK_DEPTH = 10
export const notebookDepthLimit = () => t('O limite é de {0} níveis de cadernos.', MAX_NOTEBOOK_DEPTH)
export const notebookDepthLimitMessage = notebookDepthLimit()

export function isItemName(name: unknown): name is string {
  return typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 200 && !/[\x00-\x1f]/.test(name)
}

export function normalizeName(name: unknown): string {
  if (!isItemName(name)) throw Error(t('Use um nome entre 1 e 200 caracteres.'))
  return name.trim()
}

/** Loose Markdown files imported from an older trash have neither a parent
 * nor a deletion date. Their original folder cannot be inferred. */
export function hasOriginalTrashLocation(entry: Pick<TrashEntry, 'kind' | 'parentId' | 'deletedAt'>) {
  return entry.parentId !== null || entry.kind === 'notebook' || entry.deletedAt !== null
}

/** Restored tabs may refer to pages without a live editor yet. */
export function pagesInTabOrder<T extends { id: string }>(pages: T[], openPageIds: readonly string[]): T[] {
  const byId = new Map(pages.map(page => [page.id, page]))
  const ordered: T[] = []
  for (const id of new Set(openPageIds)) {
    const page = byId.get(id)
    if (page) ordered.push(page)
  }
  return ordered
}

/** Namesakes in a library path are numbered in manual sibling order. */
export function nameInPath(node: Pick<TreeItem, 'name' | 'position'>, namesakes: readonly Pick<TreeItem, 'position'>[], index?: number) {
  if (namesakes.length < 2) return node.name
  const before = index ?? namesakes.filter(sibling => sibling.position < node.position).length
  return node.name + ' (' + (before + 1) + '/' + namesakes.length + ')'
}

export function namesakeLabels<T extends Omit<TreeItem, 'kind'> & { kind: string }>(items: readonly T[]) {
  const namesakes = new Map<string, T[]>()
  for (const item of items) {
    const key = item.parentId + '/' + item.kind + '/' + item.name
    const group = namesakes.get(key)
    if (group) group.push(item)
    else namesakes.set(key, [item])
  }
  const labels = new Map<string, string>()
  for (const group of namesakes.values()) {
    if (group.length < 2) continue
    group.sort((a, b) => a.position - b.position)
    group.forEach((item, index) => labels.set(item.id, nameInPath(item, group, index)))
  }
  return labels
}

export function childrenByParent<T extends Pick<TreeItem, 'parentId'>>(items: readonly T[]) {
  const groups = new Map<string | null, T[]>()
  for (const node of items) {
    const siblings = groups.get(node.parentId) ?? []
    siblings.push(node)
    groups.set(node.parentId, siblings)
  }
  return groups
}

/** Notes in sidebar order, including the contents of collapsed notebooks. */
export function notesInNotebook(items: TreeItem[], notebookId: string): TreeItem[] {
  const groups = childrenByParent(items)
  const notes: TreeItem[] = []
  function visit(parentId: string) {
    const children = groups.get(parentId)
    if (!children) return
    for (const child of children.sort((a, b) => a.position - b.position)) {
      if (child.kind === 'page') notes.push(child)
      else visit(child.id)
    }
  }
  visit(notebookId)
  return notes
}

/** A selected ancestor carries its descendants. The inserted block follows the
 * original tree order, regardless of the order in which its rows were clicked. */
export function selectionRoots(items: TreeItem[], ids: string[]): TreeItem[] {
  const selected = new Set(ids)
  const children = childrenByParent(items)
  const result: TreeItem[] = []
  function visit(parentId: string | null) {
    const siblings = children.get(parentId)
    if (!siblings) return
    for (const child of siblings.sort((a, b) => a.position - b.position)) {
      if (selected.has(child.id)) result.push(child)
      else if (child.kind === 'notebook') visit(child.id)
    }
  }
  visit(null)
  return result
}

/** Move each selected run past one unselected sibling, keeping its parent. */
export function siblingStepOrders(items: TreeItem[], ids: string[], direction: SiblingDirection): TreeItem[][] {
  if (!ids.length) return []
  const roots = selectionRoots(items, ids)
  const selected = new Set(roots.map(item => item.id))
  const groups = childrenByParent(items)
  const orders: TreeItem[][] = []
  for (const parent of new Set(roots.map(item => item.parentId))) {
    const siblings = groups.get(parent)!
    siblings.sort((a, b) => a.position - b.position)
    // Start at the destination edge so every selected item takes at most one step.
    if (direction === 'down') siblings.reverse()
    let changed = false
    for (let i = 1; i < siblings.length; i++) {
      const current = siblings[i]
      const previous = siblings[i - 1]
      if (selected.has(current.id) && !selected.has(previous.id)) {
        siblings[i - 1] = current
        siblings[i] = previous
        changed = true
      }
    }
    if (changed) orders.push(direction === 'down' ? siblings.reverse() : siblings)
  }
  return orders
}

export function validateSelection(items: readonly Pick<TreeItem, 'id'>[], ids: readonly string[]): string | null {
  if (!Array.isArray(ids) || ids.length === 0) return t('Selecione ao menos um item.')
  const existing = new Set(items.map((node) => node.id))
  return ids.every((id) => existing.has(id)) ? null : t('O item não existe.')
}

export function validateMoveMany(
  items: TreeItem[],
  ids: string[],
  parentId: string | null,
): string | null {
  const invalid = validateSelection(items, ids)
  if (invalid) return invalid

  const selected = new Set(ids)
  const byId = new Map(items.map((node) => [node.id, node]))
  const visited = new Set<string>()
  let ancestor = parentId
  while (ancestor !== null) {
    if (selected.has(ancestor) || visited.has(ancestor))
      return t('Esse destino criaria uma referência circular.')
    visited.add(ancestor)
    const parent = byId.get(ancestor)
    if (parent?.kind !== 'notebook') return t('O destino precisa ser um caderno.')
    ancestor = parent.parentId
  }

  const roots = selectionRoots(items, ids)
  const children = childrenByParent(items)
  function fits(node: TreeItem, level: number): boolean {
    if (node.kind === 'page') return true
    return (
      level <= MAX_NOTEBOOK_DEPTH &&
      (children.get(node.id) ?? []).every((child) => fits(child, level + 1))
    )
  }
  return roots.every((node) => fits(node, visited.size + 1))
    ? null
    : notebookDepthLimit()
}

export function validateMove(items: TreeItem[], id: string, parentId: string | null): string | null {
  return validateMoveMany(items, [id], parentId)
}
