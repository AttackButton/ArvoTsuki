import type { Line } from 'tesseract.js'
import type { OcrTranscript, OcrWord } from '../src/shared/ocr'
import { listEntry } from './ocr-layout'
import type { Token } from './ocr-reconcile'

const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const stop = /[.!?…]["'”’»)]?$/u
const sentence = /^["'“‘«(]?\p{Lu}/u

// Keep lexical hyphens in common compounds, attached pronouns and prefixes.
// A hyphen repeated at the start of the next line already carries the sign.
function compound(first: string, second: string) {
  if (/^(?:bem|mal|vice|pré|pós|pró|recém|guarda|arco|beija|quebra)$/u.test(first)) return true
  if (/^(?:feira|íris|chuva|voz|aviões|malas)$/u.test(second)) return true
  if (/[rmsáêíó]$/u.test(first) && /^(?:me|te|se|lhe|lhes|nos|vos|lo|la|los|las)$/u.test(second)) return true
  return /^(?:anti|auto|micro|macro|semi|contra|super|inter|hiper)$/u.test(first) &&
    (second.startsWith('h') || first.at(-1) === second[0])
}

// Each token keeps its original box, even when the two fragments touch in
// prose. Mark the *next* token so a later view can restore the exact break.
export function wrappedHyphen(last: string, next: string) {
  const prefix = /^(\p{Ll}{2,})([-\u00ad])$/u.exec(last)
  const suffix = /^(-?)(\p{Ll}{2,})/u.exec(next)
  if (!prefix || !suffix) return
  if (prefix[2] === '\u00ad') return '\u00ad\n'
  if (!suffix[1] && compound(prefix[1], suffix[2])) return '\n'
  return '-\n'
}

export function joinLines(input: Line[], prose = false) {
  const lines = input.filter(l => l.text.trim())
  const left = Math.min(...lines.map(l => l.bbox.x0))
  const right = Math.max(...lines.map(l => l.bbox.x1))
  const tokens: Token[] = []
  let text = ''
  for (const [i, line] of lines.entries()) {
    const value = line.text.trim()
    let wrap: OcrWord['breakBefore']
    if (i) {
      const a = lines[i - 1].bbox, b = line.bbox
      const h = Math.max(1, Math.min(a.y1 - a.y0, b.y1 - b.y0))
      const gap = b.y0 - a.y1
      const last = tokens.at(-1)
      const next = line.words[0]
      const indent = (b.x0 - left) / h
      if (gap > (prose ? 1 : 1.45) * h || Math.max(a.y1 - a.y0, b.y1 - b.y0) > 1.9 * h) text += '\n\n'
      // A damaged bracket can start another task. Don't guess its state.
      else if (listEntry(value) || (value.startsWith('[') && listEntry(lines[i - 1].text.trim()))) text += '\n'
      else if (stop.test(text) && sentence.test(value) && indent > .2 &&
          (a.x1 - left < .8 * (right - left) || indent >= 1)) text += '\n\n'
      else {
        const room = next ? Math.min(4 * h, next.bbox.x1 - next.bbox.x0 + h) : 0
        const atMargin = gap <= h && right - a.x1 <= Math.max(2 * h, room) && indent <= 1
        const hyphen = atMargin && last && next && text.endsWith(last.text) && value.startsWith(next.text)
          ? wrappedHyphen(last.text, next.text) : undefined
        if (hyphen && last) {
          if (hyphen !== '\n') {
            text = text.slice(0, -1)
            tokens[tokens.length - 1] = { ...last, text: last.text.slice(0, -1) }
          }
          wrap = hyphen
        } else {
          if (!cjk.test(text.slice(-2)) || !cjk.test(value.slice(0, 2))) text += ' '
          wrap = '\n'
        }
      }
    }
    text += value
    if (wrap && line.words.length) tokens.push({ ...line.words[0], breakBefore: wrap }, ...line.words.slice(1))
    else tokens.push(...line.words)
  }
  return { text, tokens }
}

type Row = {
  start: number; end: number; left: number; right: number; top: number; bottom: number
  text: string
}

// Work in source pixels after masks, weak-word corrections and reading order.
// One stanza can span several crops, or share a crop with a prose paragraph.
export function preserveVerses(result: OcrTranscript, size: { width: number; height: number }) {
  const { words, text } = result
  const rows: Row[] = []
  for (const [i, w] of words.entries()) {
    let row = rows.at(-1)
    const x = w.x * size.width, y = w.y * size.height
    if (!row || w.breakBefore || text.slice(words[i - 1].to, w.from).includes('\n')) {
      if (rows.length >= 1024) return
      row = { start: i, end: i, left: x, right: x, top: y, bottom: y, text: '' }
      rows.push(row)
    }
    row.end = i
    row.left = Math.min(row.left, x)
    row.right = Math.max(row.right, x + w.width * size.width)
    row.top = Math.min(row.top, y)
    row.bottom = Math.max(row.bottom, y + w.height * size.height)
  }
  if (rows.length < 3) return
  for (const row of rows) row.text = text.slice(words[row.start].from, words[row.end].to)

  const changes = new Map<number, string>()
  const height = (r: Row) => r.bottom - r.top
  const adjacent = (a: Row, b: Row) => {
    const h = Math.max(height(a), height(b))
    return b.top >= a.bottom - .2 * h && b.top - a.bottom < 3 * h &&
      h < 1.75 * Math.min(height(a), height(b)) && Math.abs(b.left - a.left) <= 4 * h
  }
  const candidate = (r: Row) => r.text.length <= 46 && /\p{Ll}/u.test(r.text) &&
    !/[\d_=|<>]/.test(r.text) && !listEntry(r.text)
  for (let i = 0; i < rows.length;) {
    const start = i++
    if (!candidate(rows[start])) continue
    while (i < rows.length && candidate(rows[i]) && adjacent(rows[i - 1], rows[i])) i++
    const run = rows.slice(start, i)
    if (run.length < 3 || run.filter(r => r.end - r.start >= 2).length < run.length * .5) continue
    const left = Math.min(...run.map(r => r.left))
    const right = Math.max(...run.map(r => r.right))
    const h = run.map(height).sort((a, b) => a - b)[run.length >> 1]
    // Short lines alone also occur in narrow prose. Look for places where
    // the first word of the next line would comfortably fit on this one.
    let space = 0, repeated = 0, lower = 0, compact = 0
    const openings = new Set<string>()
    for (const [j, r] of run.entries()) {
      const opening = r.text.toLowerCase().split(' ', 2).join(' ')
      if (openings.has(opening)) repeated++
      openings.add(opening)
      if (r.text.length <= 27) compact++
      if (/^\P{L}*\p{Ll}/u.test(r.text)) lower++
      if (j && r.top - run[j - 1].bottom <= 1.15 * h && right - run[j - 1].right > words[r.start].width * size.width + h * .35) space++
    }
    if (!lower && (run.every(r => stop.test(r.text)) || !run.some(r => /[,;.!?…]$/u.test(r.text)))) continue
    if (space < Math.max(2, run.length * .3) &&
        !(space && (repeated || (lower && compact >= run.length * .75)))) continue
    // Preserve blank lines between stanzas. Indentation follows the left
    // margin of this run only, with a tolerance for OCR box jitter.
    for (const [j, r] of run.entries()) {
      const first = words[r.start]
      const separated = !j || r.top - run[j - 1].bottom > 1.45 * h
      const indent = r.left - left > .65 * h ? ' '.repeat(Math.min(12, Math.round((r.left - left) * 2 / h))) : ''
      const hyphen = first.breakBefore?.slice(0, -1) ?? ''
      changes.set(r.start, hyphen + (!r.start ? '' : separated ? '\n\n' : '\n') + indent)
    }
    const following = rows[i]
    if (following && words[following.start].breakBefore === '\n') changes.set(following.start, '\n\n')
  }
  if (!changes.size) return
  let output = '', cursor = 0, shift = 0, end = 0
  for (const [i, word] of words.entries()) {
    const before = changes.get(i)
    if (before && !text.slice(end, word.from).trim()) {
      output += text.slice(cursor, end) + before
      cursor = word.from
      shift = output.length - cursor
      delete word.breakBefore
    }
    end = word.to
    word.from += shift
    word.to += shift
  }
  result.text = output + text.slice(cursor)
}
