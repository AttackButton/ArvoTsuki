import { getLanguage, t } from '../i18n'
import type { TrashEntry, TreeItem } from '../shared/api'

type ItemCounts = Pick<TrashEntry, 'notebookCount' | 'pageCount'>

export function describeTrashItems(items: number) {
  return items === 1 ? t('1 item') : t('{0} itens', items)
}

export function describeTrashCounts(groups: number, items: number) {
  const rows = groups === 1 ? t('1 grupo') : t('{0} grupos', groups)
  return rows + ' · ' + describeTrashItems(items)
}

export function countLibrarySelection(items: TreeItem[], selected: ReadonlySet<string>): ItemCounts {
  const byId = new Map(items.map(item => [item.id, item]))
  let notebookCount = 0
  let pageCount = 0
  for (const item of items) {
    let ancestor: TreeItem | undefined = item
    while (ancestor && !selected.has(ancestor.id)) {
      ancestor = ancestor.parentId ? byId.get(ancestor.parentId) : undefined
    }
    if (ancestor) {
      if (item.kind === 'notebook') notebookCount++
      else pageCount++
    }
  }
  return { notebookCount, pageCount }
}

export function describeItemCounts({ notebookCount, pageCount }: ItemCounts) {
  const parts = [
    notebookCount > 0 && (notebookCount === 1 ? t('1 caderno') : t('{0} cadernos', notebookCount)),
    pageCount > 0 && (pageCount === 1 ? t('1 nota') : t('{0} notas', pageCount)),
  ].filter((value): value is string => !!value)
  return new Intl.ListFormat(getLanguage()).format(parts)
}

const verbs = { trash: 'enviad', restore: 'restaurad', delete: 'excluíd', move: 'movid', remove: 'removid' }
const complements = { trash: t('para a lixeira'), restore: '', delete: 'permanentemente', move: '', remove: '' }

export function libraryActionMessage(counts: ItemCounts, action: keyof typeof verbs, complement = complements[action]) {
  if (getLanguage() !== 'pt-BR') {
    const items = describeItemCounts(counts)
    switch (action) {
      case 'trash': return t('Itens enviados para a lixeira. {0}', items)
      case 'restore': return t('Itens restaurados. {0}', items)
      case 'delete': return t('Exclusão permanente. {0}', items)
      case 'move': return t('Itens movidos. {0} {1}', items, complement)
      case 'remove': return t('Itens removidos. {0} {1}', items, complement)
    }
  }
  const gender = counts.notebookCount > 0 ? 'o' : 'a'
  const plural = counts.notebookCount + counts.pageCount > 1 ? 's' : ''
  return [describeItemCounts(counts), verbs[action] + gender + plural, complement].filter(Boolean).join(' ') + '.'
}
