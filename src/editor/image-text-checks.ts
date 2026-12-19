import type { OcrWord } from '../shared/ocr'

// A discrepancy can warrant review even when both readings were confident.
// This is only a cue for the preview and never changes the transcript.
export function needsReview(word: OcrWord) {
  return (word.confidence < .7 || !!word.alternative) && word.to > word.from && word.to - word.from <= 100 &&
    word.width > 0 && word.height > 0 && word.x + word.width <= 1 + Number.EPSILON && word.y + word.height <= 1 + Number.EPSILON
}

function positions(text: string) {
  const first = new Map<string, number>()
  const tokens = Array.from(text.matchAll(/\S+/gu), match => {
    const value = match[0]
    first.set(value, first.has(value) ? -1 : match.index)
    return { value, at: match.index }
  })
  return { first, tokens }
}

// Edits and saved revisions only store plain text. Keep anchors for matching
// ends and unique words inside the edit. Don't guess which instance of an
// adjacent repeated word was deleted, or offer to change a modified word.
export function reviewWords(original: string, words: OcrWord[] | undefined, value: string) {
  if (!words?.length || !value) return []
  const checks = words.filter(needsReview)
  if (value === original || !checks.length) return checks
  const a = positions(original), b = positions(value)
  const before = a.tokens, after = b.tokens
  const size = Math.min(before.length, after.length)
  let prefix = 0, suffix = 0
  while (prefix < size && before[prefix].value === after[prefix].value) prefix++
  while (suffix < size && before.at(-suffix - 1)!.value === after.at(-suffix - 1)!.value) suffix++
  const matches = new Map<number, number>()
  for (const [i, { value, at }] of before.entries()) {
    const fromEnd = before.length - i
    let offset: number | undefined
    if (i < prefix && (i < size - suffix || before.length === after.length)) offset = after[i].at
    else if (fromEnd <= suffix && fromEnd <= size - prefix) offset = after.at(-fromEnd)!.at
    else if (a.first.get(value) === at) offset = b.first.get(value)
    if (offset !== undefined && offset >= 0) matches.set(at, offset)
  }
  const result: OcrWord[] = []
  for (const word of checks) {
    const from = matches.get(word.from)
    if (from === undefined || (word.to < original.length && !/\s/u.test(original[word.to])) ||
        !value.startsWith(original.slice(word.from, word.to), from)) continue
    result.push({ ...word, from, to: from + word.to - word.from })
  }
  return result.sort((a, b) => a.from - b.from)
}
