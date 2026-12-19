import type { OcrRegion, OcrResult } from './ocr'

// Save only on an explicit user action. A snapshot retains the source so a
// changed language pack or an expired cache cannot move corrected cells.
export interface OcrRevision {
  source: OcrResult
  regions: OcrRegion[]
  restored: number[]
  preserveLines?: boolean
  columns?: string
  rows?: string
  cells?: { row: number; index: number; text: string; keepBlank?: boolean }[]
}

export interface OcrReviewState {
  hash: string
  versions: { id: number; at: number }[]
  current?: OcrRevision
  corrections: { from: string; to: string }[]
  templates: { name: string; regions: OcrRegion[] }[]
}

export type ReviewCommand =
  | { type: 'save'; revision: OcrRevision }
  | { type: 'open' | 'delete'; id: number }
  | { type: 'correction'; from: string; to: string | null }
  | { type: 'template'; name: string; regions: OcrRegion[] | null }

export type OcrReviewAction = { hash: string } & ReviewCommand
