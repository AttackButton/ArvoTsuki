import { t } from '../i18n'
import type { Node as PMNode } from '@tiptap/pm/model'
import { decodeListFormat, STANDARD_LIST_FORMAT } from '../shared/list-format'
import { TABLE_LIMITS, validTableSize } from '../shared/table'
import { MAX_INDENT_LEVEL } from './list-depth'
import { effectiveMarker } from './lists'
import { renderOutline, type OutlineRow } from './moved-outline-blocks'
import { blankLine, type OutlineLine } from './outline-movement'

export interface OutlineTableOptions {
  orientation: 'columns' | 'rows'
  distribution: 'group' | 'items'
  header: boolean
  titleMarkers: boolean
  markers: boolean
  hierarchy: boolean
}

export const defaultOutlineTableOptions: OutlineTableOptions = {
  orientation: 'columns', distribution: 'group', header: true, titleMarkers: false, markers: true, hierarchy: true,
}

interface Block {
  title: OutlineLine
  body: OutlineLine[]
  items: OutlineLine[][]
}

export interface OutlineTableContent {
  lines: OutlineLine[]
  blocks: Block[]
  defaults: string
  byLevel: boolean
  currentBranch: boolean
  pickedBranches: boolean
  flat: boolean
  lineCount: number
  blockCount: number
  itemCount: number
}

export function tableSeparator(line: OutlineLine) {
  // Clearing a list marker can leave an empty paragraph in an indentation
  // wrapper. Keep real markers, tasks, objects and parents with children.
  return !line.quotes.length && (line.node.type.name === 'paragraph' ||
    line.node.type.name === 'unmarkedItem' && line.node.childCount === 1) && blankLine(line)
}

// The caret can be anywhere in a note. Read only as far as the next
// title at the same or a shallower text column, using the grid's rule
// for empty paragraphs between items.
export function tableBranchEnd(lines: OutlineLine[], first: number, extend: () => void, limit = Infinity) {
  let last = first
  for (let i = first + 1; i < limit; i++) {
    if (i === lines.length) extend()
    const line = lines[i]
    if (!line) break
    if (tableSeparator(line)) continue
    // Tables carry their margin separately. A nested one must be included
    // in the scope check so we can reject it instead of converting a prefix.
    if (line.level + Number(line.node.attrs.tableIndent ?? 0) <= lines[first].level) break
    last = i
  }
  return last
}

// Compare the text columns, including the first step supplied by a list.
// A plain caption followed by bullets and a hierarchy made only of indented
// paragraphs therefore have the same shape. A partial first branch is valid.
function branches(lines: OutlineLine[], trimSeparators: boolean, titles?: ReadonlySet<OutlineLine>) {
  const groups: OutlineLine[][] = []
  for (const line of lines) {
    const previous = groups.at(-1)
    if (tableSeparator(line)) {
      // Keep spacing within a body, but not between a title and the first
      // item, which will already be separated by a table border.
      if (previous && (!trimSeparators || previous.length > 1)) previous.push(line)
    } else if (previous && !titles?.has(line) && line.level > previous[0].level) previous.push(line)
    else {
      if (previous && trimSeparators)
        while (tableSeparator(previous.at(-1)!)) previous.pop()
      groups.push([line])
    }
  }
  return groups
}

export function analyzeTableLines(selected: OutlineLine[], defaults: string, byLevel: boolean, currentBranch: boolean,
  titles?: ReadonlySet<OutlineLine>): OutlineTableContent {
  const from = selected.findIndex(line => !tableSeparator(line))
  const end = selected.findLastIndex(line => !tableSeparator(line))
  const lines = selected.slice(Math.max(0, from), end + 1)
  const flat = lines.every(line => tableSeparator(line) || line.level === lines[0].level)
  const groups = flat && lines.length ? [lines] : branches(lines, true, titles)
  const blocks = groups.map(([title, ...body]) => ({
    title, body, items: flat ? body.map(line => [line]) : branches(body, false),
  }))
  return {
    defaults, byLevel, currentBranch, pickedBranches: !flat && (titles?.size ?? 0) > 1,
    flat, lines, blocks, lineCount: lines.length,
    blockCount: blocks.length,
    itemCount: flat ? lines.length : blocks.reduce((sum, block) => sum + block.items.length, 0),
  }
}

