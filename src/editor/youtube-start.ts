import { closeHistory } from '@tiptap/pm/history'
import type { EditorView } from '@tiptap/pm/view'
import { t } from '../i18n'
import { formatMediaTime } from '../shared/web-media'
import type { MediaOccurrence } from './media-actions'

export function youtubeRestartLabel(start: number) {
  return start ? t('Reproduzir a partir de {0}', formatMediaTime(start)) : t('Reproduzir do início')
}

export function commitYoutubeStart(view: EditorView, { pos, node }: MediaOccurrence, start: number, resume: boolean) {
  if (view.isDestroyed || !view.editable || node.type.name !== 'youtubeCard' || view.state.doc.nodeAt(pos) !== node ||
      !Number.isSafeInteger(start) || start < 0) return false
  const tr = view.state.tr
  if (start !== node.attrs.start) tr.setNodeAttribute(pos, 'start', start)
  if (resume !== node.attrs.resume) tr.setNodeAttribute(pos, 'resume', resume)
  if (tr.docChanged) view.dispatch(closeHistory(tr))
  return true
}
