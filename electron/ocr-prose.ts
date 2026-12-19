import type { Page, Word } from 'tesseract.js'
import { joinLines } from './ocr-lines'
import { listEntry, type TextBlock } from './ocr-layout'
import { prepareRegion, type Raster, type Region } from './ocr-regions'

type Read = (image: Uint8Array, mode: '3' | '6' | '7' | '11') => Promise<Page>
type Paragraph = TextBlock & { tokens: Word[]; crop: ReturnType<typeof prepareRegion> }

// A narrow gutter inside one line can split a paragraph into unrelated
// regions. Accept only a single aligned column of small, tightly packed type.
function proseBands({ width, height }: Raster, groups: Region[]) {
  if (!groups.length || groups.length > 24) return
  const bands: Region[] = []
  for (const region of groups) {
    if (region.light !== groups[0].light || region.height > 13) return
    const last = bands.at(-1)
    if (!last || region.top > last.bottom + last.height * 1.5) {
      bands.push({ ...region })
    } else {
      // Keep two genuine columns out of the single-block recognizer.
      const gutter = Math.max(region.left - last.right, last.left - region.right)
      if (region.top < last.bottom && (gutter > 2 * last.height || (region.length > 1 && last.length > 1))) return
      if (region.top >= last.bottom) last.length += region.length
      else last.length = Math.max(last.length, region.length)
      last.n += region.n
      last.left = Math.min(last.left, region.left)
      last.right = Math.max(last.right, region.right)
      last.bottom = Math.max(last.bottom, region.bottom)
    }
  }
  if (bands.length > 12 || bands.some(b => b.left > width * .22 || b.right - b.left < width * .6 ||
    b.n < b.length * 14 || Math.abs(b.left - bands[0].left) > b.height * 2)) return
  const lines = bands.reduce((sum, b) => sum + b.length, 0)
  const covered = bands.reduce((sum, b) => sum + b.bottom - b.top, 0)
  if (lines >= 5 && (bands.length === 1 || covered >= height * .45)) return bands
}

// Lightly tinted paper often contains compression artifacts or watermarks.
// Move the dominant paper tone toward white without binarizing fine accents.
function paperTone(raster: Raster, light: boolean) {
  const histogram = new Uint32Array(256)
  for (const byte of raster.data) histogram[light ? 255 - byte : byte]++
  let count = 0
  for (let i = 0; i < 256; i++) {
    count += histogram[i]
    if (count * 2 >= raster.data.length) return Math.max(170, i)
  }
  return 255
}

export async function readProse(raster: Raster, groups: Region[], read: Read): Promise<Paragraph[] | undefined> {
  const bands = proseBands(raster, groups)
  if (!bands) return
  const white = paperTone(raster, bands[0].light)
  const pieces: Paragraph[] = []
  const started = performance.now()
  for (const band of bands) {
    if (performance.now() - started > 10_000) return
    const scale = band.height < 6 ? 3 : band.height < 9 ? 2.25 : 1.75
    const crop = prepareRegion(raster, { ...band, left: 0, right: raster.width }, scale, true)
    if (white < 255) {
      const pixels = (crop.scaledWidth + 2 * crop.border) * (crop.scaledHeight + 2 * crop.border)
      const gray = crop.image.subarray(-pixels)
      for (let i = 0; i < gray.length; i++) gray[i] = Math.min(255, Math.round(gray[i] * 255 / white))
    }
    const page = await read(crop.image, '6')
    const lines = (page.blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines)).filter(l => l.text.trim())
    if (page.confidence < 70 || lines.length < band.length || lines.length > 256 ||
        lines.some(l => listEntry(l.text.trim()) || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(l.text))) return
    pieces.push({ ...band, crop, confidence: page.confidence, lineCount: lines.length, ...joinLines(lines, true) })
  }
  return pieces
}
