import type { PDFPageProxy } from 'pdfjs-dist'
import type { OcrResult } from '../shared/ocr'
import { nativeReviewLines } from './pdf-text-lines'

type Rect = { x0: number; y0: number; x1: number; y1: number }
type Span = Rect & { from: number }
export type PdfSource = {
  text: string
  mode: 'native' | 'scan' | 'damaged' | 'margins' | 'mixed'
  spans?: Span[]
}

// A text layer can be nonempty but unusable (missing character mappings).
// Keep the source text if a scan fails or would lose most of the good text.
function damaged(text: string) {
  const count = text.replace(/[\r\n\t]/g, '').match(/[\p{Cc}\uFFFD]|\(cid:\d+\)/gu)?.length ?? 0
  return count > text.length * .25 || (count >= 3 && count > text.length * .01)
}

// PDF.js text items specify a baseline in PDF space. Project the corners
// into the rotated viewport, so that hidden OCR over a scan can be masked.
function nativeSpans(items: Awaited<ReturnType<PDFPageProxy['getTextContent']>>['items'],
  viewport: ReturnType<PDFPageProxy['getViewport']>) {
  const spans: Span[] = []
  let offset = 0, body = false
  for (const item of items) {
    if (!('str' in item)) continue
    const from = offset
    offset += item.str.length + Number(!!item.hasEOL)
    if (!item.str.trim()) continue
    const [a, b, , , x, y] = item.transform
    const [originX, originY] = viewport.convertToViewportPoint(x, y)
    if (originY > viewport.height * .1 && originY < viewport.height * .9) body = true
    const norm = Math.hypot(a, b)
    if (!norm || !item.width || !item.height) continue
    const u = a / norm, v = b / norm
    const [endX, endY] = viewport.convertToViewportPoint(x + item.width * u, y + item.width * v)
    const [topX, topY] = viewport.convertToViewportPoint(x - item.height * v, y + item.height * u)
    const dx = topX - originX, dy = topY - originY
    const x0 = (Math.min(originX, endX) + Math.min(-.25 * dx, dx)) / viewport.width
    const y0 = (Math.min(originY, endY) + Math.min(-.25 * dy, dy)) / viewport.height
    const x1 = (Math.max(originX, endX) + Math.max(-.25 * dx, dx)) / viewport.width
    const y1 = (Math.max(originY, endY) + Math.max(-.25 * dy, dy)) / viewport.height
    if (x1 > x0 && y1 > y0) spans.push({ x0, y0, x1, y1, from })
  }
  return { spans, body }
}

// A sustained gap on either side can hold a scan, even when a caption
// or a long introductory paragraph is selectable. Ordinary text pages
// avoid requesting the page operators, paints, PNGs and the OCR worker.
function uncovered(spans: Span[], { x0, y0, x1, y1 }: Rect) {
  const mid = (x0 + x1) / 2
  const left = new Uint8Array(16), right = new Uint8Array(16)
  for (const s of spans) {
    if (s.y1 <= y0 || s.y0 >= y1 || s.x1 <= x0 || s.x0 >= x1) continue
    const first = Math.max(0, Math.floor((s.y0 - y0) * 16 / (y1 - y0)))
    const end = Math.min(16, Math.ceil((s.y1 - y0) * 16 / (y1 - y0)))
    if (s.x0 < mid) left.fill(1, first, end)
    if (s.x1 > mid) right.fill(1, first, end)
  }
  for (const half of [left, right]) {
    let gap = 0
    for (const used of half) {
      gap = used ? 0 : gap + 1
      if (gap >= 4) return true
    }
  }
  return false
}

export async function pdfSource(page: PDFPageProxy, signal: AbortSignal, allowOcr: boolean, forReview = false): Promise<PdfSource> {
  signal.throwIfAborted()
  const content = await page.getTextContent().catch(error => {
    if (!allowOcr) throw error
    return { items: [] }
  })
  signal.throwIfAborted()
  const items = forReview && content.items.length <= 8192 ? nativeReviewLines(content.items) : content.items
  const text = items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('')
  const native = { text, mode: 'native' } as const
  if (!allowOcr) return native
  if (!text.trim()) return { text, mode: 'scan' }
  if (damaged(text)) return { text, mode: 'damaged' }
  // Bound coverage analysis on very large text layers.
  if (items.length > 8192) return native
  const { spans, body } = nativeSpans(items, page.getViewport({ scale: 1 }))
  if (!body) return { text, mode: 'margins', spans }
  if (!spans.length || !uncovered(spans, { x0: .08, y0: .1, x1: .92, y1: .9 })) return native
  // Look for a bitmap before allocating a page-size canvas. A short cover
  // or title page consisting of digital text needs no recognition.
  const { OPS } = await import('pdfjs-dist')
  signal.throwIfAborted()
  const list = await page.getOperatorList().catch(() => undefined)
  signal.throwIfAborted()
  if (list?.fnArray.some(code => code === OPS.paintImageXObject || code === OPS.paintInlineImageXObject))
    return { text, mode: 'mixed', spans }
  return native
}

