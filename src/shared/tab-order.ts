import type { TreeItem } from './api'
import { compareNames } from './sorting'

export type TabGroupBasis = 'parent' | 'root'
export type TabOrder = TabGroupBasis | 'name'

export function tabGroupId(page: TreeItem, byId: ReadonlyMap<string, TreeItem>, basis: TabGroupBasis) {
  if (basis === 'parent' || !page.parentId) return page.parentId
  let notebook = byId.get(page.parentId)
  while (notebook?.parentId) notebook = byId.get(notebook.parentId)
  return notebook?.id ?? page.parentId
}

export function orderOpenTabs(ids: string[], items: TreeItem[], order: TabOrder): string[] {
  const byId = new Map(items.map(item => [item.id, item]))
  const pages = ids.map(id => byId.get(id))
  if (!pages.every((page): page is TreeItem => page?.kind === 'page')) return ids
  if (order === 'name') return pages.sort((a, b) => compareNames(a.name, b.name)).map(page => page.id)

  // Map insertion order keeps each notebook at its first occurrence.
  const groups = new Map<string | null, string[]>()
  for (const page of pages) {
    const key = tabGroupId(page, byId, order)
    const group = groups.get(key)
    if (group) group.push(page.id)
    else groups.set(key, [page.id])
  }
  return [...groups.values()].flat()
}
