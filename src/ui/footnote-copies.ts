import { t } from '../i18n'
import { serializeMarkdown } from '../editor/codec'
import { validFootnoteId, type FootnoteData } from '../editor/footnote-reference'
import type { TreeItem } from '../shared/api'
import { readPageForEdit, writePageEdit, type PageEditContext } from './page-edit'

export interface FootnoteCopy extends FootnoteData {
  excerpt: string
}

// Keep the same copy ID for every retry, including a retry after reopening the destination.
export async function copyFootnoteToPage(api: PageEditContext['api'], sessions: PageEditContext['sessions'],
  item: TreeItem, copy: FootnoteCopy): Promise<void> {
  if (item.kind !== 'page') throw Error(t('Escolha uma nota de destino.'))
  if (!validFootnoteId(copy.id)) throw Error(t('Referência de rodapé inválida.'))
  if (!copy.text.trim()) throw Error(t('Digite o texto da nota de rodapé.'))
  const context = { api, sessions }
  const page = await readPageForEdit(item, context)
  const { doc, schema } = page.state
  const reference = schema.nodes.footnoteReference
  let present = false
  doc.descendants(node => {
    if (node.type === reference && node.attrs.id === copy.id) present = true
    return !present
  })
  if (present) return
  const marker = reference.create({ id: copy.id, text: copy.text })
  const excerpt = copy.excerpt.trim().replace(/\s*\r?\n\s*/g, ' ')
  const paragraph = schema.nodes.paragraph.create(null, excerpt ? [schema.text(excerpt), marker] : marker)
  const onlyEmptyParagraph = doc.childCount === 1 && doc.firstChild?.type === schema.nodes.paragraph && !doc.firstChild.content.size
  const tr = onlyEmptyParagraph
    ? page.state.tr.insert(1, paragraph.content)
    : page.state.tr.insert(doc.content.size, paragraph)
  await writePageEdit(context, page, tr, serializeMarkdown(tr.doc))
}
