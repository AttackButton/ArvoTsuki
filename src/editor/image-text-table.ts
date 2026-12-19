import type { OcrTranscript, OcrWord } from '../shared/ocr'
import { hasOcrList } from '../shared/ocr-list'
import { TABLE_LIMITS, validTableSize } from '../shared/table'
import { titleLevels, type ImageTextLevel, type ImageTextTitle } from './image-text-headings'
import { needsReview } from './image-text-checks'

type Headings = { level?: ImageTextLevel; levels?: ReadonlyMap<number, ImageTextLevel> }
export type ImageTextCell = Headings & {
  text: string
  column: number
  span: number
  // Offsets relative to the original cell, with boxes in the source image.
  checks?: OcrWord[]
  // In the compact view a single LF can also separate source cells.
  paragraphStarts?: ReadonlySet<number>
  // An intentionally empty line in the compact editor differs from a gap
  // that was filled in to keep the original grid rectangular.
  keepBlank?: true
}
export type ImageTextTable = { columns: number; rows: ImageTextCell[][] }
type Block = { text: string; left: number; right: number; top: number; bottom: number; headings: Headings; checks?: OcrWord[] }

function wordBox(text: string, headings: Headings, words: OcrTranscript['words'], start: number, offset: number) {
  const end = offset + text.length
  const block: Block = { text, headings, left: 1, right: 0, top: 1, bottom: 0 }
  let next = start
  while (next < words.length && words[next].from < end) {
    const word = words[next++]
    if (word.from < offset || word.to > end) return
    if (needsReview(word))
      (block.checks ??= []).push({ ...word, from: word.from - offset, to: word.to - offset })
    block.left = Math.min(block.left, word.x)
    block.right = Math.max(block.right, word.x + word.width)
    block.top = Math.min(block.top, word.y)
    block.bottom = Math.max(block.bottom, word.y + word.height)
  }
  if (block.right > block.left && block.bottom > block.top) return { block, next }
}

// A list may arrive as one OCR paragraph. Split only when each line
// has its own band of words. A wrapped caption stays in a single cell.
function listRows(text: string, levels: ReadonlyMap<number, ImageTextLevel>, words: OcrTranscript['words'],
  index: number, offset: number) {
  const rows: Block[] = []
  // Restored wraps are continuations of the same list item, not new rows.
  const lines = text.split('\n')
  for (let line = 0; line < lines.length; line++) {
    const local = new Map<number, ImageTextLevel>()
    const start = line
    let value = lines[line], next = index
    for (;;) {
      const level = levels.get(line)
      if (level) local.set(line - start, level)
      while (next < words.length && words[next].from < offset + value.length) next++
      if (line + 1 === lines.length || !words[next]?.breakBefore ||
          words[next].from !== offset + value.length + 1) break
      value += '\n' + lines[++line]
    }
    const row = wordBox(value, headings(local), words, index, offset)
    if (!row || (rows.length && rows.at(-1)!.bottom > row.block.top)) return
    rows.push(row.block)
    index = row.next
    offset += value.length + 1
  }
  return rows
}

function headings(levels: ReadonlyMap<number, ImageTextLevel>): Headings {
  if (!levels.size) return {}
  return levels.size === 1 && levels.has(0) ? { level: levels.get(0) } : { levels }
}

export function imageTextCellLevels(cell: ImageTextCell): ReadonlyMap<number, ImageTextLevel> | undefined {
  return cell.levels ?? (cell.level && new Map([[0, cell.level]]))
}

// Reconstruct a grid only from complete paragraphs with actual word boxes.
// A missing block must never silently disappear from the table draft.
function boxes({ text, words }: OcrTranscript, titles: ImageTextTitle[]) {
  const result: Block[] = []
  const levels = new Map(titles.map(title => [title.line, title.level]))
  let index = 0, offset = 0, line = 0
  for (const value of text.split('\n\n')) {
    const end = offset + value.length
    const count = value.split('\n').length
    const local = new Map<number, ImageTextLevel>()
    for (let i = 0; i < count; i++) {
      const level = levels.get(line + i)
      if (level) local.set(i, level)
    }
    const box = wordBox(value, headings(local), words, index, offset)
    if (!box) return
    const split = count > 1 && hasOcrList(value) ? listRows(value, local, words, index, offset) : undefined
    if (split) result.push(...split)
    else result.push(box.block)
    index = box.next
    offset = end + 2
    line += count + 1
  }
  return result.sort((a, b) => a.top - b.top || a.left - b.left)
}

function sharesBand(a: Block, b: Block) {
  const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return overlap >= .35 * Math.min(a.bottom - a.top, b.bottom - b.top)
}

