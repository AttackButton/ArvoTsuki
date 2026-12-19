import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node as PMNode, type Schema } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { MediaOccurrence } from './media-actions'
import type { ImageTextLevel } from './image-text-headings'
import { imageTextCellLevels, type ImageTextCell, type ImageTextTable } from './image-text-table'
import { imageListBlocks } from './image-text-lists'
import { getListFormat, listMarkersByLevel } from './lists'
import { depthBefore } from './list-depth'
import { BULLET_STYLES, encodeListFormat, plainMarker } from '../shared/list-format'
import { imageReviewLines, imageTextLines, type ImageSpacing } from './image-text-lines'
import type { OcrListMode, OcrTableHighlight } from '../shared/ocr'
import { tableIndentAt } from './table-paste-width'
import { validTableSize } from '../shared/table'

export { imageTextLines } from './image-text-lines'
export interface ImageBullets {
  label: string
  listFormat: string | null
}

export function imageBulletModel(view: EditorView, { node, pos }: MediaOccurrence): ImageBullets {
  const { doc } = view.state
  const $image = doc.resolve(pos >= 0 && pos < doc.content.size && doc.nodeAt(pos) === node ? pos : 0)
  const format = getListFormat(view, $image)
  const level = listMarkersByLevel(view.state) ? depthBefore($image, $image.depth) : 0
  // Keep an explicit local model when moving to a new note. Ordinary lists
  // should keep following the library's preferences, including later changes.
  return {
    label: BULLET_STYLES[format.bullets[level % format.bullets.length]],
    listFormat: format === getListFormat(view, doc.resolve(0)) ? null : encodeListFormat(format),
  }
}

interface ImageListOptions {
  blankLine?: boolean
  lists?: OcrListMode
  bullets?: ImageBullets
}
export interface ImageTableOptions extends ImageListOptions {
  highlight?: OcrTableHighlight
}

// Translucent sRGB fills let the note's light or dark paper show through.
// These are ordinary cell colors supported by the table editor and codec.
const fills = ['#579beb', '#f29c3e', '#42bf89', '#aa77e8', '#e97797', '#36b6c9', '#ebc038', '#8393c2']
export function imageColumnFill(column: number) {
  return fills[column % fills.length] + '33'
}

export function imagePlainText(text: string, lists: OcrListMode, bullets?: ImageBullets, spacing?: ImageSpacing) {
  return imageReviewLines(text, spacing).map(({ line, marker, bullet, gapAfter }) => {
    const body = lists === 'remove' ? line.slice(marker?.prefix.length ?? 0) : line
    const prefix = bullets && bullet ? plainMarker(bullets.label) + ' ' : ''
    return prefix + body + (gapAfter ? '\n' : '')
  }).join('\n')
}

// The HTML format carries the grid. Text-only targets get the reviewed
// lines verbatim, including literal list prefixes and user-entered quotes.
export function imageTablePlainText(grid: ImageTextTable, lists: OcrListMode, bullets?: ImageBullets, blankLine = true) {
  return grid.rows.map(row => {
    const fields = Array<string>(grid.columns).fill('')
    for (const cell of row)
      fields[cell.column] = imagePlainText(cell.text, lists, bullets, { blankLine, paragraphStarts: cell.paragraphStarts })
    return fields.join('\t')
  }).join('\n')
}

function markedText(schema: Schema, text: string, level?: ImageTextLevel, color?: string) {
  const marks = level ? [
    schema.marks.bold.create(),
    schema.marks.textStyle.create({ fontSize: level === 1 ? '18pt' : '14pt' }),
  ] : []
  if (color) marks.push(schema.marks.highlight.create({ color }))
  return schema.text(text, marks)
}

// PDF page extraction preserves the original line breaks without image layout.
export function extractedParagraph(schema: Schema, text: string, levels?: ReadonlyMap<number, ImageTextLevel>, shade = false, column?: number) {
  const parts = []
  for (const [i, { line, color }] of imageTextLines(text, column).entries()) {
    if (i) parts.push(schema.nodes.hardBreak.create())
    if (line) parts.push(markedText(schema, line, levels?.get(i), shade && line.trim() ? color : undefined))
  }
  return schema.nodes.paragraph.create(null, parts)
}

