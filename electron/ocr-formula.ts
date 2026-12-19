import type { Page, Symbol as Glyph } from 'tesseract.js'
import type { OcrBounds } from '../src/shared/ocr'
import { prepareRegion, type Raster } from './ocr-regions'

const symbols: Record<string, string> = {
  '×': '\\times ', '÷': '\\div ', '·': '\\cdot ', '−': '-', '±': '\\pm ', '≈': '\\approx ',
  '≠': '\\ne ', '≤': '\\le ', '≥': '\\ge ', '→': '\\rightarrow ', '⇌': '\\rightleftharpoons ',
  '∞': '\\infty ', '∑': '\\sum ', '∫': '\\int ', 'π': '\\pi ', 'α': '\\alpha ', 'β': '\\beta ',
  'γ': '\\gamma ', 'Δ': '\\Delta ', 'θ': '\\theta ', 'λ': '\\lambda ', 'μ': '\\mu ', 'Ω': '\\Omega ',
  '%': '\\%', '°': '^{\\circ}',
}
const sup = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻', sub = '₀₁₂₃₄₅₆₇₈₉₊₋'

// Draft only. Never interpret commands or braces read from an attachment.
// Use a local baseline for small digits without guessing an omitted exponent.
export function formulaLine(text: string, glyphs: Glyph[]) {
  if (text.length > 256 || !text.trim()) return ''
  const heights = glyphs.filter(g => /^[a-zA-Z0-9]$/.test(g.text))
    .map(g => g.bbox.y1 - g.bbox.y0).sort((a,b) => b - a)
  const typical = heights.length >= 3 ? heights[Math.floor(heights.length / 3)] : 0
  const aligned = typical && glyphs.map(g => g.text).join('') === text.replace(/\s/g,'')
  let out = '', i = 0, script = '', digits = ''
  const flush = () => {
    if (digits) out = out.trimEnd() + script + '{' + digits + '}'
    digits = script = ''
  }
  for (const ch of text.trim()) {
    if (/\s/u.test(ch)) { if (!digits) out += ' '; continue }
    const box = aligned && glyphs[i].bbox
    const prev = aligned && glyphs[i-1]
    i++
    let mode = sup.includes(ch) ? '^' : sub.includes(ch) ? '_' : ''
    if (/^\d$/.test(ch) && box && prev && box.y1 - box.y0 <= .8 * typical) {
      const lead = glyphs[i - digits.length - 2]
      if (lead && /^[A-Za-z0-9)]$/.test(lead.text) && box.x0 - prev.bbox.x1 < .45 * typical &&
          lead.bbox.y1 - lead.bbox.y0 >= .85 * typical) {
        const delta = (box.y1 - lead.bbox.y1) / typical
        if (delta < -.34) mode = '^'
        if (delta > .13) mode = '_'
      }
    }
    if (mode !== script) flush()
    if (mode) {
      script = mode
      const n = (mode === '^' ? sup : sub).indexOf(ch)
      digits += n < 0 ? ch : '0123456789+-'[n]
    } else if (symbols[ch]) out += symbols[ch]
    else if (/^[a-zA-Z0-9()[\]+/.,=:|<>!*\-]$/.test(ch)) out += ch
    else return ''
  }
  flush()
  return out.trim()
}

// A single isolated horizontal rule must cover the numerator and denominator,
// with a clear gap above and below. Never turn a minus or an equals into a bar.
export function fractionBand({ data, width, height }: Raster) {
  const rows = []
  let left = width, right = 0
  for (let y = 0; y < height; y++) {
    let ink = 0
    for (let x = 0; x < width; x++) if (data[y * width + x] < 155) {
      left = Math.min(left, x)
      right = Math.max(right, x)
      ink++
    }
    rows.push(ink)
  }
  const span = right - left + 1
  if (span < 12) return
  const top = rows.findIndex(n => n >= span * .92), end = rows.findLastIndex(n => n >= span * .92)
  if (top < height * .17 || end > height * .83 || end - top + 1 > .1 * height ||
      rows[top - 1] > 0 || rows[end + 1] > 0 || rows.slice(top,end + 1).some(n => n < span * .92)) return
  if (rows.slice(0,top).filter(n=>n>1).length < 4 || rows.slice(end + 1).filter(n=>n>1).length < 4) return
  return { top, bottom: end + 1 }
}

export async function readFormula(src: Raster, area: OcrBounds, read: (png: Uint8Array, mode: string) => Promise<Page>) {
  const x = Math.floor(area.x * src.width), y = Math.floor(area.y * src.height)
  const width = Math.min(src.width, Math.ceil((area.x + area.width) * src.width)) - x
  const height = Math.min(src.height, Math.ceil((area.y + area.height) * src.height)) - y
  if (width < 3 || height < 4 || width * height > 4_000_000) return ''
  const data = new Uint8Array(width * height)
  let dark = 0
  for (let row = 0; row < height; row++) {
    const start = (y + row) * src.width + x
    data.set(src.data.subarray(start, start + width), row * width)
    if (data[row * width] < 128) dark++
    if (data[(row + 1) * width - 1] < 128) dark++
  }
  if (dark > height) for (let i = 0; i < data.length; i++) data[i] = 255 - data[i]
  const band = fractionBand({width, height, data})
  async function line(top: number, bottom: number) {
    const h = bottom - top
    const raster = { data: data.subarray(top * width, bottom * width), width, height: h }
    const crop = prepareRegion(raster, { top: 0, bottom: h, left: 0, right: width, length: 1, height: h, light: false, n: 1 },
      Math.max(1, Math.min(3, 72 / h)))
    const page = await read(crop.image, '7')
    const lines = page.blocks?.flatMap(b => b.paragraphs.flatMap(p => p.lines))
    if (!lines || lines.length !== 1) return ''
    return formulaLine(lines[0].text, lines[0].words.flatMap(w => w.symbols ?? []))
  }
  if (!band) return line(0, height)
  const numerator = await line(0, band.top)
  const denominator = await line(band.bottom, height)
  return numerator && denominator ? '\\frac{' + numerator + '}{' + denominator + '}' : ''
}
