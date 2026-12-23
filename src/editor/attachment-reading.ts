import type { Node as PMNode } from '@tiptap/pm/model'
import { attachmentId } from '../shared/attachment-identity'
import { pdfWorkspace } from './pdf-workspace'
import type { DesktopAPI } from '../shared/api'
import type { AttachmentAction, AttachmentReference, AttachmentState } from '../shared/attachment-state'

export function attachmentReference(node: PMNode): AttachmentReference | undefined {
  const { src, name, alt, documentId } = node.attrs
  if (!attachmentId(src, documentId)) return
  return { src, documentId, name: name || alt || 'Imagem' }
}

type Listener = (state: AttachmentState) => void
const listeners = new Map<string, Set<Listener>>()

export function onReadingChange(id: string, listener: Listener) {
  const list = listeners.get(id) ?? new Set()
  listeners.set(id, list)
  list.add(listener)
  return () => {
    list.delete(listener)
    if (list.size === 0) listeners.delete(id)
  }
}

// All tabs of the same library share a renderer. Broadcast changes to marks,
// leaving each already-open reader on its own page.
export function readingFor(node: PMNode, update?: DesktopAPI['attachmentDocument']) {
  const ref = attachmentReference(node)
  if (ref) return readingForReference(ref, update)
}

export function readingForReference(ref: AttachmentReference, update?: DesktopAPI['attachmentDocument']) {
  const id = attachmentId(ref.src, ref.documentId)
  if (!update || !id) return
  return {
    id, ref,
    preferences: () => pdfWorkspace()?.preferences(),
    read: () => update(ref),
    async change(action: Exclude<AttachmentAction, { type: 'copy' }>) {
      const state = await update(ref, action)
      if (action.type !== 'position') listeners.get(id)?.forEach(listener => listener(state))
      return state
    },
    listen: (listener: Listener) => onReadingChange(id, listener),
  }
}
export type Reading = NonNullable<ReturnType<typeof readingFor>>
