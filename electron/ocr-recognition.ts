import type { Bbox, Line, Page, Word } from 'tesseract.js'
import type { OcrResult, OcrTranscript } from '../src/shared/ocr'
import { joinLines, preserveVerses } from './ocr-lines'
import { readingOrder, type TextBlock } from './ocr-layout'
import { confirmMeasurements } from './ocr-measurements'
import { suspectedNoise } from './ocr-noise'
import { readProse } from './ocr-prose'
import { readRuledPaper } from './ocr-ruled'
import { detectRegions, prepareRegion, uniformBackground, type Checkbox, type Raster, type Region } from './ocr-regions'
import { checkWeakWords, extraReads, reconcileWords, sourceBox, suggestRepeated, type Token } from './ocr-reconcile'

type Crop = ReturnType<typeof prepareRegion>
type Size = Pick<Raster, 'width' | 'height'>
type Read = (image: Uint8Array, mode: '3' | '6' | '7' | '8' | '11' | '13') => Promise<Page>
type Piece = TextBlock & { tokens: Token[]; crop?: Crop; lines?: Line[] }
const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const meaningful = /[\p{L}\p{N}]/u
const maxText = 64 * 1024

function withCheckboxes(lines: Line[], boxes: Checkbox[], crop?: Crop) {
  if (!boxes.length) return lines
  const x = (v: number) => crop ? (v - crop.left) * crop.scaledWidth / crop.width + crop.border : v
  const y = (v: number) => crop ? (v - crop.top) * crop.scaledHeight / crop.height + crop.border : v
  return lines.map(line => {
    const [first, next] = line.words
    if (!first) return line
    for (const box of boxes) {
      const x0 = x(box.left), x1 = x(box.right), y0 = y(box.top), y1 = y(box.bottom)
      const w = x1 - x0, h = y1 - y0
      // Replace a spurious OCR token only if it physically covers the box.
      // Otherwise keep every word, including an initial article "O".
      const covers = Math.abs(first.bbox.x0 - x0) < .2 * w && Math.abs(first.bbox.x1 - x1) < .2 * w
      const body = covers ? next : first
      if (!body || body.bbox.x0 - x1 < .12 * w || body.bbox.x0 - x1 > 1.8 * w ||
          Math.abs(body.bbox.y0 + body.bbox.y1 - y0 - y1) > .75 * h ||
          Math.abs(body.bbox.y1 - body.bbox.y0 - h) > .72 * h) continue
      const text = line.text.trim()
      if (covers && (!text.startsWith(first.text) || first.text.length > 3)) continue
      const content = covers ? text.slice(first.text.length).trimStart() : text
      if (!content.startsWith(body.text)) continue
      // This symbol comes from geometry; never assign Tesseract's confidence
      // for a different character to it.
      const mark: Word = { text: box.checked ? '☑' : '☐', bbox: { x0, x1, y0, y1 },
        symbols: [], choices: [], font_name: '', confidence: 0 }
      return { ...line, text: mark.text + ' ' + content, words: [mark, ...line.words.slice(covers ? 1 : 0)] }
    }
    return line
  })
}

function append(result: OcrTranscript, text: string, words: Token[], size: Size, crop?: Crop) {
  const offset = result.text.length
  result.text += text
  // Rounding the raster width and height can give slightly different scales.
  let cursor = 0
  for (const word of words) {
    const token = word.text.trim()
    if (!token) continue
    const from = text.indexOf(token, cursor)
    if (from < 0) continue
    cursor = from + token.length
    const { x0, y0, x1, y1 } = sourceBox(word.bbox, crop)
    const left = Math.max(0, x0 / size.width), top = Math.max(0, y0 / size.height)
    const right = Math.min(1, x1 / size.width), bottom = Math.min(1, y1 / size.height)
    if (!(right > left && bottom > top) || !Number.isFinite(word.confidence)) continue
    result.words.push({ from: offset + from, to: offset + cursor, x: left, y: top,
      width: right - left, height: bottom - top, confidence: Math.min(1, Math.max(0, word.confidence / 100)),
      ...(word.breakBefore && { breakBefore: word.breakBefore }),
      ...(word.alternative && { alternative: word.alternative }) })
  }
}

const paragraphs = (page: Page) => (page.blocks ?? []).flatMap(b => b.paragraphs)
const tokens = (lines: Line[]) => lines.flatMap(l => l.words)

export function plainPage(page: Page, size: Size): OcrResult | 'too-long' {
  const text = page.text.replace(/\r\n/g, '\n').trim()
  if (Buffer.byteLength(text) > maxText) return 'too-long'
  const result: OcrResult = { text: '', words: [] }
  append(result, text, tokens(paragraphs(page).flatMap(p => p.lines)), size)
  return result
}

