import type { Page } from 'tesseract.js'
import type { OcrResult, OcrTranscript, OcrWord } from '../src/shared/ocr'
import { prepareRegion, type Raster, type Region } from './ocr-regions'

// Keep the original boxes. The raw-line recognizer sometimes overlaps a
// unit with the preceding number, even when the text itself is correct.
function replaceWord(result: OcrTranscript, word: OcrWord, text: string) {
  const shift = text.length - (word.to - word.from)
  result.text = result.text.slice(0, word.from) + text + result.text.slice(word.to)
  for (const next of result.words) if (next.from >= word.to) {
    next.from += shift
    next.to += shift
  }
  word.to += shift
}

// A tiny comma in a measurement can disappear even at high confidence.
// Require the exact same digits and unit, plus the same visible separator
// at two scales. Never infer a decimal place from the value or the unit.
export async function confirmMeasurements(result: OcrResult, raster: Raster, groups: Region[],
  rawLine: (image: Uint8Array) => Promise<Page>, started: number) {
  if (result.noise || !groups.length) return
  let remaining = 6
  for (const [i, word] of result.words.entries()) {
    const token = result.text.slice(word.from, word.to)
    if (!/^\d{3,6}[a-zA-Z%]{0,3}$/.test(token)) continue
    const next = result.words[i + 1]
    const separate = /^\d+$/.test(token)
    if (separate && (!next || result.text.slice(word.to, next.from) !== ' ')) continue
    const last = separate ? next : word
    const value = result.text.slice(word.from, last.to)
    if (!/^\d{3,6} ?[a-zA-Z%]{1,3}$/.test(value)) continue
    const left = word.x * raster.width, right = (last.x + last.width) * raster.width
    const top = word.y * raster.height, height = word.height * raster.height
    const group = groups.find(g => g.length === 1 && g.height <= 14 &&
      Math.abs(g.left - left) < 0.5 * g.height && Math.abs(g.right - right) < 0.5 * g.height &&
      Math.abs(g.top - top) < 0.5 * g.height && height > g.height * 1.15)
    if (!group) continue
    if (!remaining || performance.now() - started > 15_000) return
    remaining--
    const check = async (scale: number) => {
      const page = await rawLine(prepareRegion(raster, group, scale).image).catch(() => undefined)
      if (page && page.confidence >= 85) return page.text.trim()
    }
    const candidate = await check(3)
    if (!candidate || !/^\d+[.,]\d+ ?[a-zA-Z%]{1,3}$/.test(candidate) ||
        candidate.replace(/[., ]/g, '') !== value.replace(' ', '') || await check(4) !== candidate) continue
    const updated = separate ? candidate.replace(/[a-zA-Z%]+$/, '').trimEnd() : candidate
    const other = result.byRow
    const twin = other?.words.find(w => w.x === word.x && w.y === word.y && other.text.slice(w.from, w.to) === token)
    if (other && !twin) continue
    replaceWord(result, word, updated)
    if (other && twin) replaceWord(other, twin, updated)
  }
}
