import { t } from '../i18n'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { ImportedImage } from '../shared/api'
import { assetPath } from '../shared/image-asset'
import { attachmentSourceURL } from '../shared/media-source-url'
import type { MediaOccurrence } from './media-actions'

// A pending import or a tab change may invalidate the target while the
// dialog is open. Another occurrence may even have exactly the same src.
export function assertImageEditable(view: EditorView, { node, pos }: MediaOccurrence) {
  if (view.isDestroyed || !view.editable || node.type.name !== 'image' ||
      pos < 0 || pos >= view.state.doc.content.size || view.state.doc.nodeAt(pos) !== node)
    throw Error(t('A imagem ou a nota mudou. Abra o editor de imagem novamente.'))
}

export function applyImageEdit(view: EditorView, item: MediaOccurrence, image: ImportedImage, mode: 'replace' | 'copy') {
  assertImageEditable(view, item)
  if (!assetPath.test(image.src)) throw Error(t('Não foi possível guardar a imagem editada na biblioteca.'))
  const { node, pos } = item
  const { src, sourceUrl } = node.attrs
  const sameFile = image.src === src
  if (sameFile && mode === 'replace') return

  // Image dimensions constrain a single axis. Keeping it lets the new bitmap
  // supply the other one. A new file inherits neither playback nor a previous
  // document's explicit UUID. Identical bytes can reuse the original node.
  const edited = sameFile ? node : node.type.create({
    ...node.attrs,
    src: image.src,
    sourceUrl: attachmentSourceURL(image.src, sourceUrl ?? src),
    documentId: null,
    playbackMode: null,
  }, null, node.marks)
  const end = pos + node.nodeSize
  const start = mode === 'copy' ? end : pos
  const point = view.state.doc.resolve(start)
  if (!point.parent.canReplaceWith(point.index(), point.index() + (mode === 'copy' ? 0 : 1), edited.type, edited.marks))
    throw Error(t('Não é possível inserir a imagem editada aqui.'))

  const tr = closeHistory(view.state.tr).replaceWith(start, end, edited)
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, start)).scrollIntoView())
  view.dispatch(closeHistory(view.state.tr))
}