function transcript(order: { block: Pick<Piece, 'text' | 'tokens' | 'crop'>; before: string }[], size: Size): OcrTranscript | 'too-long' {
  const result: OcrTranscript = { text: '', words: [] }
  let bytes = 0
  for (const { block, before } of order) {
    bytes += Buffer.byteLength(before) + Buffer.byteLength(block.text)
    if (bytes > maxText) return 'too-long'
    const previous = result.words.at(-1)
    result.text += before
    const start = result.words.length
    append(result, block.text, block.tokens, size, block.crop)
    const first = result.words[start]
    // Also remember joins between separate line crops, excluding adjacent
    // controls on the same baseline.
    if (before === ' ' && previous && first && first.y >= previous.y + previous.height * .75)
      first.breakBefore = '\n'
  }
  suggestRepeated(result)
  return result
}

// A right-aligned column of prices may arrive as one paragraph while the
// labels on its left arrive separately. Keep the original punctuation and
// split only if every amount has a matching row in another column.
function splitAmounts(pieces: Piece[]) {
  return pieces.flatMap(piece => {
    const { lines, crop } = piece
    if (!crop || !lines || lines.length < 2 || lines.length > 200 ||
        !lines.every(l => /^[-+]?\d+[.,] ?\d{2}$/.test(l.text.trim()) && l.words.length)) return [piece]
    const x = (v: number) => crop.left + (v - crop.border) * crop.width / crop.scaledWidth
    const y = (v: number) => crop.top + (v - crop.border) * crop.height / crop.scaledHeight
    const amounts = lines.map(({ bbox, words, confidence, text }) => ({
      left: x(bbox.x0), right: x(bbox.x1), top: y(bbox.y0), bottom: y(bbox.y1),
      text: text.trim().replace(' ', ''), lineCount: 1, tokens: words, confidence, crop,
    }))
    const aligned = amounts.every((a, i) => {
      const h = a.bottom - a.top
      if (Math.abs(a.right - amounts[0].right) > h || (i && amounts[i - 1].bottom > a.top)) return false
      return pieces.some(p => p.lineCount === 1 && (p.right < a.left - h || p.left > a.right + h) &&
        Math.min(p.bottom, a.bottom) - Math.max(p.top, a.top) >= h / 2)
    })
    return aligned ? amounts : [piece]
  })
}

function assemble(pieces: Piece[], size: Size, columns = readingOrder(pieces)): OcrResult | 'too-long' {
  const result = transcript(columns, size)
  if (result === 'too-long' || pieces.length < 2) return result
  // Both orders reuse the same OCR boxes. Recompute UTF-16 offsets only
  // when the sequence of blocks or its separators change.
  const rows = readingOrder(pieces, 'rows')
  if (rows.every(({ block, before }, i) => block === columns[i].block && before === columns[i].before)) return result
  const byRow = transcript(rows, size)
  if (byRow === 'too-long' || byRow.text === result.text) return result
  return { ...result, byRow }
}

async function filtered(pieces: Piece[], src: Raster, check: () => Promise<Page>): Promise<OcrResult | 'too-long'> {
  const order = readingOrder(pieces)
  const unfiltered = assemble(pieces, src, order)
  if (unfiltered === 'too-long') return unfiltered
  const suspects = await suspectedNoise(unfiltered, src, check)
  if (!suspects.length) return unfiltered

  // Remove complete pieces only. Reassemble both orders so code-unit offsets,
  // column boundaries and paragraph separators remain consistent.
  const removed = new Set<Piece>()
  let offset = 0
  for (const { before, block } of order) {
    offset += before.length
    const end = offset + block.text.length
    if (suspects.some(w => w.from === offset && w.to === end)) removed.add(block)
    offset = end
  }
  if (removed.size !== suspects.length) return unfiltered
  const clean = assemble(pieces.filter(block => !removed.has(block)), src)
  if (clean === 'too-long' || !clean.text) return unfiltered
  const noise = suspects.map(({ from, to, ...box }) => ({ ...box, text: unfiltered.text.slice(from, to) }))
  return { ...clean, noise, unfiltered }
}

function fullImagePieces(page: Page, boxes: Checkbox[]): Piece[] {
  return paragraphs(page).map(p => {
    const lines = withCheckboxes(p.lines, boxes)
    return {
      left: p.bbox.x0, top: p.bbox.y0, right: p.bbox.x1, bottom: p.bbox.y1,
      confidence: p.confidence, lineCount: lines.length, ...joinLines(lines), lines,
    }
  }).filter(p => p.text)
}

