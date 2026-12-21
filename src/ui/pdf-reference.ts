import type { DesktopAPI } from '../shared/api'
import type { AttachmentReference } from '../shared/attachment-state'
import { t } from '../i18n'
import { openPDF } from '../editor/pdf-preview'
import type { PdfPoint } from '../editor/pdf-point'
import { readingForReference } from '../editor/attachment-reading'

export async function openPdfReference(
  api: DesktopAPI,
  ref: AttachmentReference,
  detail: PdfPoint
) {
  const file = await api.readDocument(ref.src, crypto.randomUUID())
  if (detail.signal?.aborted) return
  if (file.format !== 'pdf') throw Error(t('Não foi possível exibir o PDF.'))
  const dialog = document.createElement('dialog')
  dialog.className = 'pdf-reference document-file'
  const close = dialog.appendChild(document.createElement('button'))
  close.textContent = t('Fechar') + ' · ' + ref.name
  close.onclick = () => dialog.close()
  const preview = dialog.appendChild(document.createElement('section'))
  preview.className = 'document-preview'
  document.body.append(dialog)
  dialog.showModal()
  const reader = openPDF(preview, file.bytes, readingForReference(ref, api.attachmentDocument))
  dialog.onclose = () => {
    reader.destroy()
    dialog.remove()
  }
  try {
    reader.showPoint(detail)
    await reader.ready
  } catch (error) {
    dialog.close()
    throw error
  }
}
