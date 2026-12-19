import { avFormat } from '../shared/av-media'
import { documentFormat } from '../shared/document-file'
import { projectExtension } from '../shared/project-file'
import { attachmentId } from '../shared/attachment-identity'

export function attachmentNodeType(source: string) {
  if (documentFormat(source) || projectExtension(source)) return 'documentFile'
  if (avFormat(source)) return 'mediaFile'
}

// Absent is a legacy/original reference. Invalid must preserve the source
// block when opening Markdown, instead of changing it into another document.
export function readDocumentId(element: Element, src: string) {
  const id = element.getAttribute('data-document-id')
  return id === null ? null : attachmentId(src, id)
}

export function documentIdHTML({ src, documentId }: Record<string, string | null>) {
  const id = src && documentId != null && attachmentId(src, documentId)
  return id ? { 'data-document-id': id } : {}
}
