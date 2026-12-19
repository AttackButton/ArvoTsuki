import { t } from '../i18n'
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { documentFormat } from '../shared/document-file'
import { isMediaHead } from './list-depth'
import { documentLinks } from './link-occurrences'
import type { MediaOccurrence } from './media-actions'
import { webImageFormatHint } from '../shared/animated-image'
import { attachmentNodeType } from './attachment-node'
import { webAddress } from '../shared/web-links'
import { rememberWebsiteUpdate, websiteAlias } from './website-link'
import { mediaName } from './media-file'

/** Convert a whole text link on demand. A bare URL from an older note can
 * be a view decoration, with no link mark in the document. */
export function showLinkedMedia(state: EditorState, pos: number | null, href: string, dispatch?: (tr: Transaction) => void): boolean {
  const url = webAddress(href)
  if (!url || pos === null || pos < 0 || pos > state.doc.content.size) return false
  const image = webImageFormatHint(url)
  const attachment = attachmentNodeType(href)
  const $pos = state.doc.resolve(pos)
  const line = $pos.parent
  const text = line.firstChild
  if (line.type !== state.schema.nodes.paragraph || line.childCount !== 1 || !text?.isText) return false
  const link = state.schema.marks.link.isInSet(text.marks)
  if (text.marks.length !== (link ? 1 : 0) || (link ? link.attrs.href !== href : text.text !== href)) return false
  if (link && !link.eq(link.type.create({ href, title: link.attrs.title }))) return false
  const title = link?.attrs.title
  const label = text.text === href ? mediaName(href) : text.text!
  if (!label.trim()) return false

  let from = $pos.start(), to = $pos.end(), selected = from
  let replacement: PMNode | Fragment
  if (image) {
    replacement = state.schema.nodes.image.create({ src: href, alt: label, title })
  } else if (attachment) {
    // A block player has no paragraph alignment, indentation or link title.
    if (title || !line.hasMarkup(state.schema.nodes.paragraph)) return false
    const card = state.schema.nodes[attachment].create({ src: href, name: label })
    const parent = $pos.node(-1), index = $pos.index(-1)
    from = selected = $pos.before()
    to = $pos.after()
    replacement = card
    if (!parent.canReplaceWith(index, index + 1, card.type)) {
      // List items require a paragraph before a block card in their first line.
      const head = state.schema.nodes.paragraph.create()
      replacement = Fragment.fromArray([head, card])
      if (!parent.canReplace(index, index + 1, replacement)) return false
      selected += head.nodeSize
    }
  } else return false
  if (dispatch) {
    const tr = state.tr.replaceWith(from, to, replacement)
    dispatch(closeHistory(tr).setSelection(NodeSelection.create(tr.doc, selected)).scrollIntoView())
  }
  return true
}

/** Convert just the clicked text, including links in a paragraph or a list.
 * Let ProseMirror split the textblock around the new block atom. */
export function linkedPreview(state: EditorState, pos: number | null, href: string) {
  const url = webAddress(href)
  if (!url || pos === null || webImageFormatHint(url)) return
  const pdf = documentFormat(href) === 'pdf'
  if (!pdf && attachmentNodeType(href)) return
  const range = documentLinks(state.doc).find(link => link.href === href && link.from <= pos && pos <= link.to)
  if (!range) return
  const { from, to, label } = range
  const start = state.doc.resolve(from)
  if (!start.parent.isTextblock || !start.sameParent(state.doc.resolve(to)) ||
      !state.doc.slice(from, to).content.content.every(child => child.isText)) return
  return {
    pdf,
    convert(view: EditorView) {
      if (!view.editable || view.state.doc !== state.doc) return
      const type = pdf ? state.schema.nodes.documentFile : state.schema.nodes.websiteCard
      const card = type.create({ src: href, name: pdf && label === href ? mediaName(href) : label })
      const tr = state.tr.replaceRangeWith(from, to, card)
      let at: number | undefined
      tr.doc.nodesBetween(tr.mapping.map(from, -1), tr.mapping.map(to), (node, index) => {
        if (node === card) at = index
      })
      if (at === undefined) return
      view.dispatch(closeHistory(tr).setSelection(NodeSelection.create(tr.doc, at)).scrollIntoView())
      view.focus()
      view.nodeDOM(at)?.dispatchEvent(new Event('open-preview'))
    },
  }
}

export function restorePreviewLink(view: EditorView, pos: number, node: PMNode) {
  if (!view.editable || view.state.doc.nodeAt(pos) !== node || !webAddress(node.attrs.src)) return
  const { schema, tr } = view.state
  const href = node.attrs.src
  const link = schema.text(node.attrs.name || href, [schema.marks.link.create({ href })])
  const start = tr.doc.resolve(pos)
  const head = isMediaHead(start.parent, start.index()) ? start.nodeBefore : null
  const from = pos - (head?.nodeSize ?? 0)
  tr.replaceWith(from, pos + node.nodeSize, schema.nodes.paragraph.create(head?.attrs, link))
  view.dispatch(closeHistory(tr).setSelection(TextSelection.create(tr.doc, from + 1 + link.nodeSize)).scrollIntoView())
  view.focus()
}

export function editPreviewLink(view: EditorView, { pos, node }: MediaOccurrence, src: string, title?: string) {
  if (view.isDestroyed || !view.editable || pos > view.state.doc.content.size ||
      view.state.doc.nodeAt(pos) !== node || !webAddress(node.attrs.src))
    return t('O cartão mudou. Abra o menu novamente para editar o link.')
  if (!webAddress(src)) return t('Informe um endereço HTTP ou HTTPS válido.')
  if (node.type.name === 'documentFile' && documentFormat(src) !== 'pdf')
    return t('Informe um link direto para um arquivo PDF.')
  const name = (title ?? websiteAlias(node)) || src
  if (node.attrs.src === src && node.attrs.name === name) return
  const tr = view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, src, name })
  if (node.type.name === 'websiteCard' && title === undefined) rememberWebsiteUpdate(node, tr.doc.nodeAt(pos)!)
  view.dispatch(closeHistory(tr).setSelection(NodeSelection.create(tr.doc, pos)).scrollIntoView())
}
