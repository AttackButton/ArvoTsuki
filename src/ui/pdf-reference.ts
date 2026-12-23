import type { DesktopAPI, TreeItem } from '../shared/api'
import type { AttachmentReference } from '../shared/attachment-state'
import { namesakeLabels } from '../shared/tree'
import { t } from '../i18n'
import { pdfButton } from '../editor/pdf-icon'
import { openPDF } from '../editor/pdf-preview'
import type { PdfPoint } from '../editor/pdf-point'
import { readingForReference } from '../editor/attachment-reading'
import { itemPathLabel } from './Library'

export function choosePdfDestination(items: TreeItem[], ids: string[]): Promise<string | undefined> {
  const byId = new Map(items.map(item => [item.id, item]))
  const labels = namesakeLabels(items)
  const title = t('Escolha uma nota para abrir esta leitura de PDF.')
  const dialog = document.createElement('dialog')
  dialog.className = 'pdf-destinations'
  dialog.setAttribute('aria-label', title)
  const heading = dialog.appendChild(document.createElement('div'))
  heading.className = 'dialog-heading'
  heading.appendChild(document.createElement('h2')).textContent = title
  const choices = dialog.appendChild(document.createElement('div'))
  choices.className = 'pdf-destination-list'
  for (const id of new Set(ids)) {
    const item = byId.get(id)
    if (item?.kind !== 'page') continue
    const button = choices.appendChild(document.createElement('button'))
    button.type = 'button'
    button.textContent = itemPathLabel(item, byId, labels, ' › ')
    button.onclick = () => dialog.close(id)
  }
  if (!choices.childElementCount) return Promise.resolve(undefined)
  const actions = dialog.appendChild(document.createElement('div'))
  actions.className = 'dialog-actions'
  const cancel = actions.appendChild(document.createElement('button'))
  cancel.type = 'button'
  cancel.textContent = t('Cancelar')
  cancel.onclick = () => dialog.close()
  return new Promise(resolve => {
    dialog.onkeydown = event => event.stopPropagation()
    dialog.onclose = () => {
      dialog.remove()
      resolve(dialog.returnValue || undefined)
    }
    document.body.append(dialog)
    dialog.showModal()
  })
}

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
  dialog.setAttribute('aria-label', ref.name)
  const header = dialog.appendChild(document.createElement('header'))
  const name = header.appendChild(document.createElement('strong'))
  name.textContent = name.title = ref.name
  const close = header.appendChild(pdfButton('X', t('Fechar') + ' · ' + ref.name, () => dialog.close()))
  close.append(t('Fechar'))
  const preview = dialog.appendChild(document.createElement('section'))
  preview.className = 'document-preview'
  let reader: ReturnType<typeof openPDF> | undefined
  dialog.onkeydown = event => event.stopPropagation()
  dialog.onclose = () => {
    reader?.destroy()
    dialog.remove()
  }
  document.body.append(dialog)
  dialog.showModal()
  try {
    reader = openPDF(preview, file.bytes, readingForReference(ref, api.attachmentDocument))
    reader.showPoint(detail)
    await reader.ready
  } catch (error) {
    dialog.close()
    throw error
  }
}