// A photograph in a digital PDF should not enqueue an expensive full-page
// scan just because it is large. Look for repeated strokes on a relatively
// uniform background in at least two neighbouring rows. Only apply this
// filter to supplemental images, never to a page with no usable text.
function looksPrinted({ width, height, data }: ImageData) {
  const step = Math.max(1, Math.floor(width / 1000))
  const stride = Math.max(1, Math.floor(height / 750))
  const histogram = new Uint16Array(16)
  const spacing = Math.max(10, width * .07)
  let previous = false
  for (let y = 0; y < height; y += stride) {
    histogram.fill(0)
    let edges = 0, dominant = 0, last = 0, direction = 0, lastX = 0, run = 0
    for (let x = 0; x < width; x += step) {
      const p = (y * width + x) * 4
      const level = (data[p] + 2 * data[p + 1] + data[p + 2]) >> 2
      dominant = Math.max(dominant, ++histogram[level >> 4])
      // Count alternating edges, not several shades of a single stroke.
      // A few distant intersections often belong to a diagram or a grid.
      if (x && Math.abs(level - last) >= 36 && Math.sign(level - last) !== direction) {
        direction = Math.sign(level - last)
        run = x - lastX > spacing ? 1 : run + 1
        edges = Math.max(edges, run)
        lastX = x
      }
      last = level
    }
    const active = edges >= 10 && dominant * step >= width * .45
    if (previous && active) return true
    previous = active
  }
  return false
}

// PDF.js records three corners of each clipped image in normalized canvas
// coordinates. Restrict the raster to substantial uncovered images. Keep
// the full canvas size so word boxes stay in the original page coordinates.
export function maskMixedPage(canvas: HTMLCanvasElement, coords: ArrayLike<number>, spans: Span[]) {
  const images: Rect[] = []
  if (coords.length > 6 * 512) return false
  for (let i = 0; i + 5 < coords.length; i += 6) {
    const ax = coords[i], ay = coords[i + 1], bx = coords[i + 2], by = coords[i + 3]
    const cx = coords[i + 4], cy = coords[i + 5]
    const x0 = Math.max(0, Math.min(ax, bx, cx, bx + cx - ax))
    const y0 = Math.max(0, Math.min(ay, by, cy, by + cy - ay))
    const x1 = Math.min(1, Math.max(ax, bx, cx, bx + cx - ax))
    const y1 = Math.min(1, Math.max(ay, by, cy, by + cy - ay))
    const rect = { x0, y0, x1, y1 }
    if (x1 - x0 >= .15 && y1 - y0 >= .08 && (x1 - x0) * (y1 - y0) >= .04 && uncovered(spans, rect))
      images.push(rect)
  }
  if (!images.length) return false
  const ctx = canvas.getContext('2d')!
  const { width, height } = canvas
  ctx.save()
  ctx.resetTransform()
  ctx.globalCompositeOperation = 'destination-in'
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  for (const { x0, y0, x1, y1 } of images) ctx.rect(x0 * width, y0 * height, (x1 - x0) * width, (y1 - y0) * height)
  ctx.fill()
  ctx.globalCompositeOperation = 'destination-over'
  ctx.fillRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'source-over'
  for (const { x0, y0, x1, y1 } of spans)
    ctx.fillRect(x0 * width - 1, y0 * height - 1, (x1 - x0) * width + 2, (y1 - y0) * height + 2)
  ctx.restore()
  const x = Math.floor(Math.min(...images.map(r => r.x0)) * width)
  const y = Math.floor(Math.min(...images.map(r => r.y0)) * height)
  const right = Math.ceil(Math.max(...images.map(r => r.x1)) * width)
  const bottom = Math.ceil(Math.max(...images.map(r => r.y1)) * height)
  return looksPrinted(ctx.getImageData(x, y, right - x, bottom - y))
}

export function usableReplacement(text: string, ocr: OcrResult) {
  const original = text.match(/[\p{L}\p{N}]/gu)?.length ?? 0
  const recognized = ocr.text.match(/[\p{L}\p{N}]/gu)?.length ?? 0
  return recognized > 0 && !damaged(ocr.text) && recognized >= original * .7
}

// A scan between a heading and a caption belongs before the caption.
// Never split a native line, or change native reading order in dense columns.
export function insertionPoint({ text, mode, spans }: PdfSource, ocr: OcrResult) {
  if (mode !== 'mixed' || !spans?.length || !ocr.words.length) return text.length
  let bottom = 0
  for (const word of ocr.words) bottom = Math.max(bottom, word.y + word.height)
  const i = spans.findIndex(s => s.y0 >= bottom)
  if (i < 0 || spans.slice(i).some(s => s.y0 < bottom)) return text.length
  const from = spans[i].from
  return from === 0 || text[from - 1] === '\n' ? from : text.length
}
