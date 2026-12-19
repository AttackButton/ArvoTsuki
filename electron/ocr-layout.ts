import { ocrListMarker } from '../src/shared/ocr-list'

/** Pixel coordinates in the source image, before scaling or padding crops. */
export interface TextBlock {
  left: number
  top: number
  right: number
  bottom: number
  text: string
  confidence: number
  lineCount?: number
}

const height = (b: TextBlock) => b.bottom - b.top
const width = (b: TextBlock) => b.right - b.left
const median = (values: number[]) => values.sort((a, b) => a - b)[(values.length - 1) >> 1]
const byTop = (a: TextBlock, b: TextBlock) => a.top - b.top || a.left - b.left
const byLeft = (a: TextBlock, b: TextBlock) => a.left - b.left || a.top - b.top

// A paragraph may be one OCR box. Estimate its type size from the area
// per character, so that its full height doesn't determine the gutter.
function typeSize(b: TextBlock) {
  return Math.min(height(b), Math.sqrt(2 * width(b) * height(b) / Math.max(1, b.text.length)))
}

// Paragraphs can look like short labels after removing their line wraps.
const singleLine = (b: TextBlock) => !b.text.includes('\n') &&
  (b.lineCount === undefined ? height(b) < 1.5 * typeSize(b) : b.lineCount === 1)

function sameLine(blocks: TextBlock[]) {
  const middle = median(blocks.map(b => (b.top + b.bottom) / 2))
  const typical = median(blocks.map(height))
  return blocks.every(b => height(b) <= 2.5 * typical && Math.abs((b.top + b.bottom) / 2 - middle) <= height(b) * .4 &&
    singleLine(b))
}

// Find whitespace that runs all the way through a group. A heading spanning
// two columns prevents a vertical cut until it has been split off horizontally.
function gap(sorted: TextBlock[], horizontal: boolean) {
  const from = horizontal ? 'top' : 'left'
  const to = horizontal ? 'bottom' : 'right'
  let edge = sorted[0][to], first = 0, index = 0, last = 0, size = 0
  for (let i = 1; i < sorted.length; i++) {
    const distance = sorted[i][from] - edge
    if (distance > 0) {
      first ||= i
      last = i
      const nearerMiddle = Math.abs(i * 2 - sorted.length) < Math.abs(index * 2 - sorted.length)
      if (distance > size || (distance === size && nearerMiddle)) {
        index = i
        size = distance
      }
    }
    edge = Math.max(edge, sorted[i][to])
  }
  return { first, index, last, size }
}

const topOf = (group: TextBlock[]) => group.reduce((y, b) => Math.min(y, b.top), Infinity)
const bottomOf = (group: TextBlock[]) => group.reduce((y, b) => Math.max(y, b.bottom), -Infinity)

// Keep an isolated row of controls together, except when each item lines
// up with its own column. Those are more likely to be column headings.
function toolbar(line: TextBlock[], content: TextBlock[]) {
  if (line.length < 2 || !sameLine(line)) return false
  const tolerance = median(line.map(height))
  if (Math.max(topOf(content) - bottomOf(line), topOf(line) - bottomOf(content)) < tolerance) return false
  const starts = content.map(b => b.left).sort((a, b) => a - b)
  let i = 0
  for (const block of line) {
    while (i < starts.length && starts[i] < block.left - tolerance) i++
    if (i === starts.length || starts[i] > block.left + tolerance) return true
    i++
  }
  return false
}

// A title across the gutter can hide a real column break. Find isolated
// cross-column bands before cutting at the largest *vertical* spacing.
// Require repeated starts on both sides, so a centered caption, an indent
// or a lone control next to a paragraph cannot define the page layout.
function pageBands<T extends TextBlock>(down: T[], unit: number) {
  if (down.length < 5) return
  const rows: T[][] = []
  let edge = -Infinity
  for (const block of down) {
    if (block.top >= edge) rows.push([])
    rows.at(-1)!.push(block)
    edge = Math.max(edge, block.bottom)
  }
  if (rows.length < 2) return
  const gutters: { left: number; right: number }[] = []
  for (const row of rows) {
    if (row.length < 2) continue
    const across = [...row].sort(byLeft)
    let start = across[0].right
    for (const block of across.slice(1)) {
      if (block.left - start > 1.25 * unit) gutters.push({ left: start, right: block.left })
      start = Math.max(start, block.right)
    }
  }
  if (!gutters.length) return
  const cuts = new Set<number>()
  for (const gutter of gutters) {
    const middle = (gutter.left + gutter.right) / 2
    const left = down.filter(b => b.right <= middle)
    const right = down.filter(b => b.left >= middle)
    if (left.length < 2 || right.length < 2 ||
        right.filter(b => Math.abs(b.left - gutter.right) < unit).length < 2) continue
    const margin = Math.min(...left.map(b => b.left))
    if (left.filter(b => b.left - margin < unit).length < 2) continue
    rows.forEach((row, i) => {
      if (row.length === 1 && row[0].left <= gutter.left - unit && row[0].right >= gutter.right + unit)
        cuts.add(i)
    })
  }
  if (!cuts.size) return
  const bands: T[][] = []
  for (const [i, row] of rows.entries()) {
    if (!i || cuts.has(i) !== cuts.has(i - 1)) bands.push([])
    bands.at(-1)!.push(...row)
  }
  if (bands.length > 1) return bands
}

