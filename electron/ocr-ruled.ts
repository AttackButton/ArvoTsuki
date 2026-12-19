import type { Page } from 'tesseract.js'
import { wrappedHyphen } from './ocr-lines'
import { sourceBox, type Token } from './ocr-reconcile'
import { listEntry } from './ocr-layout'
import { prepareRegion, type Raster } from './ocr-regions'

type Band = { top: number; bottom: number }
type Read = (image: Uint8Array, mode: '7' | '8') => Promise<Page>
type Strip = { text: string; tokens: Token[]; crop: ReturnType<typeof prepareRegion>; confidence: number }

// The rulings are long, thin and regularly spaced. Require a bright page
// between them. An occasional dark descender may cross a ruling.
function rulings({ width, height, data }: Raster) {
  if (width < 120 || height < 60) return
  const rules: Band[] = []
  let white = 0
  for (let y = 0; y < height; y++) {
    let tinted = 0, dark = 0
    for (let x = y * width; x < (y + 1) * width; x++) {
      if (data[x] < 244) tinted++
      if (data[x] < 135) dark++
    }
    if (tinted < width * .25) white++
    if (tinted <= width * .82 || dark > width * .1) continue
    const last = rules.at(-1)
    if (last?.bottom === y) last.bottom++
    else rules.push({ top: y, bottom: y + 1 })
  }
  if (white < height * .25 || rules.length < 4 || rules.length > 100) return
  const gaps = rules.slice(1).map((r, i) => r.top - rules[i].top).sort((a, b) => a - b)
  const pitch = gaps[gaps.length >> 1]
  if (pitch < 12 || pitch > 140 || rules.some(r => r.bottom - r.top > .18 * pitch) ||
      gaps.some(g => Math.abs(pitch - g) > .2 * pitch)) return
  return { rules, pitch }
}

function strips({ width, height, data: source }: Raster, rules: Band[], pitch: number) {
  const data = source.slice()
  // A continuous stroke in the middle of the page is more likely a table
  // divider. Only suppress narrow vertical margins at the edge of the paper.
  let margins = 0
  for (let x = 0; x < width; x++) {
    let ink = 0
    for (let pos = x; pos < data.length; pos += width) if (data[pos] < 220) ink++
    if (ink <= height * .78) continue
    margins++
    if ((x > width * .16 && x < width * .84) || margins > width * .04) return
    for (let pos = x; pos < data.length; pos += width) data[pos] = 255
  }
  // Normalize the background of the ruled rows instead of erasing them.
  // This preserves strokes in letters such as g, p and j.
  for (const rule of rules) for (let y = rule.top; y < rule.bottom; y++) {
    const row = data.subarray(y * width, (y + 1) * width)
    const paper = row.slice().sort()[Math.floor(width * .88)]
    for (let x = 0; x < width; x++) row[x] = Math.min(255, Math.round(row[x] * 255 / paper))
  }

  const lines: Band[] = []
  const occupied: number[] = []
  for (let y = 0; y < height; y++) {
    let ink = 0
    for (let pos = y * width; pos < (y + 1) * width; pos++) if (data[pos] < 135) ink++
    if (ink > Math.max(2, width * .006)) occupied.push(y)
    if (ink <= width * .033) continue
    const last = lines.at(-1)
    if (last && y - last.bottom <= pitch * .1) last.bottom = y
    else lines.push({ top: y, bottom: y })
  }
  if (lines.length < 3 || lines.length > 40) return
  // Don't silently drop a short label or a separate drawing between lines.
  if (occupied.some(y => !lines.some(l => y >= l.top - pitch * .3 && y <= l.bottom + pitch * .45))) return
  // Only read across the whole strip for a single aligned column. Keep
  // short final lines, but reject wide internal gaps or a second baseline.
  let wide = 0, start = -1
  for (const [i, line] of lines.entries()) {
    if (line.bottom - line.top > pitch * .8 || (i && line.top - lines[i - 1].top < pitch * .7)) return
    let left = -1, right = -1
    for (let x = 0; x < width; x++) {
      for (let y = line.top; y <= line.bottom; y++) if (data[y * width + x] < 135) {
        if (left < 0) left = x
        else if (x - right > pitch) return
        right = x
        break
      }
    }
    if (!i) start = left
    if (left > width * .25 || Math.abs(left - start) > pitch * 1.5) return
    // A page can have a generous right margin. Require enough consecutive
    // writing relative to the ruling pitch as well as the page width.
    if (right - left >= Math.min(width * .5, Math.max(width * .35, pitch * 8))) wide++
  }
  if (wide < lines.length / 2) return
  return { data, lines }
}

function stronger(first: Strip, retry: Strip) {
  return retry.confidence >= first.confidence && retry.tokens.length === first.tokens.length &&
    first.tokens.every((word, i) => {
      const next = retry.tokens[i]
      return word.text === next.text || (word.confidence < 50 && next.confidence >= word.confidence + 10 &&
        /^\p{L}+$/u.test(word.text) && /^\p{L}+$/u.test(next.text))
    })
}

