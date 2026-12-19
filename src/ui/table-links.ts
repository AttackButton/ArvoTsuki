import { t } from '../i18n'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Selection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { serializeMarkdown } from '../editor/codec'
import { revealHeadingPosition } from '../editor/heading-fold'
import type { TreeItem } from '../shared/api'
import { tableLink } from '../shared/note-link'
import { readPageForEdit, writePageEdit, type PageEditContext } from './page-edit'

type Page = Pick<TreeItem, 'id' | 'name'>

function tables(doc: PMNode) {
  const entries: { pos: number; id: string | null }[] = []
  doc.descendants((node, pos) => {
    if (node.type.spec.tableRole === 'table') entries.push({ pos, id: node.attrs.tableId })
    return !node.isTextblock
  })
  return entries
}

export function tableAnchorPosition(doc: PMNode, id: string) {
  const matches = tables(doc).filter(entry => entry.id === id)
  if (!matches.length) throw Error(t('A tabela de destino já não está nesta nota.'))
  if (matches.length > 1) throw Error(t('Mais de uma tabela usa o mesmo identificador nesta nota.'))
  return matches[0].pos
}

/** Save the UUID before putting a link on the clipboard. A queued write
 * must never point at another table that happens to be at the old position. */
export async function ensureTableLink(context: PageEditContext, item: Page, pos: number, original: PMNode) {
  const page = await readPageForEdit(item, context)
  const { doc } = page.state
  if (pos > doc.content.size || doc.nodeAt(pos) !== original || original.type.spec.tableRole !== 'table')
    throw Error(t('A tabela mudou. Abra o menu dela novamente para copiar o link.'))
  const ordinal = tables(doc).findIndex(entry => entry.pos === pos) + 1
  const id = original.attrs.tableId || crypto.randomUUID()
  if (original.attrs.tableId) tableAnchorPosition(doc, id)
  else {
    const tr = page.state.tr.setMeta('addToHistory', false).setNodeAttribute(pos, 'tableId', id)
    await writePageEdit(context, page, tr, serializeMarkdown(tr.doc))
  }
  return { href: tableLink(item.id, id), label: t('Tabela') + ' ' + ordinal + ' · ' + item.name }
}

export function jumpToTable(view: EditorView, pos: number) {
  if (view.state.doc.nodeAt(pos)?.type.spec.tableRole !== 'table') return
  revealHeadingPosition(view, pos + 1)
  const selection = Selection.near(view.state.doc.resolve(pos + 1))
  view.dispatch(view.state.tr.setSelection(selection).scrollIntoView())
  view.focus()
}
