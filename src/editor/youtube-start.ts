import { closeHistory } from '@tiptap/pm/history'
import type { EditorView } from '@tiptap/pm/view'
import { t } from '../i18n'
import { formatMediaTime } from '../shared/web-media'
import type { MediaOccurrence } from './media-actions'

export function youtubeRestartLabel(start: number) {
  return start ? t('Reproduzir a partir de {0}', formatMediaTime(start)) : t('Reproduzir do início')
}

function editableCard(view: EditorView, { pos, node }: MediaOccurrence) {
  return !view.isDestroyed && view.editable && node.type.name === 'youtubeCard' &&
    pos >= 0 && pos < view.state.doc.content.size && view.state.doc.nodeAt(pos) === node
}

export function commitYoutubeTitle(view: EditorView, card: MediaOccurrence, title: string) {
  if (!editableCard(view, card) || typeof title !== 'string' || !title.trim() || /[\0\r\n\u2028\u2029]/.test(title)) return false
  const value = title.trim()
  if (value !== card.node.attrs.title) view.dispatch(closeHistory(view.state.tr.setNodeAttribute(card.pos, 'title', value)))
  return true
}

export function commitYoutubeStart(view: EditorView, card: MediaOccurrence, start: number, resume: boolean) {
  if (!editableCard(view, card) || !Number.isSafeInteger(start) || start < 0) return false
  const { pos, node } = card
  const tr = view.state.tr
  if (start !== node.attrs.start) tr.setNodeAttribute(pos, 'start', start)
  if (resume !== node.attrs.resume) tr.setNodeAttribute(pos, 'resume', resume)
  if (tr.docChanged) view.dispatch(closeHistory(tr))
  return true
}