function rowsByColumn<T extends TextBlock>(blocks: T[], depth = 0): T[][] {
  if (blocks.length <= 1) return [blocks]
  const across = [...blocks].sort(byLeft)
  if (sameLine(blocks)) return [across]
  const down = [...blocks].sort(byTop)
  // A bounded recursion also handles a staircase of tiny, decreasing gaps.
  if (depth >= 16) return down.map(b => [b])

  const band = gap(down, true)
  if (band.first > 1) {
    const header = down.slice(0, band.first).sort(byLeft), body = down.slice(band.first)
    if (toolbar(header, body)) return [header, ...rowsByColumn(body, depth + 1)]
  }
  if (band.last && band.last < down.length - 1) {
    const body = down.slice(0, band.last), footer = down.slice(band.last).sort(byLeft)
    if (toolbar(footer, body)) return [...rowsByColumn(body, depth + 1), footer]
  }

  const column = gap(across, false)
  const unit = median(blocks.map(typeSize))
  if (column.size > 1.25 * unit) {
    const left = across.slice(0, column.index), right = across.slice(column.index)
    // Overlapping columns can include a single caption on one side.
    if (topOf(left) < bottomOf(right) && topOf(right) < bottomOf(left))
      return [...rowsByColumn(left, depth + 1), ...rowsByColumn(right, depth + 1)]
  }
  const bands = band.size && pageBands(down, unit)
  if (bands) return bands.flatMap(group => rowsByColumn(group, depth + 1))
  if (!band.size) return down.map(b => [b])
  return [...rowsByColumn(down.slice(0, band.index), depth + 1), ...rowsByColumn(down.slice(band.index), depth + 1)]
}

// Sweep by the start of each block so a tall paragraph cannot absorb all
// the rows beside it. Break near ties left to right, keeping paragraphs whole.
function rowsByHeight<T extends TextBlock>(blocks: T[]): T[][] {
  const sorted = [...blocks].sort(byTop)
  const rows: T[][] = []
  for (let i = 0; i < sorted.length;) {
    const first = sorted[i]
    let end = i + 1
    while (end < sorted.length) {
      const next = sorted[end]
      const tolerance = .5 * Math.min(typeSize(first), typeSize(next))
      if (next.top - first.top > tolerance && !sameLine([first, next])) break
      end++
    }
    // A band can contain separate paragraphs as well as adjacent controls.
    let line: T[] | undefined
    for (const b of sorted.slice(i, end).sort(byLeft)) {
      if (!line || !sameLine([line[0], b])) {
        line = []
        rows.push(line)
      }
      line.push(b)
    }
    i = end
  }
  return rows
}

// Keep unconverted ordinals (including non-Latin letters) on their own lines.
export const listEntry = (line: string) => !!ocrListMarker(line) || /^(?:\d+|\p{L})[.)]\s/u.test(line)

function betweenRows(previous: TextBlock[], next: TextBlock[]) {
  if (previous.length !== 1 || next.length !== 1) return '\n\n'
  const a = previous[0], b = next[0], spacing = b.top - a.bottom
  const h = Math.min(height(a), height(b))
  if (spacing < 0 || spacing > h || Math.abs(a.left - b.left) > h ||
    Math.max(height(a), height(b)) > 1.5 * h) return '\n\n'
  if (listEntry(a.text) || listEntry(b.text)) return '\n'
  // Only undo a likely width wrap. Avoid flattening independent labels,
  // headings and already assembled paragraphs into their neighbours.
  if (spacing <= .85 * h && singleLine(a) && singleLine(b) &&
    width(a) >= 5 * h && /[\p{L},]$/u.test(a.text) && /^\p{Ll}/u.test(b.text)) return ' '
  return '\n\n'
}

/** Keep the original blocks so callers can compute offsets and map word boxes. */
export function readingOrder<T extends TextBlock>(blocks: T[], order: 'columns' | 'rows' = 'columns'): { block: T; before: string }[] {
  if (!blocks.length) return []
  const rows = order === 'columns' ? rowsByColumn(blocks) : rowsByHeight(blocks)
  return rows.flatMap((row, index, all) => {
    const gaps = row.slice(1).map((b, i) => b.left - row[i].right)
    // A large outlier denotes a new group even at the same baseline.
    // Bound the estimate when all the gaps are unusually large.
    const h = median(row.map(height))
    const groupGap = gaps.length < 2 ? 6.5 * h : Math.min(6.5 * h, Math.max(4 * h, 2 * median(gaps)))
    return row.map((block, i) => ({
      block,
      before: i ? (block.left - row[i - 1].right > groupGap ? '\n\n' : ' ') :
        index ? betweenRows(all[index - 1], row) : '',
    }))
  })
}