// A single accented letter can be as short as the same unaccented letter
// elsewhere on the line. Require both an empty space above it and a second
// recognition of the isolated glyph before accepting the plain spelling.
async function checkAccent(block: Strip, raster: Raster, read: Read) {
  const { tokens, crop } = block
  const i = tokens.findIndex(w => /^[a-z][\u0300-\u0303\u0308]$/u.test(w.text.normalize('NFD')))
  if (i < 0) return
  const word = tokens[i], base = word.text.normalize('NFD')[0]
  const heights = tokens.flatMap(w => w.symbols ?? []).filter(s => s.text === base)
    .map(s => s.bbox.y1 - s.bbox.y0).sort((a, b) => a - b)
  const { x0, x1, y0, y1 } = word.bbox
  if (heights.length < 3 || y1 - y0 > 1.1 * heights[heights.length >> 1]) return
  const { width, height, data } = raster
  const pad = Math.round(height * .1)
  const left = Math.max(0, Math.round((x0 - crop.border) * width / crop.scaledWidth) - pad)
  const right = Math.min(width, Math.round((x1 - crop.border) * width / crop.scaledWidth) + pad)
  const top = Math.floor((y0 - crop.border) * height / crop.scaledHeight)
  if (top < pad || right <= left || right - left > height) return
  const strip = new Uint8Array((right - left) * height)
  for (let y = 0; y < height; y++) {
    const row = data.subarray(y * width + left, y * width + right)
    if (y < top && row.some(v => v < 170)) return
    strip.set(row, y * (right - left))
  }
  const region = { left: 0, right: right - left, top: 0, bottom: height, height, length: 1, n: 1, light: false }
  const isolated = prepareRegion({ width: right - left, height, data: strip }, region, crop.scale)
  const check = await read(isolated.image, '8').catch(() => undefined)
  if (!check || check.confidence < 90 || check.text.trim() !== base) return
  if (tokens.map(w => w.text).join(' ') !== block.text) return
  block.tokens = tokens.with(i, { ...word, text: base, confidence: check.confidence })
  block.text = block.tokens.map(w => w.text).join(' ')
}

export async function readRuledPaper(src: Raster, read: Read) {
  const paper = rulings(src)
  if (!paper) return
  const { rules, pitch } = paper
  const page = strips(src, rules, pitch)
  if (!page) return
  const { data, lines } = page
  const { width, height } = src
  const scale = Math.max(1, Math.min(3, Math.round(120 / pitch) / 2))
  const started = performance.now()
  const order: { block: Strip; before: string }[] = []
  let retries = 0
  for (const [i, line] of lines.entries()) {
    if (performance.now() - started > 10_000) return
    const top = Math.max(0, line.top - Math.round(.2 * pitch))
    const bottom = Math.min(height, line.bottom + Math.round(.43 * pitch),
      lines[i + 1] ? lines[i + 1].top - Math.round(.13 * pitch) : height)
    if (bottom <= line.bottom) return
    const raster = { data: data.subarray(top * width, bottom * width), width, height: bottom - top }
    const recognize = async (factor: number) => {
      const crop = prepareRegion(raster, { left: 0, right: width, top: 0, bottom: raster.height,
        height: pitch / 2, length: 1, n: 0, light: false }, factor)
      const result = await read(crop.image, '7').catch(() => undefined)
      const rows = result?.blocks?.flatMap(b => b.paragraphs.flatMap(p => p.lines))
      if (!result || rows?.length !== 1 || !rows[0].words.length || !/[\p{L}\p{N}]/u.test(rows[0].text)) return
      // The crop is relative to this strip. Restore the source coordinate
      // system before the shared transcript builder maps word boxes.
      crop.top += top
      return { text: rows[0].text.trim(), tokens: rows[0].words, crop, confidence: result.confidence }
    }
    let block = await recognize(scale)
    if (!block || block.confidence < 65 || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(block.text)) return
    if (retries < 4 && block.tokens.some(word => word.confidence < 50)) {
      retries++
      const retry = await recognize(scale * 1.25)
      if (retry && stronger(block, retry)) block = retry
    }
    await checkAccent(block, raster, read)
    const before = !i ? '' : line.top - lines[i - 1].top > pitch * 1.5 ? '\n\n' :
      listEntry(block.text) ? '\n' : ' '
    order.push({ block, before })
  }
  const right = Math.max(...order.map(({ block }) => sourceBox(block.tokens.at(-1)!.bbox, block.crop).x1))
  for (const [i, row] of order.entries()) {
    if (row.before !== ' ') continue
    const previous = order[i - 1].block
    const last = previous.tokens.at(-1)!, first = row.block.tokens[0]
    const wrap = wrappedHyphen(last.text, first.text)
    if (!wrap || !previous.text.endsWith(last.text) || !row.block.text.startsWith(first.text) ||
        right - sourceBox(last.bbox, previous.crop).x1 > pitch) continue
    if (wrap !== '\n') {
      previous.text = previous.text.slice(0, -1)
      previous.tokens = previous.tokens.with(-1, { ...last, text: last.text.slice(0, -1) })
    }
    row.before = ''
    row.block.tokens = row.block.tokens.with(0, { ...first, breakBefore: wrap })
  }
  return order
}
