export type OcrTableHighlight = 'cell' | 'text' | 'both'
export type OcrListMode = 'literal' | 'native' | 'remove'
export type OcrBounds = { x: number; y: number; width: number; height: number }
export type OcrNoise = OcrBounds & { text: string; confidence: number }
// 'formula' is a transient single-crop request. Saved regions contain only
// a preserved image or the TeX explicitly approved for that particular image.
export type OcrRegion = OcrBounds & { kind: 'include' | 'exclude' | 'preserve' | 'formula'; tex?: string }

export const maxOcrRegions = 16
export function validOcrRegions(regions: unknown, scope: 'request' | 'review' | 'template' = 'request'): regions is OcrRegion[] {
  return Array.isArray(regions) && regions.length <= maxOcrRegions && Array.from(regions).every(r =>
    r && (r.kind === 'include' || r.kind === 'exclude' || r.kind === 'preserve' ||
      (scope === 'request' && regions.length === 1 && r.kind === 'formula')) &&
    (r.tex === undefined || (scope !== 'template' && r.kind === 'preserve' &&
      typeof r.tex === 'string' && r.tex.trim() && r.tex.length <= 2048 && !r.tex.includes('\0'))) &&
    [r.x, r.y, r.width, r.height].every(Number.isFinite) &&
    r.x >= 0 && r.y >= 0 && r.width > 0 && r.height > 0 &&
    r.x + r.width <= 1 && r.y + r.height <= 1)
}

export interface OcrReviewPreferences {
  ocrReadingOrder: 'columns' | 'rows' | 'table'
  ocrCompactTable: boolean
  ocrBulletPerParagraph: boolean
  ocrBlankLine: boolean
  ocrPreserveLines: boolean
  ocrListMode: OcrListMode
  highlightOcrTitles: boolean
  highlightOcrParagraphs: boolean
  ocrTableHighlight: OcrTableHighlight
}

/** UTF-16 offsets into the returned text. Box coordinates and confidence are in [0, 1]. */
export interface OcrWord {
  /** Physical separator before this word, when reflow joined adjacent lines. */
  breakBefore?: '\n' | '-\n' | '\u00ad\n'
  /** Different reading of this word or its repeated context. Requires review. */
  alternative?: { text: string; confidence: number }
  from: number
  to: number
  x: number
  y: number
  width: number
  height: number
  confidence: number
}

export interface OcrTranscript {
  text: string
  words: OcrWord[]
}

export interface OcrResult extends OcrTranscript {
  /** Present only for a cache hit. Never saved with the recognition data. */
  cached?: boolean
  /** Images default to columns. Only include the row order when its text differs. */
  byRow?: OcrTranscript
  noise?: OcrNoise[]
  unfiltered?: OcrTranscript & { byRow?: OcrTranscript }
}
