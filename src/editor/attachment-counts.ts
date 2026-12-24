import type { EditorView } from '@tiptap/pm/view'
import { t } from '../i18n'
import { attachmentId } from '../shared/attachment-identity'
import { readingKey, type MediaCard } from '../shared/link-occurrences'

export type AttachmentKind = 'pdf' | MediaCard['kind']
export interface AttachmentCount {
  kind: AttachmentKind
  total: number
  notes: number
  open: (button: HTMLButtonElement, pos: number) => void
}
export type AttachmentCounts = Map<string, AttachmentCount>
const counts = new WeakMap<EditorView, AttachmentCounts>()

export function setCaptionCounts(view: EditorView, next?: AttachmentCounts) {
  if (next) counts.set(view, next)
  else counts.delete(view)
  for (const title of view.dom.querySelectorAll('.pdf-card figcaption > strong, .media-file figcaption > strong'))
    title.dispatchEvent(new Event('attachment-counts'))
}

function description({ kind, notes }: AttachmentCount) {
  if (notes === 1) return t('Outras ocorrências nesta nota')
  if (kind === 'image') return t('Outras notas com esta imagem')
  if (kind === 'video') return t('Outras notas com este vídeo')
  if (kind === 'audio') return t('Outras notas com este áudio')
  return t('Outras notas com este PDF')
}

export function countButton(view: EditorView, key: string, getPos: () => number | undefined) {
  const button = document.createElement('button')
  button.type = 'button'
  button.setAttribute('aria-haspopup', 'dialog')
  button.setAttribute('aria-expanded', 'false')
  button.onclick = event => {
    event.preventDefault()
    event.stopPropagation()
    const pos = getPos()
    if (pos !== undefined) counts.get(view)?.get(key)?.open(button, pos)
  }
  return button
}

export function labelCount(button: HTMLButtonElement, count: AttachmentCount) {
  button.className = 'attachment-count ' + count.kind + '-occurrence-count'
  button.title = description(count)
  button.setAttribute('aria-label', button.title + ' · ' + count.total)
  // Keep native text ranges around inline images free of presentation data.
  if (count.kind === 'pdf') button.textContent = String(count.total)
  else button.dataset.count = String(count.total)
}

// Keep the caption button independent of the decoder and the reader's node view.
export function bindAttachmentCount(title: HTMLElement, kind: Exclude<AttachmentKind, 'image'>,
  ref: { src: string; documentId?: string | null }, view: EditorView, getPos: () => number | undefined) {
  const file = attachmentId(ref.src), reading = attachmentId(ref.src, ref.documentId)
  if (!file || !reading) return
  const key = kind + '/' + readingKey({ file, reading })
  const button = countButton(view, key, getPos)
  function update() {
    const count = counts.get(view)?.get(key)
    if (!count) { button.remove(); return }
    labelCount(button, count)
    if (!button.parentElement) title.after(button)
  }
  title.addEventListener('attachment-counts', update)
  update()
}
