import type { TreeItem } from './api'

/** The document that contains the link determines the parent, even when a
 * different notebook is selected in the tree. Missing fixed folders fall back
 * to this same parent, including notes at the library root. */
export function linkNoteParent(source: TreeItem, items: TreeItem[], folder: string) {
  if (folder === 'root') return null
  if (folder === 'current' || folder === 'after') return source.parentId
  return items.some(item => item.kind === 'notebook' && item.id === folder) ? folder : source.parentId
}
