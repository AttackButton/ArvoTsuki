import type { Bbox, Page, Word } from 'tesseract.js'
import type { OcrTranscript, OcrWord } from '../src/shared/ocr'
import { prepareRegion, type Raster, type Region } from './ocr-regions'

type Crop = ReturnType<typeof prepareRegion>
export type Token = Word & Pick<OcrWord, 'alternative' | 'breakBefore'>
type Phrase = { tokens: Token[]; crop?: Crop; text: string }

// Keep comparisons in the source image, even between crops at different
// resolutions. An equally spelled word in another column is not a match.
export function sourceBox(box: Bbox, crop?: Crop) {
  if (!crop) return box
  const x = (v: number) => crop.left + (v - crop.border) * crop.width / crop.scaledWidth
  const y = (v: number) => crop.top + (v - crop.border) * crop.height / crop.scaledHeight
  return { x0: x(box.x0), x1: x(box.x1), y0: y(box.y0), y1: y(box.y1) }
}

function samePosition(a: Bbox, b: Bbox) {
  return Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) >= .65 * Math.max(a.x1 - a.x0, b.x1 - b.x0) &&
    Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) >= .6 * Math.max(a.y1 - a.y0, b.y1 - b.y0)
}

function oneEdit(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false
  let i = 0
  while (a[i] === b[i]) i++
  return a.slice(i + Number(a.length >= b.length)) === b.slice(i + Number(b.length >= a.length))
}

function tokenOffset(phrase: Phrase, index: number) {
  let offset = 0
  for (let i = 0; i <= index; i++) {
    const token = phrase.tokens[i].text
    const from = phrase.text.indexOf(token, offset)
    if (from < 0) return -1
    if (i === index) return from
    offset = from + token.length
  }
  return -1
}

// Compare a second reading of the same line or a smaller context window.
// A stable neighbour must agree in both text and position. Only accept a
// small edit within a weak lowercase word. Numbers, punctuation, accents
// and changes of case remain available for human review.
export function reconcileWords(phrase: Phrase, other: Phrase) {
  if (phrase.tokens.length > 512 || other.tokens.length > 512) return false
  const boxes = other.tokens.map(w => sourceBox(w.bbox, other.crop))
  const aligned = phrase.tokens.map(w => {
    const box = sourceBox(w.bbox, phrase.crop)
    return boxes.findIndex(b => samePosition(b, box))
  })
  const stable = phrase.tokens.map((w, i) => {
    const otherWord = other.tokens[aligned[i]]
    return otherWord && otherWord.text === w.text && /[\p{L}\p{N}]/u.test(w.text) &&
      w.confidence >= 75 && otherWord.confidence >= 75
  })
  let confirmed = false
  for (const [i, index] of aligned.entries()) {
    if (index < 0) continue
    const word = phrase.tokens[i], candidate = other.tokens[index]
    if (candidate.text === word.text) continue
    const anchored = [-1, 1].some(d => {
      const adjacent = phrase.tokens[i + d]
      return stable[i + d] && aligned[i + d] === index + d &&
        Math.max(adjacent.bbox.y0, word.bbox.y0) < Math.min(adjacent.bbox.y1, word.bbox.y1)
    })
    if (!anchored && !(phrase.tokens.length === 1 && other.tokens.length === 1 && /\d/.test(word.text))) continue
    confirmed = true
    const a = word.text, b = candidate.text
    if (!/^[\p{L}\p{M}\p{N}.,%+-]{1,64}$/u.test(a) || !/^[\p{L}\p{M}\p{N}.,%+-]{1,64}$/u.test(b) ||
        b.length > 80 || !(word.confidence >= 0) || !(candidate.confidence >= 70 && candidate.confidence <= 100) ||
        candidate.confidence < word.confidence + 5) continue
    const from = tokenOffset(phrase, i)
    if (from < 0) continue
    const replace = anchored && word.confidence < 40 && candidate.confidence >= 92 &&
      /^[a-z]{4,32}$/.test(a) && /^[a-z]{4,32}$/.test(b) && a[0] === b[0] && a.at(-1) === b.at(-1) && oneEdit(a, b) &&
      !/[\p{L}\p{N}]/u.test(phrase.text[from - 1] ?? '') && !/[\p{L}\p{N}]/u.test(phrase.text[from + a.length] ?? '')
    if (replace) phrase.text = phrase.text.slice(0, from) + b + phrase.text.slice(from + a.length)
    phrase.tokens[i] = replace
      ? { ...word, text: b, confidence: candidate.confidence, alternative: { text: a, confidence: word.confidence / 100 } }
      : { ...word, alternative: { text: b, confidence: candidate.confidence / 100 } }
  }
  return confirmed
}

