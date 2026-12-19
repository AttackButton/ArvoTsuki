import type { Node as PMNode } from '@tiptap/pm/model'
import type { DesktopAPI, PageSearchHit, TreeItem } from '../shared/api'
import { isLocalPdf } from '../shared/document-file'
import { isOCRImage } from '../shared/image-asset'
import { notesInNotebook, selectionRoots } from '../shared/tree'
import { inspectPdfOcr } from '../editor/pdf-ocr'
import type { PageSession } from './PageSession'

export interface OcrFile {
  src: string
  name?: string
  // Restrict PDF clearing to the pages that actually matched an OCR query.
  only?: Set<number>
}

export type ClearScope =
  | { kind: 'library' }
  | { kind: 'notes'; title: string; ids: string[] }
  | { kind: 'files'; title: string; files: OcrFile[] }

export type OcrScope = ClearScope | { kind: 'note'; id: string; name: string }

export function ocrFile(node: PMNode): OcrFile | undefined {
  const { src, name, alt } = node.attrs
  if (node.type.name === 'image' && isOCRImage(src)) return { src, name: alt }
  if (node.type.name === 'documentFile' && isLocalPdf(src)) return { src, name }
}

export function selectedOcrFiles(items: { node: PMNode }[]) {
  const files = new Map<string, OcrFile>()
  for (const { node } of items) {
    const file = ocrFile(node)
    if (file) files.set(file.src, file)
  }
  return [...files.values()]
}

export function resultOcrFiles(hits: PageSearchHit[]) {
  const files = new Map<string, OcrFile>()
  for (const { imageSrc, pdfSrc, pdfPage } of hits) {
    if (imageSrc && isOCRImage(imageSrc)) files.set(imageSrc, { src: imageSrc })
    if (isLocalPdf(pdfSrc) && pdfPage) {
      const only = files.get(pdfSrc)?.only ?? new Set<number>()
      only.add(pdfPage)
      files.set(pdfSrc, { src: pdfSrc, only })
    }
  }
  return [...files.values()]
}

export function ocrNoteIds(items: TreeItem[], targets: TreeItem[]) {
  return selectionRoots(items, targets.map(target => target.id)).flatMap(item =>
    item.kind === 'page' ? [item.id] : notesInNotebook(items, item.id).map(note => note.id))
}

// Prefer the live document, including changes made since the last autosave.
// Unopened notes use the same Markdown reader as library search.
export async function noteFiles(api: Pick<DesktopAPI, 'noteOcrSources'>, sessions: ReadonlyMap<string, PageSession>, id: string) {
  const editor = sessions.get(id)?.editor
  if (!editor || editor.isDestroyed) return (await api.noteOcrSources(id)).map((src): OcrFile => ({ src }))
  const files = new Map<string, OcrFile>()
  editor.state.doc.descendants(node => {
    const file = ocrFile(node)
    if (file && !files.has(file.src)) files.set(file.src, file)
  })
  return [...files.values()]
}

export interface OcrInspection {
  file: OcrFile
  // A pending image is a single unit. PDF units are physical page numbers.
  pending: number[]
  scanned: number
  failed: number
  pages?: { page: number; hash: string }[]
}

export async function inspectOcrFile(api: DesktopAPI, file: OcrFile, signal: AbortSignal,
  progress: (page: number, total: number) => void, previous?: OcrInspection): Promise<OcrInspection> {
  if (isOCRImage(file.src)) {
    const scanned = await api.inspectImageOcr(file.src)
    return { file, pending: scanned ? [] : [1], scanned: Number(scanned), failed: 0 }
  }
  // A scan changes the cache, not the file. Reuse this dialog's snapshot to
  // avoid rasterizing the whole PDF again after every individual page.
  const { pages, failed } = previous?.pages ? { pages: previous.pages, failed: previous.failed }
    : await inspectPdfOcr(api, file.src, signal, progress)
  signal.throwIfAborted()
  const cached = await api.inspectPdfOcrPages(pages.map(page => page.hash))
  const pending = pages.filter((_, i) => !cached[i]).map(page => page.page)
  return { file, pending, pages, scanned: pages.length - pending.length, failed }
}

export async function clearScopedOcr(api: DesktopAPI, sessions: ReadonlyMap<string, PageSession>,
  scope: Exclude<ClearScope, { kind: 'library' }>, signal: AbortSignal,
  progress: (index: number, total: number) => void, committing: (pdfs: boolean) => void) {
  const sources = new Map<string, OcrFile>()
  if (scope.kind === 'notes') {
    for (const [index, id] of scope.ids.entries()) {
      signal.throwIfAborted()
      progress(index + 1, scope.ids.length)
      for (const file of await noteFiles(api, sessions, id)) sources.set(file.src, file)
    }
  } else for (const file of scope.files) sources.set(file.src, file)

  // Validate the entire scope before removing anything. Never turn a failed
  // read into a library-wide purge. Old PDFs are keyed by their rendered PNG.
  const images: string[] = []
  const hashes = new Set<string>()
  for (const file of sources.values()) {
    signal.throwIfAborted()
    if (isOCRImage(file.src)) images.push(file.src)
    else if (isLocalPdf(file.src)) {
      const result = await inspectPdfOcr(api, file.src, signal, progress, file.only)
      if (result.failed) throw Error('PDF')
      for (const { hash } of result.pages) hashes.add(hash)
    }
  }
  signal.throwIfAborted()
  if (!images.length && !hashes.size) return 0
  committing(hashes.size > 0)
  return api.clearOcrSources(images, [...hashes])
}
