import { t } from '../i18n'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, type Selection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { DesktopAPI } from '../shared/api'

type CopyImage = DesktopAPI['copyNoteImage']

function selectedImage(selection: Selection) {
  if (selection.ranges.length !== 1) return null
  const node = selection instanceof NodeSelection ? selection.node : selection.$from.nodeAfter
  return node?.type.name === 'image' && selection.to - selection.from === node.nodeSize ? node : null
}

export async function copySelectedImage(view: EditorView, copy: CopyImage, selection = view.state.selection, event?: ClipboardEvent) {
  const image = selectedImage(selection)
  if (!image) throw Error(t('Selecione uma imagem da nota.'))
  const { dom } = view.serializeForClipboard(selection.content())
  const label = image.attrs.alt || image.attrs.title || t('Imagem')
  const token = event ? crypto.randomUUID() : undefined
  if (token) dom.firstElementChild!.setAttribute('data-notarium-copy', token)
  const html = dom.innerHTML
  if (event?.clipboardData) {
    // Put the editable item on the clipboard immediately, including on cut or
    // if reading the original file fails. The bitmap is added atomically later.
    event.clipboardData.setData('text/html', html)
    event.clipboardData.setData('text/plain', label)
    event.preventDefault()
    if (event.type === 'cut' && view.editable)
      view.dispatch(closeHistory(view.state.tr.deleteSelection()).setMeta('uiEvent', 'cut').scrollIntoView())
  }
  await copy(image.attrs.src, html, label, token)
}

export function imageClipboardEvent(view: EditorView, event: ClipboardEvent, copy: CopyImage | undefined, notify: (error: unknown) => void) {
  if (!copy || !event.isTrusted || !event.clipboardData || !selectedImage(view.state.selection)) return false
  void copySelectedImage(view, copy, view.state.selection, event).catch(notify)
  return true
}
