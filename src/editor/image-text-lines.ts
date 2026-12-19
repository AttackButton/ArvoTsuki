import { BULLET_STYLES } from '../shared/list-format'
import { OCR_HIGHLIGHTS } from '../shared/highlights'
import { ocrListMarker, type OcrListMarker } from '../shared/ocr-list'

const glyphs = new Set<string>(Object.values(BULLET_STYLES))

// Keep indices and offsets in the editable transcript, including the original
// blank lines. The user's spacing choice must not move titles or the caret.
export function imageTextLines(text: string, column?: number) {
  let block = 0, previousEmpty = false, offset = 0
  return text.split(/\r\n?|\n/).map((line, index) => {
    if (line.trim() && previousEmpty) block++
    previousEmpty = !line.trim()
    const start = offset
    offset += line.length + 1
    return { line, index, start, color: OCR_HIGHLIGHTS[(column ?? block) % OCR_HIGHLIGHTS.length] }
  })
}

export interface ImageSpacing {
  blankLine?: boolean
  paragraphStarts?: ReadonlySet<number>
  column?: number
}

type ReviewLine = ReturnType<typeof imageTextLines>[number] & {
  gapAfter: boolean
  bullet: boolean
  marker?: OcrListMarker
}

// The preview, clipboard and native blocks share the same paragraph boundaries.
// A compact column can start a new paragraph after a single line break. Keep
// explicit breaks at either edge and soft breaks within a paragraph intact.
export function imageReviewLines(text: string, { blankLine = true, paragraphStarts, column }: ImageSpacing = {}) {
  const lines = imageTextLines(text, column)
  const last = lines.findLastIndex(({ line }) => !!line.trim())
  const result: ReviewLine[] = []
  let previous: ReviewLine | undefined
  for (const source of lines) {
    const { index, line } = source
    const value = line.trimStart()
    if (!value && previous && index < last) continue
    const paragraph = !!value && (!previous || index > previous.index + 1 || !!paragraphStarts?.has(index))
    if (paragraph && previous) previous.gapAfter = blankLine
    const marker = ocrListMarker(line)
    const bullet = paragraph && !marker && !(glyphs.has(value[0]) && /^.\s/u.test(value))
    const entry = { ...source, marker, bullet, gapAfter: false }
    result.push(entry)
    if (value) previous = entry
  }
  return result
}