export function extractedBlocks(schema: Schema, text: string, levels: ReadonlyMap<number, ImageTextLevel> | undefined,
  shade: boolean, { lists = 'literal', bullets, blankLine }: ImageListOptions = {}, cell?: ImageTextCell) {
  return imageListBlocks(schema, text, (value, i, color) =>
    markedText(schema, value, levels?.get(i), shade && value.trim() ? color : undefined),
    { lists, bullets, blankLine, column: cell?.column, paragraphStarts: cell?.paragraphStarts })
}

// Block content belongs beside the image's paragraph, within the original
// cell or list item if present. Never split a linked image or its caption.
export function insertBlocks(view: EditorView, pos: number, blocks: PMNode[]) {
  const { doc, tr } = view.state
  const image = doc.resolve(pos)
  if (!image.depth || !image.parent.isTextblock) return false
  const start = image.after()
  const parent = doc.resolve(start)
  const content = Fragment.from(blocks)
  if (!content.size || !parent.parent.canReplace(parent.index(), parent.index(), content)) return false
  closeHistory(tr).insert(start, content)
  view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(start + 1))).scrollIntoView())
  view.dispatch(closeHistory(view.state.tr))
  return true
}

// Keep the transcription in the image's paragraph, even in a list or table.
// Explicit marks keep links and surrounding formatting out of the transcription.
export function insertImageText(view: EditorView, { node, pos }: MediaOccurrence, text: string,
  levels?: ReadonlyMap<number, ImageTextLevel>, shade = false, lists: OcrListMode = 'literal', bullets?: ImageBullets, blankLine = true) {
  if (view.isDestroyed || !view.editable || node.type.name !== 'image' || !text.trim()) return false
  const { doc, schema } = view.state
  if (pos < 0 || pos >= doc.content.size || doc.nodeAt(pos) !== node) return false
  const blocks = extractedBlocks(schema, text, levels, shade, { lists, bullets, blankLine })
  if (blocks.length !== 1 || blocks[0].type !== schema.nodes.paragraph) return insertBlocks(view, pos, blocks)
  const after = doc.resolve(pos + node.nodeSize)
  const newline = schema.nodes.hardBreak.create()
  const parts = [newline, ...blocks[0].content.content]
  const separate = after.nodeAfter && after.nodeAfter.type !== newline.type
  if (separate) parts.push(newline)
  const content = Fragment.from(parts)
  if (!after.parent.canReplace(after.index(), after.index(), content)) return false
  const tr = closeHistory(view.state.tr).insert(after.pos, content)
  const end = after.pos + content.size - (separate ? newline.nodeSize : 0)
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView())
  view.dispatch(closeHistory(view.state.tr))
  return true
}

export function imageTableNode(schema: Schema, grid: ImageTextTable, emphasize: boolean, shade: boolean,
  { highlight = 'text', ...options }: ImageTableOptions = {}) {
  const { table, tableRow, tableCell } = schema.nodes
  return table.create(null, grid.rows.map(row => tableRow.create(null, row.map(cell => {
    const backgroundColor = shade && highlight !== 'text' ? imageColumnFill(cell.column) : null
    const blocks = extractedBlocks(schema, cell.text, emphasize ? imageTextCellLevels(cell) : undefined,
      shade && highlight !== 'cell', options, cell)
    return tableCell.create({ colspan: cell.span, backgroundColor }, blocks)
  }))))
}

export function insertImageTable(view: EditorView, { node, pos }: MediaOccurrence, grid: ImageTextTable,
  emphasize: boolean, shade: boolean, options?: ImageTableOptions) {
  if (view.isDestroyed || !view.editable || node.type.name !== 'image' || !validTableSize(grid.rows.length, grid.columns) ||
      !grid.rows.some(row => row.some(cell => cell.text.trim()))) return false
  const { doc, schema } = view.state
  if (pos < 0 || pos >= doc.content.size || doc.nodeAt(pos) !== node) return false
  const table = imageTableNode(schema, grid, emphasize, shade, options)
  return insertBlocks(view, pos, [table.type.create({ tableIndent: tableIndentAt(doc.resolve(pos)) }, table.content)])
}
