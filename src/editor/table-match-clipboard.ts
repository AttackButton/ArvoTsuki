import { t } from '../i18n'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { CellSelection } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { TABLE_LIMITS, validTableSize } from '../shared/table'
import { emptyCell } from './copy-cell'
import { plainTable } from './copy-table'
import { cellBlocksClipboard } from './outline-clipboard'
import type { TableMatches } from './table-matches'
import { writeEditorClipboard } from './write-editor-clipboard'

export type MatchFormat = 'table' | 'column' | 'row' | 'text'

// Each source row starts a new output row, even across tables whose
// matching cells have the same row index. Each merged cell is one hit.
function matchRows(matches: TableMatches[]) {
  const rows: PMNode[][] = []
  for (const { hits } of matches) {
    let previous = -1
    for (const { row, cell } of hits) {
      if (row !== previous) rows.push([])
      rows.at(-1)!.push(cell)
      previous = row
    }
  }
  return rows
}

export function matchDimensions(matches: TableMatches[], format: MatchFormat) {
  if (format === 'table') {
    const rows = matchRows(matches)
    return { rows: rows.length, columns: rows.reduce((width, row) => Math.max(width, row.length), 0) }
  }
  const count = matches.reduce((sum, { hits }) => sum + hits.length, 0)
  return format === 'row' ? { rows: 1, columns: count } : { rows: count, columns: 1 }
}

function axisRows(cells: PMNode[], axis: 'column' | 'row') {
  return axis === 'column' ? cells.map(cell => [cell]) : [cells]
}

function buildGrid(rows: PMNode[][], width: number) {
  const { table, tableRow, tableCell } = rows[0][0].type.schema.nodes
  return table.create(null, rows.map(row => {
    const cells = row.map(cell => cell.type.create({ ...cell.attrs, rowspan: 1, colspan: 1, colwidth: null }, cell.content))
    while (cells.length < width) cells.push(tableCell.createAndFill()!)
    return tableRow.create(null, cells)
  }))
}

function gridDOM(view: EditorView, table: PMNode) {
  return view.serializeForClipboard(new Slice(Fragment.from(table), 0, 0)).dom
}

export function copyTableMatches(view: EditorView, matches: TableMatches[], format: MatchFormat): boolean {
  if (view.isDestroyed || !matches.length || matches.some(({ table, tablePos }) =>
    tablePos > view.state.doc.content.size || view.state.doc.nodeAt(tablePos) !== table)) return false
  const doc = view.dom.ownerDocument
  if (format === 'text') {
    const cells = matches.flatMap(({ hits, tablePos }) =>
      hits.map(({ cell, offset }) => ({ cell, start: tablePos + offset + 2 })))
    if (!cells.length) return false
    // A marker-only selection in the editor must not filter list prefixes.
    const selection = CellSelection.create(view.state.doc, cells[0].start - 1)
    const { html, text } = cellBlocksClipboard(view, selection, cells)
    return writeEditorClipboard(doc, html, text)
  }
  const { rows, columns } = matchDimensions(matches, format)
  if (!validTableSize(rows, columns)) return false
  const grid = buildGrid(format === 'table' ? matchRows(matches) :
    axisRows(matches.flatMap(({ hits }) => hits.map(hit => hit.cell)), format), columns)
  const dom = gridDOM(view, grid)
  dom.querySelector('table')!.dataset.notariumMatches = 'true'
  return writeEditorClipboard(doc, dom.innerHTML, plainTable(grid))
}

export function pasteTableAxis(view: EditorView, table: PMNode, axis: 'column' | 'row', event: ClipboardEvent) {
  if (view.isDestroyed || !view.editable || view.state.selection.$from.parent.type.spec.code) return false
  const cells = table.content.content.flatMap(row => row.content.content).filter(cell => !emptyCell(cell))
  if (!cells.length) return false
  if (axis === 'column' && cells.length > TABLE_LIMITS.rows)
    throw Error(t('Uma coluna pode ter até {0} células.', TABLE_LIMITS.rows))
  if (axis === 'row' && cells.length > TABLE_LIMITS.columns)
    throw Error(t('Uma linha pode ter até {0} células.', TABLE_LIMITS.columns))
  const grid = buildGrid(axisRows(cells, axis), axis === 'column' ? 1 : cells.length)
  // The editor handles the insertion point, grid expansion and undo just
  // like a native table paste, without rewriting the system clipboard.
  return view.pasteHTML(gridDOM(view, grid).innerHTML, event)
}
