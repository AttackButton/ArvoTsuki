import type { DesktopAPI } from '../shared/api'
import type { AttachmentReference } from '../shared/attachment-state'
import { t } from '../i18n'
import { openPDF } from '../editor/pdf-preview'
import { readingForReference } from '../editor/attachment-reading'

export async function openPdfReference(
  api: DesktopAPI,
  ref: AttachmentReference,
  detail: { id: string; page: number; y?: number }
) {
  const file = await api.readDocument(ref.src, crypto.randomUUID())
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
    await reader.ready
    preview.querySelector('.document-pdf-nav')?.dispatchEvent(new CustomEvent('pdf-open-point', { detail }))
  } catch (error) {
    dialog.close()
    throw error
  }
}
