import { t } from '../i18n'
import { documentReferences, pdfCard } from '../editor/link-occurrences'
import type { PdfLocation } from '../editor/pdf-workspace'
import type { DesktopAPI } from '../shared/api'
import type { AttachmentState } from '../shared/attachment-state'
import type { PdfCard } from '../shared/link-occurrences'
import type { PdfDestination } from '../shared/pdf-link'
import type { PageSession } from './PageSession'

export const missingPdfReading = () => t('Esta leitura de PDF não está em nenhuma nota ativa.')
const key = ({ file, reading }: PdfCard) => file + '/' + reading

// One snapshot for a click or a batch of visible citations. A reading can live
// in several notes, but cards take precedence over properties in the same note.
export async function pdfLocations(api: DesktopAPI, sessions: Map<string, PageSession>) {
  // An empty live document masks the saved card immediately after a cut.
  // Main excludes trashed notes even if a tab is still being torn down.
  const drafts = [...sessions.values()].filter(tab => !tab.editor.isDestroyed)
    .map(({ id, editor }) => ({ id, revision: null, links: [], pdfCards: documentReferences(editor.state.doc).pdfCards }))
  const [{ pdfCards }, headers] = await Promise.all([api.queryLinks({ pdfCards: true, drafts }), api.headers()])
  const sources = new Map<string, Map<string, boolean>>()
  const readings = new Map<string, Promise<AttachmentState>>()
  function add(card: PdfCard, id: string, property: boolean) {
    const name = key(card)
    const pages = sources.get(name) ?? new Map<string, boolean>()
    pages.set(id, property)
    sources.set(name, pages)
  }
  for (const [id, layout] of Object.entries(headers.pages)) {
    for (const field of layout.fields) {
      if (field.kind !== 'file') continue
      const card = pdfCard(field.value, field.documentId)
      if (card) add(card, id, true)
    }
  }
  for (const [id, cards] of Object.entries(pdfCards ?? {}))
    for (const card of cards) add(card, id, false)
  return async (dest: PdfDestination): Promise<PdfLocation> => {
    const name = key(dest)
    const pages = sources.get(name)
    if (!pages) throw Error(missingPdfReading())
    const ref = { src: '../assets/' + dest.file + '.pdf', documentId: dest.reading, name: 'PDF' }
    if (!readings.has(name)) readings.set(name, api.attachmentDocument(ref))
    const state = await readings.get(name)!
    const mark = state.marks.find(m => m.id === dest.mark)
    if (!mark) throw Error(t('Esta marcação não existe mais no PDF.'))
    return { pages: Array.from(pages, ([id, property]) => ({ id, property })), ref: { ...ref, name: state.name }, mark }
  }
}
