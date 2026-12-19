import { TABLE_LIMITS, validTableSize } from '../shared/table'

function parseTSV(source: string): string[][] | undefined {
  // A quoted spreadsheet field can contain tabs, line breaks and doubled quotes.
  // Sticky matching makes a malformed quoted field fail at its actual position.
  const field = /(?:"((?:[^"]|"")*)"|([^"\t\n][^\t\n]*|))(\t|\n|$)/gy
  const rows: string[][] = []
  const nonemptyColumns = new Set<number>()
  let row: string[] = []
  for (;;) {
    const match = field.exec(source)
    if (!match) return
    const value = match[1] === undefined ? match[2] : match[1].replaceAll('""', '"')
    if (value.trim()) nonemptyColumns.add(row.length)
    row.push(value)
    if (row.length > TABLE_LIMITS.columns) return
    if (match[3] === '\t') continue
    if (row.length < 2 || (rows.length && row.length !== rows[0].length) ||
        !validTableSize(rows.length + 1, row.length)) return
    rows.push(row)
    if (!match[3] || field.lastIndex === source.length) break
    row = []
  }
  // A column of tab-indented text is ambiguous, even with several lines.
  return rows.length >= 2 && nonemptyColumns.size >= 2 ? rows : undefined
}

type Gap = { start: number; end: number; interiorRows: number }

function spaceGaps(line: string): Gap[] {
  const gaps: Gap[] = []
  for (const match of line.matchAll(/[ \u00a0\u202f]{2,}/g)) {
    const start = match.index
    const end = start + match[0].length
    gaps.push({ start, end, interiorRows: start && end < line.length ? 1 : 0 })
  }
  return gaps
}

// Intersect whitespace intervals, including for right-aligned numeric fields.
// A long space inside one cell only becomes a boundary if the other rows agree.
function sharedGaps(first: Gap[], second: Gap[]) {
  const common: Gap[] = []
  let a = 0, b = 0
  while (a < first.length && b < second.length) {
    const start = Math.max(first[a].start, second[b].start)
    const end = Math.min(first[a].end, second[b].end)
    if (start < end) common.push({ start, end, interiorRows: first[a].interiorRows + second[b].interiorRows })
    if (first[a].end <= second[b].end) a++
    else b++
  }
  return common
}

// List markers, fenced blocks and common code constructs also align in plain text.
const structuredLine = /^\s*(?:[-+*•▪‣◦–—]\s+|(?:\d+|[a-z]|[ivxlcdm]+)[.)]\s+|>\s|#{1,6}\s|`{3}|~{3}|\/\/|[{}]|(?:const|let|var|function|def|import|return)\s+\S)/i
const codeLine = /(?:=>|:=|^\s*\w+[ \t]*=(?!=)|^\s*[\w$.]+\([^)]*\)\s*(?:#|\/\/|$)|[;{}]\s*$)/

function parseAlignedText(source: string): string[][] | undefined {
  // Remove blank lines around a PDF selection, retaining offsets on every data row.
  const text = source.trimEnd()
  const first = text.search(/\S/)
  if (first < 0) return
  const lines = text.slice(text.lastIndexOf('\n', first) + 1).split('\n', TABLE_LIMITS.rows + 1)
  if (!validTableSize(lines.length, 2) || lines.length < 2 ||
      lines.some(line => !line.trim() || structuredLine.test(line) || codeLine.test(line))) return
  let gaps = spaceGaps(lines[0])
  for (let i = 1; gaps.length && i < lines.length; i++) gaps = sharedGaps(gaps, spaceGaps(lines[i]))
  gaps = gaps.filter(gap => gap.interiorRows >= 2)
  if (!gaps.length || !validTableSize(lines.length, gaps.length + 1)) return
  const rows = lines.map(line => {
    const row: string[] = []
    let from = 0
    for (const { start, end } of gaps) {
      row.push(line.slice(from, start).trim())
      from = end
    }
    row.push(line.slice(from).trim())
    return row
  })
  // Two spaces after periods can align across lines of prose by coincidence.
  if (rows.every(row => row.slice(0, -1).every(cell => /[.!?…]$/.test(cell)))) return
  return rows
}

export function parseClipboardTableText(text: string, options: { aligned?: boolean } = {}): string[][] | undefined {
  let source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  // Some PDF viewers/extractors frame each page with a form feed. Preserve
  // the leading offsets and empty tab-separated fields of the actual rows.
  if (source.includes('\f')) {
    const first = source.search(/\S/)
    if (first < 0) return
    let from = source.lastIndexOf('\f', first) + 1
    if (from) from = Math.max(from, source.lastIndexOf('\n', first) + 1)
    const to = source.indexOf('\f', source.trimEnd().length)
    source = source.slice(from, to < 0 ? undefined : to)
  }
  if (!source.includes('\n') || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(source)) return
  if (source.includes('\t')) return parseTSV(source)
  if (options.aligned) return parseAlignedText(source)
}
