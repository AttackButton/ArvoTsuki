import type { Page } from 'tesseract.js'
import type { OcrResult, OcrWord } from '../src/shared/ocr'
import type { Raster } from './ocr-regions'

// A tiny label with a plain margin is quite common on buttons and forms.
// Only consider fragments whose immediate surroundings look like artwork.
function texturedMargin({ width, height, data }: Raster, word: OcrWord) {
  const x0 = Math.round(word.x * width), x1 = Math.round((word.x + word.width) * width)
  const y0 = Math.round(word.y * height), y1 = Math.round((word.y + word.height) * height)
  const pad = Math.ceil((y1 - y0) / 2)
  const histogram = new Uint32Array(17)
  let pixels = 0
  for (let y = Math.max(0, y0 - pad); y < Math.min(height, y1 + pad); y++) {
    for (let x = Math.max(0, x0 - pad); x < Math.min(width, x1 + pad); x++) {
      if (x >= x0 && x < x1 && y >= y0 && y < y1) continue
      histogram[data[y * width + x] >> 4]++
      pixels++
    }
  }
  if (pixels < 32) return false
  for (let i = 0; i < 16; i++) {
    if (histogram[i] + histogram[i + 1] >= .8 * pixels) return false
  }
  return true
}

const normalize = (s: string) => s.trim().replace(/\s+/gu, ' ').toLowerCase()
const standalone = (text: string, w: OcrWord) =>
  (!w.from || text.slice(w.from - 2, w.from) === '\n\n') &&
  (w.to === text.length || text.slice(w.to, w.to + 2) === '\n\n')

// Treat the automatic page read as corroboration, never as a replacement
// for the separate high-resolution crops. It often misses real small print.
export async function suspectedNoise({ text, words, byRow }: OcrResult, raster: Raster, check: () => Promise<Page>) {
  const blocks = text.split('\n\n').map(normalize)
  const anchors = blocks.filter(s => s.length >= 8)
  if (anchors.length < 2) return []
  const candidates: OcrWord[] = []
  for (const w of words) {
    if (w.confidence >= .75 || w.to - w.from > 3 || !standalone(text, w)) continue
    // Preserve numbers, list markers, checkboxes and non-Latin scripts.
    const label = text.slice(w.from, w.to)
    if (!/^\p{Script=Latin}+[.)]?$/u.test(label) || /^\p{L}[.)]$/u.test(label)) continue
    if (words.some(other => other !== w && other.y < w.y + w.height && other.y + other.height > w.y)) continue
    // The preview can restore a single fragment in either reading order.
    // Never remove a block if the alternative order joins other text to it.
    if (byRow && !byRow.words.some(o => o.x === w.x && o.y === w.y &&
      standalone(byRow.text, o) && byRow.text.slice(o.from, o.to) === label)) continue
    if (texturedMargin(raster, w)) candidates.push(w)
    if (candidates.length > 64) return []
  }
  if (!candidates.length) return []
  const automatic = await check().catch(() => undefined)
  if (!automatic?.text.trim() || automatic.confidence < 70) return []
  const page = ' ' + normalize(automatic.text) + ' '
  const confirmed = anchors.filter(s => page.includes(' ' + s + ' '))
  const length = (lines: string[]) => lines.reduce((sum, line) => sum + line.length, 0)
  if (new Set(confirmed).size < 2 || length(confirmed) < .7 * length(blocks)) return []
  // A second reading may spell a genuine label differently (O vs. 0).
  // If it still places text at this point, leave the original intact.
  const lines = (automatic.blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines))
  return candidates.filter(w => {
    if (page.includes(' ' + normalize(text.slice(w.from, w.to)) + ' ')) return false
    const x = (w.x + w.width / 2) * raster.width, y = (w.y + w.height / 2) * raster.height
    return !lines.some(({ bbox }) => x >= bbox.x0 && x <= bbox.x1 && y >= bbox.y0 && y <= bbox.y1)
  })
}