export function imageTextTable(result: OcrTranscript, titles: ImageTextTitle[]): ImageTextTable | undefined {
  const blocks = boxes(result, titles)
  if (!blocks || blocks.length < 2 || blocks.length > TABLE_LIMITS.cells) return
  const bands: Block[][] = []
  const gaps: { left: number; right: number }[] = []
  for (const block of blocks) {
    const band = bands.at(-1)
    if (band && band.every(b => (block.left > b.right || block.right < b.left) && sharesBand(b, block))) {
      if (band.length >= 8) return
      band.push(block)
    } else {
      if (bands.length >= TABLE_LIMITS.rows) return
      bands.push([block])
    }
  }
  for (const band of bands) {
    band.sort((a, b) => a.left - b.left)
    for (let i = 1; i < band.length; i++) gaps.push({ left: band[i - 1].right, right: band[i].left })
  }

  // Gaps from different rows can share a divider anywhere in their
  // intersection. A heading that crosses a divider gets a merged cell.
  const cuts: number[] = []
  gaps.sort((a, b) => a.right - b.right)
  while (gaps.length) {
    const end = gaps[0].right
    let start = gaps[0].left
    for (let i = gaps.length - 1; i >= 0; i--) {
      if (gaps[i].left >= end) continue
      start = Math.max(start, gaps[i].left)
      gaps.splice(i, 1)
    }
    cuts.push((start + end) / 2)
    if (cuts.length >= 8) return
  }
  const columns = cuts.length + 1
  if (columns < 2 || !validTableSize(bands.length, columns)) return
  const rows = bands.map(band => {
    const cells: ImageTextCell[] = []
    let column = 0
    const fillTo = (end: number) => {
      while (column < end) cells.push({ text: '', column: column++, span: 1 })
    }
    for (const b of band) {
      fillTo(cuts.filter(x => x <= b.left).length)
      const span = 1 + cuts.filter(x => b.left < x && x < b.right).length
      cells.push({ text: b.text, ...b.headings, column, span, ...(b.checks && { checks: b.checks }) })
      column += span
    }
    fillTo(columns)
    return cells
  })
  return { columns, rows }
}

// A merged cell belongs only to the column where it starts. Retain each
// line's source cell so edits can be applied to the full grid as well.
function columnLines(grid: ImageTextTable, column: number) {
  return grid.rows.flatMap((row, r) => {
    const cell = row.find(item => item.column === column)
    if (!cell || (!cell.text && !cell.keepBlank)) return []
    const levels = imageTextCellLevels(cell)
    return cell.text.split('\n').map((text, i) => ({
      text, row: r, level: levels?.get(i), startsCell: !i || cell.paragraphStarts?.has(i),
      checks: !i ? cell.checks : undefined,
    }))
  })
}

export function compactImageTable(grid: ImageTextTable): ImageTextTable {
  const cells = Array.from({ length: grid.columns }, (_, column) => {
    const lines = columnLines(grid, column)
    const levels = new Map<number, ImageTextLevel>()
    const paragraphStarts = new Set<number>()
    const checks: OcrWord[] = []
    let offset = 0
    lines.forEach(({ level, startsCell, text, checks: marks }, i) => {
      if (level) levels.set(i, level)
      if (i && startsCell) paragraphStarts.add(i)
      for (const word of marks ?? []) checks.push({ ...word, from: word.from + offset, to: word.to + offset })
      offset += text.length + 1
    })
    const text = lines.map(line => line.text).join('\n')
    return { column, span: 1, text, ...headings(levels), ...(paragraphStarts.size && { paragraphStarts }),
      ...(checks.length && { checks }) }
  })
  return { columns: grid.columns, rows: [cells] }
}

// Always return the full grid. The compact view is just a projection of
// this single draft, never a second version that could lose corrections.
export function editImageTable(original: ImageTextTable, grid: ImageTextTable, row: number, index: number,
  value: string, compact = false): ImageTextTable {
  const rows = grid.rows.slice()
  function update(r: number, i: number, text: string, keepBlank = false) {
    const current = rows[r][i]
    if (current.text === text && !!current.keepBlank === keepBlank) return
    const base = original.rows[r][i]
    const levels = imageTextCellLevels(base)
    let style: Headings = {}
    if (levels) {
      const lines = base.text.split('\n')
      const titles = Array.from(levels, ([line, level]) => ({ line, level, text: lines[line] }))
      style = headings(titleLevels(titles, text))
    }
    rows[r] = rows[r].slice()
    rows[r][i] = { column: base.column, span: base.span, text, ...(keepBlank && { keepBlank: true }), ...style }
  }
  if (!compact) {
    update(row, index, value)
    return { columns: grid.columns, rows }
  }

  // Anchor unchanged lines at both ends. Replacement lines reuse the
  // affected cells in order. Extra lines stay with the last edited cell.
  const draft = columnLines(grid, index)
  // Pasting a column after clearing it can reuse the scan's original slots.
  const previous = draft.length ? draft : columnLines(original, index)
  const next = value.split('\n')
  let first = 0, beforeEnd = previous.length, afterEnd = next.length
  while (first < beforeEnd && first < afterEnd && previous[first].text === next[first]) first++
  while (beforeEnd > first && afterEnd > first && previous[beforeEnd - 1].text === next[afterEnd - 1]) {
    beforeEnd--
    afterEnd--
  }
  const firstRow = rows.findIndex(cells => cells.some(cell => cell.column === index))
  const linesByRow = new Map<number, string[]>()
  next.forEach((text, i) => {
    const source = i >= afterEnd ? i + beforeEnd - afterEnd : Math.max(0, Math.min(i, beforeEnd - 1))
    const r = previous[source]?.row ?? firstRow
    const lines = linesByRow.get(r) ?? []
    lines.push(text)
    linesByRow.set(r, lines)
  })
  rows.forEach((cells, r) => {
    const i = cells.findIndex(cell => cell.column === index)
    if (i < 0) return
    const lines = linesByRow.get(r)
    const text = lines?.join('\n') ?? ''
    update(r, i, text, !!lines && !text && next.length > 1)
  })
  return { columns: grid.columns, rows }
}
