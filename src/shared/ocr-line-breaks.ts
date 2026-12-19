import type { OcrTranscript } from './ocr'

// Search and the cache use the reflowed text. Only replace a separator that
// the recognizer explicitly joined, never a gap spanning unboxed characters.
export function originalLines(source: OcrTranscript): OcrTranscript {
  const { text, words } = source
  if (!words.some(w => w.breakBefore)) return source
  let output = '', cursor = 0, shift = 0
  const mapped = words.map((word, i) => {
    const end = words[i - 1]?.to
    if (word.breakBefore && end >= cursor && (end === word.from ||
        (end + 1 === word.from && text[end] === ' '))) {
      output += text.slice(cursor, end) + word.breakBefore
      cursor = word.from
      shift = output.length - cursor
    }
    return shift ? { ...word, from: word.from + shift, to: word.to + shift } : word
  })
  return { text: output + text.slice(cursor), words: mapped }
}

// Keep manual changes. Reflow only untouched ends of an edited draft, where
// word offsets have an unambiguous mapping. The middle may be arbitrary text.
export function reflowDraft(before: OcrTranscript, after: OcrTranscript, edited?: string) {
  if (edited === undefined || edited === before.text) return undefined
  let prefix = 0, suffix = 0
  const length = Math.min(before.text.length, edited.length)
  while (prefix < length && before.text[prefix] === edited[prefix]) prefix++
  while (suffix < length - prefix && before.text.at(-suffix - 1) === edited.at(-suffix - 1)) suffix++
  let text = '', cursor = 0
  for (const [i, word] of before.words.entries()) {
    if (!i || !word.breakBefore) continue
    const from = before.words[i - 1].to
    const shift = word.from < prefix ? 0 : from > before.text.length - suffix ? edited.length - before.text.length : undefined
    if (shift === undefined || from + shift < cursor || from > word.from) continue
    text += edited.slice(cursor, from + shift) + after.text.slice(after.words[i - 1].to, after.words[i].from)
    cursor = word.from + shift
  }
  return text + edited.slice(cursor)
}