async function readRegion(src: Raster, region: Region, read: Read, boxes: Checkbox[], alternate = false): Promise<Piece> {
  const { left, top, right, bottom, length, height } = region
  const scale = alternate ? height < 9 ? 3 : height < 15 ? 2.5 : 1.5 : undefined
  const crop = prepareRegion(src, region, scale, alternate)
  const page = await read(crop.image, length === 1 ? '7' : '6')
  const lines = withCheckboxes(paragraphs(page).flatMap(p => p.lines), boxes, crop)
  const joined = joinLines(lines)
  const text = joined.text || page.text.trim()
  return { left, top, right, bottom, text, confidence: page.confidence, lineCount: length, tokens: joined.tokens, crop, lines }
}

// A single poor word shouldn't discard a line. Use the expected line count
// and scan area too, especially for light controls on dark backgrounds.
function weak(piece: Piece, region: Region) {
  return !meaningful.test(piece.text) || piece.confidence < (region.light ? 70 : 50) ||
    (region.length > 1 && piece.text.length < region.n / 2)
}

function better(first: Piece, second: Piece) {
  if (!meaningful.test(second.text)) return first
  if (!meaningful.test(first.text)) return second
  if (first.tokens.length === second.tokens.length && reconcileWords(first, second)) {
    // Keep a successful word repair even if the original block as a whole
    // was below the normal acceptance threshold.
    const confidence = first.tokens.reduce((total, w) => total + w.confidence, 0) / first.tokens.length
    return { ...first, confidence: Math.max(first.confidence, confidence) }
  }
  if (first.confidence >= 35 && /\d/.test(first.text) &&
      first.text.replace(/\D/g, '') !== second.text.replace(/\D/g, '')) return first
  if (second.text.length < first.text.length * .6) return first
  return second.confidence > first.confidence + 4 ||
    (second.text.length > first.text.length * 1.5 && second.confidence >= first.confidence - 5) ? second : first
}

function overlaps(a: TextBlock, b: TextBlock) {
  const area = (p: TextBlock) => (p.right - p.left) * (p.bottom - p.top)
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return width > 0 && height > 0 && width * height > .45 * Math.min(area(a), area(b))
}

// Compare the physical baselines with actual word boxes. A single large
// paragraph box can hide a line that Tesseract skipped entirely.
async function recoverRows(pieces: Piece[], rows: Region[], raster: Raster, check: ReturnType<typeof extraReads>) {
  if (!pieces.length || pieces.length > 64 || rows.length > 96 ||
      pieces.reduce((n, p) => n + p.tokens.length, 0) > 2048) return
  const words = pieces.flatMap(p => p.tokens.map(w => sourceBox(w.bbox, p.crop)))
  // Spend the limited retries on the largest omissions first.
  for (const row of [...rows].sort((a, b) => b.n - a.n)) {
    const { left, top, right, bottom, n, height } = row
    const width = right - left
    if (n < 7 || height < 5 || height > 48 || width < height * 4 || width > 1100 ||
        bottom - top > height * 1.8 ||
        words.some(b => b.x0 < right && b.x1 > left && b.y0 < bottom && b.y1 > top) ||
        !uniformBackground(raster, row)) continue
    const owners = pieces.filter(p => left < p.right && right > p.left && top < p.bottom && bottom > p.top)
    const owner = owners[0]
    // Only splice into a single column with known line breaks. A label
    // beside existing text should not be mistaken for a missing line.
    if (owners.length > 1 || (owner && (!owner.lines?.length || owner.tokens.some(w => w.alternative) ||
        Math.abs(owner.left - left) > 1.9 * height ||
        owner.lines.some(l => {
          const box = sourceBox(l.bbox, owner.crop)
          return box.y0 < bottom && box.y1 > top
        })))) continue
    const crop = prepareRegion(raster, row, Math.min(4, Math.max(1, 24 / height)), true)
    const page = await check(crop)
    if (!page) return
    const lines = paragraphs(page).flatMap(p => p.lines)
    if (lines.length !== 1 || page.confidence < 85) continue
    const line = lines[0], text = line.text.trim()
    const box = sourceBox(line.bbox, crop)
    if (!line.words.length || line.words.some(w => w.confidence < 65) ||
        !/\p{L}{2}/u.test(text) || text.length < n * .55 ||
        Math.abs(box.x0 - left) > height || Math.abs(box.x1 - right) > height ||
        Math.abs(box.y0 + box.y1 - top - bottom) > height ||
        words.some(b => b.x0 < box.x1 && b.x1 > box.x0 && b.y0 < box.y1 && b.y1 > box.y0)) continue
    if (!owner) {
      pieces.push({ left, top, right, bottom, lineCount: 1, text, crop, lines, tokens: [...line.words], confidence: page.confidence })
    } else {
      const target = owner.crop
      const translate = (bbox: Bbox) => {
        const b = sourceBox(bbox, crop)
        if (!target) return b
        const x = (v: number) => (v - target.left) * target.scaledWidth / target.width + target.border
        const y = (v: number) => (v - target.top) * target.scaledHeight / target.height + target.border
        return { x0: x(b.x0), x1: x(b.x1), y0: y(b.y0), y1: y(b.y1) }
      }
      const recovered = { ...line, bbox: translate(line.bbox), words: line.words.map(w => ({ ...w, bbox: translate(w.bbox) })) }
      owner.lines = [...owner.lines!, recovered].sort((a, b) => a.bbox.y0 - b.bbox.y0)
      Object.assign(owner, joinLines(owner.lines))
      owner.lineCount = owner.lines.length
    }
    words.push(box)
  }
}

