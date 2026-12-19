import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { t } from '../i18n'
import type { DesktopAPI } from '../shared/api'
import type { ReadingMark } from '../shared/attachment-state'
import { pdfDestination, pdfHref, type PdfDestination, type PdfFormat } from '../shared/pdf-link'
import { documentLinks } from './link-occurrences'
import { exportCopy } from './pdf-card'

type ReaderApi = Pick<DesktopAPI, 'attachmentDocument'>

export function citationText(filename: string, mark: ReadingMark, format: PdfFormat) {
  const name = filename.replace(/\.pdf$/i, '') || filename
  const page = t('Pág.') + ' ' + mark.page
  const title = name + ' · ' + page
  const text = (mark.kind === 'comment' ? mark.comment : mark.label)?.replace(/\s+/g, ' ').trim() || title
  const label = format === 'page' ? page : format === 'dots' ? '…' : format === 'title' ? name :
    format === 'text' ? text.slice(0, 100) + (text.length > 100 ? '…' : '') + ' · ' + page :
    text === page ? title : text + '  —  ' + title
  return { label, title: (title + ' · ' + text).slice(0, 600) }
}

async function readCitation(api: ReaderApi, target: PdfDestination) {
  const ref = { src: '../assets/' + target.file + '.pdf', documentId: target.reading, name: 'PDF' }
  const state = await api.attachmentDocument(ref)
  return { ref: { ...ref, name: state.name }, mark: state.marks.find(m => m.id === target.mark) }
}

export async function exportCitationPdf(api: ReaderApi, target: PdfDestination) {
  const { ref } = await readCitation(api, target)
  exportCopy(document.body, ref)
}

// The same href can have been pasted more than once. Match the clicked range,
// then guard it against edits while the reading loads from the library.
export async function changeCitationFormat(api: ReaderApi, editor: Editor,
  source: { href: string; pos: number; label: string }, format: PdfFormat) {
  const changed = () => Error(t('O link mudou. Abra a ocorrência novamente.'))
  const target = pdfDestination(source.href)
  if (!target || editor.isDestroyed || !editor.isEditable) throw changed()
  if (target.format === format) return
  const { doc } = editor.state
  const link = documentLinks(doc).find(l => l.from === source.pos && l.href === source.href && l.label === source.label)
  if (!link || link.isMedia) throw changed()
  const { ref, mark } = await readCitation(api, target)
  if (!mark || editor.isDestroyed || !editor.isEditable || editor.state.doc !== doc) throw changed()
  const { state, view } = editor
  const { label, title } = citationText(ref.name, mark, format)
  const href = pdfHref({ ...target, format })
  const marks = doc.nodeAt(link.from)!.marks.map(m => m.type.name === 'link'
    ? m.type.create({ ...m.attrs, href, title }) : m)
  const tr = closeHistory(state.tr).replaceWith(link.from, link.to, state.schema.text(label, marks))
  view.dispatch(tr)
  view.dispatch(closeHistory(editor.state.tr))
  view.focus()
}
