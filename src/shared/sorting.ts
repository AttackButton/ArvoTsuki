import { t } from '../i18n'
import type { SortOptions, SortOrder, TreeItem } from './api'

export const compareNames = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' }).compare

export function validateSortOptions(options: unknown): asserts options is SortOptions {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw Error(t('Opções de ordenação inválidas.'))
  const fields = Object.keys(options)
  if (fields.length !== 3 || !['notebooks', 'pages', 'grouping'].every((key) => fields.includes(key)))
    throw Error(t('Campos de ordenação inválidos.'))
  const { notebooks, pages, grouping } = options as Record<string, unknown>
  for (const order of [notebooks, pages]) {
    if (order !== 'keep' && order !== 'asc' && order !== 'desc')
      throw Error(t('Direção de ordenação inválida.'))
  }
  if (grouping !== 'keep' && grouping !== 'notebooks-first' && grouping !== 'pages-first')
    throw Error(t('Agrupamento de ordenação inválido.'))
}

function sortKind(siblings: TreeItem[], kind: TreeItem['kind'], order: SortOrder) {
  const items = siblings.filter((item) => item.kind === kind)
  if (order === 'keep') return items
  const sign = order === 'asc' ? 1 : -1
  return items.sort((a, b) => sign * compareNames(a.name, b.name))
}

/** The input is in current sibling order. Stable sort keeps that order for collating-equal names. */
export function sortSiblingItems(siblings: TreeItem[], options: SortOptions): TreeItem[] {
  const notebooks = sortKind(siblings, 'notebook', options.notebooks)
  const pages = sortKind(siblings, 'page', options.pages)
  if (options.grouping === 'notebooks-first') return [...notebooks, ...pages]
  if (options.grouping === 'pages-first') return [...pages, ...notebooks]

  let notebookIndex = 0
  let pageIndex = 0
  return siblings.map((item) =>
    item.kind === 'notebook' ? notebooks[notebookIndex++] : pages[pageIndex++],
  )
}
