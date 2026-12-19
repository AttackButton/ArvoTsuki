import type { OcrNoise, OcrResult, OcrTranscript } from '../shared/ocr'
import type { OcrRevision } from '../shared/ocr-review'
import { imageTextTitles } from './image-text-headings'
import { originalLines, reflowDraft } from '../shared/ocr-line-breaks'
import { editImageTable, imageTextTable, type ImageTextTable } from './image-text-table'

export interface OcrEdits { columns?: string; rows?: string; table?: ImageTextTable }

// Match isolated blocks by position as well as text. The same characters
// elsewhere in the document can be legitimate, even on the same page.
function omitNoise(value: OcrTranscript, hidden: OcrNoise[]): OcrTranscript {
  const removed = new Set<number>()
  for (const word of value.words) {
    if (hidden.some(n => word.x === n.x && word.y === n.y && value.text.slice(word.from, word.to) === n.text))
      removed.add(word.from)
  }
  const output: OcrTranscript = { text: '', words: [] }
  let offset = 0, index = 0
  for (const block of value.text.split('\n\n')) {
    const end = offset + block.length
    const keep = !removed.has(offset)
    if (keep && output.text) output.text += '\n\n'
    const delta = output.text.length - offset
    if (keep) output.text += block
    while (index < value.words.length && value.words[index].from < end) {
      const word = value.words[index++]
      if (keep) output.words.push({ ...word, from: word.from + delta, to: word.to + delta })
    }
    offset = end + 2
  }
  return output
}

const transcript = (value: OcrTranscript) => ({ text: value.text, words: value.words, titles: imageTextTitles(value) })

export function reviewScan(source: OcrResult, restored: number[], preserveLines = false) {
  const raw = source.unfiltered
  const hidden = source.noise?.filter((_, i) => !restored.includes(i)) ?? []
  const result = restored.length && raw ? {
    ...omitNoise(raw, hidden), byRow: raw.byRow && omitNoise(raw.byRow, hidden),
  } : source
  const columns = transcript(preserveLines ? originalLines(result) : result)
  return {
    columns, rows: result.byRow && transcript(preserveLines ? originalLines(result.byRow) : result.byRow),
    table: imageTextTable(columns, columns.titles), cached: source.cached, preserveLines,
    hasWraps: result.words.some(w => w.breakBefore) || !!result.byRow?.words.some(w => w.breakBefore),
  }
}

export function changedCells(base?: ImageTextTable, table?: ImageTextTable) {
  if (!table || !base) return
  return table.rows.flatMap((cells, row) => cells.flatMap(({ text, keepBlank }, index) =>
    keepBlank || text !== base.rows[row][index].text ? [{ row, index, text, keepBlank }] : []))
}

export function loadRevision({ source, columns, rows, restored, cells, preserveLines }: OcrRevision) {
  const original = reviewScan(source, restored, preserveLines)
  const edits: OcrEdits = { columns, rows }
  if (original.table && cells?.length) {
    let table = original.table
    for (const cell of cells) {
      if (!table.rows[cell.row]?.[cell.index]) continue
      table = editImageTable(original.table, table, cell.row, cell.index, cell.text)
      if (cell.keepBlank) {
        table.rows[cell.row] = table.rows[cell.row].slice()
        table.rows[cell.row][cell.index] = { ...table.rows[cell.row][cell.index], keepBlank: true }
      }
    }
    edits.table = table
  }
  return { original, edits }
}

export function changeWrapping(source: OcrResult, restored: number[], before: ReturnType<typeof reviewScan>,
  edits: OcrEdits, preserveLines: boolean) {
  // A manually edited cell takes precedence over automatic layout.
  const result = loadRevision({ source, restored, preserveLines, regions: [],
    cells: changedCells(before.table, edits.table) })
  result.edits.columns = reflowDraft(before.columns, result.original.columns, edits.columns)
  if (before.rows && result.original.rows)
    result.edits.rows = reflowDraft(before.rows, result.original.rows, edits.rows)
  return result
}

// Case-sensitive, literal whole terms. Neither the search nor the replacement
// interprets syntax supplied in a personal dictionary.
export function correctionMatch(text: string, term: string) {
  if (!term) return -1
  const part = /[\p{L}\p{N}\p{M}_]/u
  for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + 1)) {
    const end = at + term.length
    if ((!at || !part.test(text[at - 1])) && (end === text.length || !part.test(text[end]))) return at
  }
  return -1
}
