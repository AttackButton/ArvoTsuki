import type { OcrTranscript } from '../shared/ocr'
import { ocrListMarker } from '../shared/ocr-list'

export type ImageTextLevel = 1 | 2
export type ImageTextTitle = { line: number; text: string; level: ImageTextLevel }

function median(numbers: number[]) {
  return numbers.sort((a, b) => a - b)[Math.floor(numbers.length / 2)]
}

// Compare the typical word height within each block to the surrounding
// body. A title can wrap across several visual rows. Buttons and isolated
// captions need a following, aligned text block to qualify as headings.
export function imageTextTitles({ text, words }: OcrTranscript): ImageTextTitle[] {
  if (!words.length) return []
  const lines = text.split('\n')
  let index = 0, offset = 0
  const blocks = []
  for (const [line, value] of lines.entries()) {
    const end = offset + value.length
    const heights = []
    let left = 1
    while (index < words.length && words[index].from < end) {
      const word = words[index++]
      if (word.from < offset || word.height <= 0) continue
      heights.push(word.height)
      left = Math.min(left, word.x)
    }
    if (heights.length) blocks.push({ line, text: value, height: median(heights), left, count: heights.length })
    offset = end + 1
  }
  if (blocks.length < 2) return []
  const titles: ImageTextTitle[] = []
  for (let i = 0; i < blocks.length - 1; i++) {
    const b = blocks[i]
    if (b.text.length > 160 || b.count > 24 || b.text.length < 2 || ocrListMarker(b.text)) continue
    const following = blocks.slice(i + 1, i + 4)
      .filter(p => Math.abs(p.left - b.left) <= 2 * b.height && (p.count >= 3 || p.text.length >= 10))
    if (!following.length) continue
    const body = Math.min(...following.map(p => p.height))
    if (b.height / body < 1.35) continue
    titles.push({ line: b.line, text: b.text, level: b.height / body >= 1.75 ? 1 : 2 })
  }
  return titles
}

// Map only matching lines after edits. Never apply an old title's style to
// unrelated replacement text or interpret anything typed as HTML/Markdown.
export function titleLevels(titles: ImageTextTitle[], text: string) {
  const levels = new Map<number, ImageTextLevel>()
  const lines = text.split('\n')
  const positions = new Map<string, number>()
  lines.forEach((line, i) => positions.set(line, positions.has(line) ? -1 : i))
  for (const title of titles) {
    const i = lines[title.line] === title.text ? title.line : positions.get(title.text)
    if (i !== undefined && i >= 0) levels.set(i, title.level)
  }
  return levels
}