async function recognizeImage(image: Uint8Array, size: Size, raster: Raster | undefined, read: Read): Promise<OcrResult | 'too-long'> {
  const started = performance.now()
  const boxes: Checkbox[] = []
  const rows: Region[] = []
  const groups = raster ? detectRegions(raster, boxes, rows) : []
  const check = extraReads(started, read)
  if (raster && !boxes.length) {
    const ruled = await readRuledPaper(raster, read)
    if (ruled) return transcript(ruled, size)
    const prose = await readProse(raster, groups, read)
    if (prose) {
      await checkWeakWords(prose, rows, raster, check)
      return assemble(prose, size)
    }
  }
  const pieces: Piece[] = []
  let retries = 0, scanned = 0
  // Bound work for noisy photographs and dense documents. Always keep time
  // for a whole-page fallback before the external 30s worker deadline.
  const area = groups.reduce((sum, g) => sum + (g.right - g.left) * (g.bottom - g.top), 0)
  const useCrops = raster && groups.length > 0 && groups.length <= 40 && area <= 3_000_000
  const dense = !raster || groups.length > 40
  const finish = async (blocks: Piece[]): Promise<OcrResult | 'too-long'> => {
    if (raster && !boxes.length && performance.now() - started < 5000) {
      await recoverRows(blocks, rows, raster, check)
      await checkWeakWords(blocks, rows, raster, check)
    }
    const split = splitAmounts(blocks)
    const result = dense || performance.now() - started >= 15_000
      ? assemble(split, size) : await filtered(split, raster, () => read(image, '3'))
    if (raster && result !== 'too-long') {
      await confirmMeasurements(result, raster, groups, crop => read(crop, '13'), started)
      if (Buffer.byteLength(result.text) > maxText || (result.byRow && Buffer.byteLength(result.byRow.text) > maxText))
        return 'too-long'
    }
    return result
  }
  if (useCrops) {
    for (const region of groups) {
      if (performance.now() - started > 15_000) break
      let piece = await readRegion(raster, region, read, boxes)
      scanned++
      if (retries < 6 && weak(piece, region)) {
        retries++
        piece = better(piece, await readRegion(raster, region, read, boxes, true))
      }
      if (!meaningful.test(piece.text) || piece.confidence < 35) continue
      // A few marks on a photograph can resemble an isolated letter.
      if (piece.confidence < 60 && piece.text.replace(/[^\p{L}\p{N}]/gu, '').length === 1 &&
          !cjk.test(piece.text) && piece.tokens.length > 1) continue
      const duplicate = pieces.findIndex(other => overlaps(other, piece))
      if (duplicate < 0) pieces.push(piece)
      else pieces[duplicate] = better(pieces[duplicate], piece)
    }
  }
  if (scanned === groups.length && pieces.length >= 2 && pieces.length >= groups.length * .7)
    return finish(pieces)

  // Preserve sparse labels (including very short words) in the fallback.
  // For dense images let Tesseract first separate columns and paragraphs.
  let page = await read(image, dense ? '3' : '11')
  if (dense && !page.text.trim() && performance.now() - started < 15_000) page = await read(image, '11')
  const whole = fullImagePieces(page, boxes)
  if (whole.length > 512 || (!pieces.length && !whole.length)) return plainPage(page, size)
  if (!pieces.length) return finish(whole)
  for (const piece of whole) {
    const covered = pieces.findIndex(other => overlaps(other, piece))
    if (covered < 0) {
      if (piece.confidence >= 55 && meaningful.test(piece.text)) pieces.push(piece)
    } else if (pieces[covered].crop && pieces[covered].text.split('\n').length === 1 &&
        piece.text.length >= pieces[covered].text.length * .8) {
      pieces[covered] = better(pieces[covered], piece)
    }
  }
  return finish(pieces)
}

export async function readImageLayout(image: Uint8Array, size: Size, raster: Raster | undefined, read: Read) {
  const result = await recognizeImage(image, size, raster, read)
  if (result === 'too-long') return result
  for (const source of [result, result.byRow, result.unfiltered, result.unfiltered?.byRow]) {
    if (!source) continue
    preserveVerses(source, size)
    if (Buffer.byteLength(source.text) > maxText) return 'too-long'
  }
  return result
}
