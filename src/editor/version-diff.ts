import { t } from '../i18n'
type Edit = 'same' | 'removed' | 'added'

export interface DiffLine {
  kind: Edit
  before?: number
  after?: number
  text: string
  ending?: string
  parts?: { changed: boolean; text: string }[]
}

export interface VersionChanges {
  added: number
  removed: number
  sections: { skipped: number; lines: DiffLine[] }[]
  trailing: number
}

// Myers' shortest edit path. Each frontier entry records the furthest
// source position reached after d edits, of which k are deletions. Bound both
// the trace and the work spent scanning repeated lines on the UI thread.
function edits(a: string[], b: string[], limit: number): Edit[] | null {
  if (Math.abs(a.length - b.length) > limit) return null
  const trace: Int32Array[] = []
  let budget = 1_000_000
  const inserted = (d: number, k: number) =>
    k === 0 || (k < d && trace[d - 1][k] > trace[d - 1][k - 1])
  for (let d = 0; d <= limit; d++) {
    const frontier = new Int32Array(d + 1)
    for (let k = 0; k <= d; k++) {
      let x = d === 0 ? 0 : inserted(d, k) ? trace[d - 1][k] : trace[d - 1][k - 1] + 1
      let y = x + d - 2 * k
      while (x < a.length && y < b.length && a[x] === b[y]) {
        if (--budget < 0) return null
        x++
        y++
      }
      frontier[k] = x
      if (x !== a.length || y !== b.length) continue
      const path: Edit[] = []
      for (let depth = d; depth > 0; depth--) {
        const add = inserted(depth, k)
        if (!add) k--
        const previous = trace[depth - 1][k]
        while (x > previous + (add ? 0 : 1)) { path.push('same'); x-- }
        path.push(add ? 'added' : 'removed')
        x = previous
      }
      while (x-- > 0) path.push('same')
      return path.reverse()
    }
    trace.push(frontier)
  }
  return null
}

const words = new Intl.Segmenter('pt-BR', { granularity: 'word' })
const tokens = (text: string) => Array.from(words.segment(text), part => part.segment)

// Highlight changed words in short replacements without splitting emoji,
// combining marks or the exact spaces and punctuation around the words.
function highlight(removed: DiffLine, added: DiffLine) {
  const a = tokens(removed.text), b = tokens(added.text)
  const path = edits(a, b, 48)
  if (!path?.includes('same')) return
  for (const [line, source] of [[removed, a], [added, b]] as const) {
    const parts: NonNullable<DiffLine['parts']> = []
    let index = 0
    for (const edit of path) {
      if (edit !== 'same' && edit !== line.kind) continue
      const changed = edit !== 'same'
      const last = parts.at(-1)
      if (last?.changed === changed) last.text += source[index++]
      else parts.push({ changed, text: source[index++] })
    }
    line.parts = parts
  }
}

const lines = (text: string) => text.match(/[^\r\n]+(?:\r\n?|\n)?|\r\n?|\n/g) ?? []
const ending = (line: string) => line.endsWith('\r\n') ? 'CRLF' : line.endsWith('\n') ? 'LF' :
  line.endsWith('\r') ? 'CR' : t('Sem quebra no fim')

/** Null means the comparison exceeded its budget. Never present a partial
 * comparison as a complete one. The caller still has both Markdown sources. */
export function compareVersions(before: string, after: string): VersionChanges | null {
  const result: VersionChanges = { added: 0, removed: 0, sections: [], trailing: 0 }
  if (before === after) return result
  if (before.length + after.length > 500_000) return null
  const a = lines(before), b = lines(after)
  if (a.length + b.length > 40_000) return null
  const path = edits(a, b, 512)
  if (!path) return null

  let left = 0, right = 0
  const rows: DiffLine[] = path.map(kind => {
    const raw = kind === 'added' ? b[right] : a[left]
    return {
      kind, text: raw.replace(/\r\n?$|\n$/, ''),
      before: kind === 'added' ? undefined : ++left,
      after: kind === 'removed' ? undefined : ++right,
    }
  })
  const ranges: { start: number; end: number }[] = []
  let wordBudget = 24_000
  for (let i = 0; i < rows.length;) {
    if (rows[i].kind === 'same') { i++; continue }
    const start = Math.max(0, i - 3)
    const removed: DiffLine[] = [], added: DiffLine[] = []
    while (i < rows.length && rows[i].kind !== 'same') {
      const row = rows[i++]
      if (row.kind === 'removed') removed.push(row)
      else added.push(row)
    }
    result.removed += removed.length
    result.added += added.length
    for (let j = 0; j < Math.min(removed.length, added.length); j++) {
      const old = removed[j], current = added[j]
      const length = old.text.length + current.text.length
      const oldEnding = ending(a[old.before! - 1]), currentEnding = ending(b[current.after! - 1])
      if (oldEnding !== currentEnding) {
        old.ending = oldEnding
        current.ending = currentEnding
      }
      if (old.text !== current.text && length <= 2400 && length <= wordBudget) {
        highlight(old, current)
        wordBudget -= length
      }
    }
    const end = Math.min(rows.length, i + 3)
    const last = ranges.at(-1)
    if (last && start <= last.end) last.end = end
    else ranges.push({ start, end })
  }
  let shown = 0, previous = 0
  for (const { start, end } of ranges) {
    const section = rows.slice(start, end)
    shown += section.length
    if (shown > 1200 || section.some(row => row.text.length > 20_000)) return null
    result.sections.push({ skipped: start - previous, lines: section })
    previous = end
  }
  result.trailing = rows.length - previous
  return result
}
