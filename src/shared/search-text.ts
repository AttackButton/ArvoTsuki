export function searchable(value: string) {
  return value.normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').toLowerCase()
}

/** Literal, accent-insensitive matches, measured in UTF-16 offsets in the original text. */
export function* searchMatches(text: string, term: string): Generator<{ from: number; to: number }> {
  const needle = searchable(term)
  if (!needle) return
  const folded = searchable(text)
  let match = folded.indexOf(needle)
  if (match < 0) return

  // For Latin-1 (including composed Portuguese accents) folding keeps offsets.
  // Otherwise map just the matched portion, including any original combining accents.
  const units = folded === text || /^[\u0000-\u00ff]*$/u.test(text)
    ? null : text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)
  let foldedEnd = 0
  let unitStart = 0
  let unitEnd = 0
  function advanceTo(offset: number) {
    while (foldedEnd <= offset) {
      const next = units!.next()
      if (next.done) break
      const [unit] = next.value
      unitStart = next.value.index
      unitEnd = unitStart + unit.length
      foldedEnd += searchable(unit).length
    }
  }
  while (match >= 0) {
    const end = match + needle.length
    if (units) {
      advanceTo(match)
      const from = unitStart
      advanceTo(end - 1)
      yield { from, to: unitEnd }
    } else {
      yield { from: match, to: end }
    }
    match = folded.indexOf(needle, end)
  }
}
