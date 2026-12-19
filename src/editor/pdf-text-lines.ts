import type { PDFPageProxy } from 'pdfjs-dist'
import type { OcrTranscript } from '../shared/ocr'

type Items = Awaited<ReturnType<PDFPageProxy['getTextContent']>>['items']

// A page can contain tightly set verse beside commentary with larger type.
// Measure the local line pitch in font heights, excluding the widest gaps.
function blankLine(gaps: { step: number }[], i: number) {
  const ordinary = gaps.slice(Math.max(0, i - 3), i + 4).map(g => g.step)
    .filter(n => n < 2.2).sort((a, b) => a - b)
  const spacing = ordinary[Math.floor((ordinary.length - 1) / 2)] ?? 1.25
  return gaps[i].step > Math.max(1.7, spacing * 1.4)
}

// Native clipboard selection and annotations both read <br> elements.
// Add only a missing blank line between similarly sized horizontal spans.
// This leaves text nodes (and therefore search offsets) untouched. PDF.js
// positions spans with percentages of the unscaled page, even when zoomed.
export function restoreSelectionGaps(layer: HTMLElement, pageHeight: number) {
  const lines = layer.querySelectorAll('br')
  if (!pageHeight || lines.length < 3 || lines.length > 2048) return
  const gaps: { br: HTMLBRElement; step: number }[] = []
  for (const br of lines) {
    const a = br.previousElementSibling, b = br.nextElementSibling
    if (!(a instanceof HTMLSpanElement && b instanceof HTMLSpanElement) ||
        !a.style.top.endsWith('%') || !b.style.top.endsWith('%') ||
        a.style.getPropertyValue('--rotate') || b.style.getPropertyValue('--rotate')) continue
    const ha = parseFloat(a.style.getPropertyValue('--font-height'))
    const hb = parseFloat(b.style.getPropertyValue('--font-height'))
    const h = Math.max(ha, hb)
    const step = (parseFloat(b.style.top) - parseFloat(a.style.top)) * pageHeight / (100 * h)
    if (h > 0 && Math.min(ha, hb) >= .76 * h && step >= .82) gaps.push({ br, step })
  }
  // A uniformly double-spaced page has no evidence of stanza boundaries.
  if (gaps.length < 3 || !gaps.some(g => g.step < 2.2)) return
  for (const [i, { br, step }] of gaps.entries())
    if (step > 1.7 && blankLine(gaps, i)) br.after(br.cloneNode())
}

// PDF.js can omit an end-of-line marker, or use the same one for a line
// break and a whole blank line. Recover separators in the reader only.
// Search still maps the original stream to the DOM text layer.
export function nativeReviewLines(items: Items) {
  const result = items.slice()
  const gaps: { at: number; step: number; breaks: number }[] = []
  let previous: { at: number; x: number; y: number; h: number; u: number; v: number } | undefined
  let breaks = 0
  for (const [at, item] of items.entries()) {
    if (!('str' in item)) continue
    if (item.str.trim()) {
      const [a, b, , , x, y] = item.transform
      const h = item.height, norm = Math.hypot(a, b)
      if (!norm || !h || item.dir === 'ttb') {
        previous = undefined
        continue
      }
      const u = a / norm, v = b / norm
      if (previous && breaks < 2 && previous.u * u + previous.v * v > .99) {
        // Distance perpendicular to the baseline also works on a rotated
        // horizontal page. Do not split smaller superscripts and subscripts.
        const height = Math.max(h, previous.h)
        const step = ((x - previous.x) * v - (y - previous.y) * u) / height
        if (Math.min(h, previous.h) >= .76 * height && step >= .82)
          gaps.push({ at: previous.at, step, breaks })
      }
      previous = { at, x, y, h, u, v }
      breaks = 0
    }
    if (item.hasEOL) breaks++
  }
  for (const [i, { at, step, breaks }] of gaps.entries()) {
    if (step < 1.7 && breaks) continue
    const item = items[at]
    if (!('str' in item)) continue
    const desired = blankLine(gaps, i) ? 2 : 1
    if (desired > breaks)
      result[at] = { ...item, str: item.str + '\n'.repeat(desired - breaks) }
  }
  return result
}

// Dense scans use Tesseract's page segmentation. The page text can contain
// an extra blank line halfway through a stanza. Only adjust whitespace in
// sustained, aligned runs with a ragged right edge. Retain every visual line.
export function scannedReviewLines({ text, words }: OcrTranscript) {
  if (words.some(w => w.breakBefore)) return text
  const lines = []
  let index = 0
  for (const match of text.matchAll(/[^\n]+/g)) {
    const from = match.index, end = from + match[0].length
    let left = 1, right = 0, top = 1, bottom = 0
    while (index < words.length && words[index].from < end) {
      const word = words[index++]
      if (word.from < from || word.to > end) return text
      left = Math.min(left, word.x)
      right = Math.max(right, word.x + word.width)
      top = Math.min(top, word.y)
      bottom = Math.max(bottom, word.y + word.height)
    }
    const h = bottom - top
    const candidate = h > 0 && match[0].length <= 72 && /\p{Ll}/u.test(match[0]) &&
      !/\d|^\s*(?:[•*]|\p{L}[.)]\s)/u.test(match[0])
    lines.push({ from, end, left, right, h, mid: (top + bottom) / 2, candidate })
  }
  let output = '', cursor = 0
  for (let i = 0; i < lines.length;) {
    const start = i++, first = lines[start]
    if (!first.candidate) continue
    const steps: number[] = []
    while (i < lines.length && lines[i].candidate) {
      const prev = lines[i - 1], next = lines[i]
      const step = next.mid - prev.mid
      const h = Math.max(prev.h, next.h)
      if (Math.abs(next.left - first.left) > .035 || step < h * .82 || step > 4 * h ||
          Math.min(prev.h, next.h) < h * .58) break
      steps.push(step)
      i++
    }
    if (steps.length < 4) continue
    const run = lines.slice(start, i)
    const widths = run.map(l => l.right - l.left)
    const longest = Math.max(...widths)
    const openings = run.map(l => text.slice(l.from, l.end).match(/^\p{L}{2,}/u)?.[0])
    const refrain = openings.some((s, j) => s && s === openings[j - 1] && s === openings[j - 2])
    if (!refrain && widths.filter(w => w < .8 * longest).length < Math.max(2, run.length * .25)) continue
    const usual = steps.toSorted((a, b) => a - b)[Math.floor((steps.length - 1) / 2)]
    for (const [j, step] of steps.entries()) {
      const end = run[j].end, from = run[j + 1].from
      const separator = step > usual * 1.34 ? '\n\n' : '\n'
      if (text.slice(end, from) === separator) continue
      output += text.slice(cursor, end) + separator
      cursor = from
    }
  }
  return output + text.slice(cursor)
}
