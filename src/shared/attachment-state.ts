// The document is independent of the binary file and of its presentation in a note.
export interface AttachmentReference {
  src: string
  name: string
  documentId?: string | null
}

export type HighlightBox = [number, number, number, number]
export interface ReadingMark {
  id: string
  page: number
  label: string
  comment?: string
  kind?: 'highlight' | 'bookmark' | 'comment' | 'crop' | 'quote'
  color?: string
  point?: [number, number]
  more?: { page: number; boxes: HighlightBox[] }[]
  // Normalized rectangles in display order. An empty list is a page bookmark.
  boxes: HighlightBox[]
}

export interface AttachmentState {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  sourceId: string | null
  sourceName?: string
  related?: { id: string; name: string }[]
  suggestedName: string
  position: number
  marks: ReadingMark[]
  confirmDelete?: boolean
}

export type AttachmentAction =
  | { type: 'editMarks'; before: ReadingMark[]; after: ReadingMark[] }
  | { type: 'confirmDelete'; value: boolean | null }
  | { type: 'copy'; name: string; clean: boolean }
  | { type: 'position'; position: number }
  | { type: 'mark'; page: number; label: string; boxes: HighlightBox[] }
  | { type: 'removeMark'; id: string; expectedComment: string }
  | { type: 'comment'; id: string; comment: string; expectedComment: string }
