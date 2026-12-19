/** Offset just after the closing YAML/TOML delimiter, or start if there is no leading fence. */
export function frontMatterEnd(source: string, start = 0) {
  const opening = /(---|\+\+\+)[ \t]*\r?\n/y
  opening.lastIndex = start
  const fence = opening.exec(source)
  if (!fence) return start
  const closing = fence[1] === '---' ? /^(?:---|\.\.\.)[ \t]*(?=\r?$)/gm : /^\+\+\+[ \t]*(?=\r?$)/gm
  closing.lastIndex = opening.lastIndex
  return closing.exec(source) ? closing.lastIndex : start
}
