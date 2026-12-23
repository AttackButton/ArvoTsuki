import type { DesktopAPI, Preferences, TreeItem } from '../shared/api'
import type { LibraryOccurrence } from '../shared/link-occurrences'
import type { PdfDestination, PdfFormat } from '../shared/pdf-link'
import type { AttachmentReference, ReadingMark } from '../shared/attachment-state'
import type { Reading } from './attachment-reading'

export interface PdfPosition {
  pageId: string
  at: 'end' | 'start' | 'cursor' | number
  revision?: string
}
export interface PdfSend {
  marks: ReadingMark[]
  targets: PdfPosition[]
  format: PdfFormat
  color: string
  copy: boolean
}
export interface PdfEdit {
  before: ReadingMark[]
  after: ReadingMark[]
  send?: PdfSend
  remove?: LibraryOccurrence[]
  moveTo?: PdfPosition
}
export interface PdfLocation {
  pages: { id: string; property: boolean }[]
  ref: AttachmentReference
  mark: ReadingMark
}
export interface PdfWorkspace {
  api: DesktopAPI
  preferences(): Preferences | null | undefined
  preserveOcrLines?(enabled: boolean): void
  current(): string | undefined
  pages(): TreeItem[]
  create(name: string): Promise<string>
  createFromText?(text: string, page: string): Promise<void>
  links(reading: string): Promise<LibraryOccurrence[]>
  locate(dest: PdfDestination): Promise<PdfLocation>
  positions(pageId: string): Promise<{ revision: string; blocks: { at: number; label: string }[] }>
  edit(reading: Reading, edit: PdfEdit): Promise<void>
  undo(reading: Reading): Promise<void>
  follow(row: LibraryOccurrence, current: LibraryOccurrence[]): void
  show(href: string, pos?: number): void
}

// Readers are imperative node views, also used outside the note editor.
// Resolve their host at action time so a stale tab cannot choose a destination.
let current: PdfWorkspace | undefined
export function pdfWorkspace(): PdfWorkspace | undefined {
  return current
}
export function installPdfWorkspace(workspace: PdfWorkspace) {
  current = workspace
  return () => {
    if (current === workspace) current = undefined
  }
}