// Extra checks share a small budget across the whole image. Spend nothing
// for clean text, dense pages or a scan that is already taking a long time.
export function extraReads(start: number, read: (image: Uint8Array, mode: '7') => Promise<Page>) {
  let remaining = 2, deadline = 0
  return async (crop: Crop) => {
    const now = performance.now()
    deadline ||= Math.min(start + 5000, now + 350)
    if (!remaining || now >= deadline || crop.image.byteLength > 160000) return
    remaining--
    return read(crop.image, '7').catch(() => undefined)
  }
}

export async function checkWeakWords(phrases: Phrase[], rows: Region[], raster: Raster, check: ReturnType<typeof extraReads>) {
  if (rows.length > 96 || phrases.length > 64) return
  for (const phrase of phrases) {
    if (phrase.tokens.length > 512) continue
    for (const [i, word] of phrase.tokens.entries()) {
      if (word.confidence >= 50 || word.alternative || !/^[\p{L}\p{N}]{3,32}$/u.test(word.text)) continue
      const a = sourceBox(word.bbox, phrase.crop)
      const row = rows.find(r => a.x0 >= r.left - r.height && a.x1 <= r.right + r.height &&
        Math.abs(a.y0 + a.y1 - r.top - r.bottom) < r.height)
      if (!row || row.height > 48) continue
      const neighbor = [phrase.tokens[i - 1], phrase.tokens[i + 1]].find(w => {
        if (!w || w.confidence < 75 || !/^\p{L}{2,24}$/u.test(w.text)) return false
        const b = sourceBox(w.bbox, phrase.crop)
        return Math.abs(a.y0 + a.y1 - b.y0 - b.y1) < row.height && Math.max(a.x0 - b.x1, b.x0 - a.x1) < row.height
      })
      if (!neighbor) continue
      const b = sourceBox(neighbor.bbox, phrase.crop)
      const left = Math.max(0, Math.floor(Math.min(a.x0, b.x0)))
      const right = Math.min(raster.width, Math.ceil(Math.max(a.x1, b.x1)))
      if (right <= left || right - left > 420) continue
      const crop = prepareRegion(raster, { ...row, left, right }, Math.min(4, Math.max(1.5, 25 / row.height)), true)
      const page = await check(crop)
      if (!page) return
      const lines = page.blocks?.flatMap(b => b.paragraphs.flatMap(p => p.lines))
      if (lines?.length === 1) reconcileWords(phrase, { tokens: lines[0].words, text: lines[0].text, crop })
      break
    }
  }
}

// A repeated phrase can expose a letter/digit ambiguity even at fairly high
// confidence. Suggest only an actual reading with the same preceding word,
// never rewrite a possible identifier, unit or code.
export function suggestRepeated({ words, text }: OcrTranscript) {
  if (!words.some(w => w.confidence < .9 && /\d/.test(text.slice(w.from, w.to)))) return
  const letters = new Map<string, { text: string; confidence: number }>()
  const ambiguous = new Map<OcrWord, string>()
  for (let i = 1; i < words.length; i++) {
    const word = words[i], previous = words[i - 1]
    if (text.slice(previous.to, word.from) !== ' ' || previous.confidence < .8) continue
    const prefix = text.slice(previous.from, previous.to), token = text.slice(word.from, word.to)
    if (!/^\p{L}{2,24}$/u.test(prefix)) continue
    if (/^[A-Z]{2,8}$/.test(token) && word.confidence >= .85) {
      const key = prefix + ' ' + token
      if ((letters.get(key)?.confidence ?? 0) < word.confidence) letters.set(key, { text: token, confidence: word.confidence })
    } else if (!word.alternative && word.confidence < .9 && /^[A-Z01]{2,8}$/.test(token) && /[A-Z]/.test(token) && /\d/.test(token)) {
      ambiguous.set(word, prefix + ' ' + token.replaceAll('1', 'I').replaceAll('0', 'O'))
    }
  }
  for (const [word, key] of ambiguous) {
    const match = letters.get(key)
    if (match && match.confidence > word.confidence) word.alternative = match
  }
}