// Removing bullets must not erase a task or its completion state. Converting
// mixed list items to standalone tasks retains their interactive checkboxes.
function withoutMarker(row: OutlineRow) {
  const { node } = row
  const nodes = node.type.schema.nodes
  if (typeof node.attrs.taskChecked === 'boolean') {
    row.node = nodes.taskItem.create({ ...node.attrs, checked: node.attrs.taskChecked }, node.content)
    row.list = nodes.taskList.create(null, row.node)
  } else if (node.type.name === 'listItem') {
    row.node = node.child(row.headCount - 1)
    row.base = row.level - Number(row.node.attrs.indent ?? 0)
    row.headCount = 0
    row.list = null
    row.listPos = -1
  }
}

function cellContent(lines: OutlineLine[], source: OutlineTableContent, options: OutlineTableOptions, isTitle: boolean) {
  const keepMarkers = isTitle ? options.titleMarkers : options.markers
  const rows = lines.map((line): OutlineRow => {
    const row = { ...line, children: [], offset: 0 }
    if (row.list && !keepMarkers) withoutMarker(row)
    return row
  })
  const margin = (row: OutlineRow) => row.level - Number(!!row.list)
  const common = rows.reduce((min, row, i) => tableSeparator(lines[i]) ? min : Math.min(min, margin(row)), Infinity)
  const owners = new Map<OutlineLine, OutlineRow | null>()
  const roots: OutlineRow[] = []
  for (const [index, row] of rows.entries()) {
    const line = lines[index]
    const parent = options.hierarchy && line.owner ? owners.get(line.owner) ?? null : null
    row.parent = parent
    owners.set(line, row.headCount ? row : parent)
    const siblings = parent ? parent.children : roots
    const previous = siblings.at(-1)
    // Non-contiguous picks from an ordered list must keep their own numbers.
    if (row.list?.type.name === 'orderedList' && previous?.list === row.list)
      row.listPos = previous.index + 1 === row.index ? previous.listPos : -row.pos - 1
    // Remove the shared margin once, without charging a list twice for
    // the marker column. Freeze the visible marker when it changes level.
    row.shift = options.hierarchy ? -Math.min(margin(row), common) : -margin(row)
    if (row.list && row.shift && source.byLevel && !row.node.attrs.markerStyle) {
      const format = decodeListFormat(row.model ?? source.defaults) ?? STANDARD_LIST_FORMAT
      const marker = effectiveMarker(row.list, row.node, margin(row), format)
      if (marker)
        row.node = row.node.type.create({ ...row.node.attrs, markerStyle: marker.style }, row.node.content, row.node.marks)
    }
    siblings.push(row)
  }
  return renderOutline(roots, 0, null, source.defaults)
}

interface OutlineTablePreview {
  table?: PMNode
  error?: string
  rows: number
  columns: number
}

export function previewOutlineTable(source: OutlineTableContent, options: OutlineTableOptions): OutlineTablePreview {
  const { lines, blocks, flat, blockCount } = source
  if (!lines.length) return { rows: 0, columns: 0, error: t('Selecione linhas com conteúdo para criar a tabela.') }
  const grouped = !flat && options.distribution === 'group'
  const fields = grouped ? 2 : 1 + blocks.reduce((max, block) => Math.max(max, block.items.length), 0)
  const horizontal = options.orientation === 'rows'
  const rows = horizontal ? blockCount : fields
  const columns = horizontal ? fields : blockCount
  if (!validTableSize(rows, columns)) {
    const { rows: maxRows, columns: maxColumns, cells } = TABLE_LIMITS
    return { rows, columns, error: t('A tabela pode ter até {0} linhas, {1} colunas e {2} células. Altere a disposição ou reduza a seleção.', maxRows, maxColumns, cells) }
  }
  const nodes = lines[0].node.type.schema.nodes
  function cell(block: Block, field: number) {
    // A block title remains a title in an ordinary cell. A flat selection
    // only has a title when the user promotes its first line to a header.
    const isTitle = field === 0 && (!flat || options.header)
    const type = options.header && !field ? nodes.tableHeader : nodes.tableCell
    const content = !field ? [block.title] : grouped ? block.body : block.items[field - 1]
    return content?.length ? type.createChecked(null, cellContent(content, source, options, isTitle)) : type.createAndFill()!
  }
  const grid = Array.from({ length: rows }, (_, r) => nodes.tableRow.createChecked(null,
    Array.from({ length: columns }, (_, c) => horizontal ? cell(blocks[r], c) : cell(blocks[c], r))))
  // A surviving list parent already positions the table. Keep only the
  // local indentation of the title, including for plain indented paragraphs.
  const tableIndent = source.currentBranch
    ? Math.max(0, Math.min(MAX_INDENT_LEVEL, lines[0].level - lines[0].base)) : 0
  const table = nodes.table.createChecked({ tableIndent }, grid)
  return { rows, columns, table }
}
