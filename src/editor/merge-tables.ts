import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'
import { rowIsHeader, TableMap } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { TABLE_LIMITS, validTableSize } from '../shared/table'
import { selectedTablePositions } from './table-group-selection'
import { dispatchTableInsertion, removeTableAt, selectInsertedCell } from './table-structure'

export type MergeDirection = 'vertical' | 'horizontal'

export function mergedTableSize(tables: readonly PMNode[], direction: MergeDirection) {
  let rows = 0, columns = 0
  for (const table of tables) {
    if (table.type.spec.tableRole !== 'table') return { rows: 0, columns: 0 }
    const map = TableMap.get(table)
    if (map.problems?.some(problem => problem.type !== 'colwidth mismatch')) return { rows: 0, columns: 0 }
    rows = direction === 'vertical' ? rows + map.height : Math.max(rows, map.height)
    columns = direction === 'horizontal' ? columns + map.width : Math.max(columns, map.width)
  }
  return { rows, columns }
}

export function mergeTables(tables: readonly PMNode[], direction: MergeDirection): PMNode | null {
  if (tables.length < 2 || tables.some(table => table.type !== tables[0].type)) return null
  const { rows, columns } = mergedTableSize(tables, direction)
  if (!validTableSize(rows, columns)) return null
  const first = tables[0]
  const { tableCell, tableHeader, tableRow } = first.type.schema.nodes
  const vertical = direction === 'vertical'
  const widths = Array<number>(columns).fill(0)
  // A slot covered by a span (null) already has a cell. Only unoccupied
  // slots (undefined) need padding when the input sizes differ.
  const grid = Array.from({ length: rows }, () => ({
    height: 0, header: false, cells: Array<PMNode | null | undefined>(columns).fill(undefined),
  }))
  let top = 0, left = 0, total = 0
  for (const table of tables) {
    const map = TableMap.get(table)
    const seen = new Set<number>()
    for (let r = 0; r < map.height; r++) {
      const row = grid[top + r]
      row.height = Math.max(row.height, table.child(r).attrs.rowHeight ?? 0)
      if (vertical && map.width < columns) row.header = rowIsHeader(map, table, r)
      for (let c = 0; c < map.width; c++) {
        const pos = map.map[r * map.width + c]
        if (seen.has(pos)) {
          row.cells[left + c] = null
          continue
        }
        seen.add(pos)
        const cell = table.nodeAt(pos)!
        row.cells[left + c] = cell
        for (const [i, width] of (cell.attrs.colwidth ?? []).entries()) {
          const column = left + c + i
          widths[column] = Math.max(widths[column], width)
        }
      }
    }
    if (vertical) {
      top += map.height
      if (map.width === columns) total = Math.max(total, table.attrs.tableWidth ?? 0)
    } else {
      left += map.width
      total += table.attrs.tableWidth ?? 0
    }
  }
  // A partial total would squeeze the automatic columns in a wider table.
  if (!vertical && tables.some(table => !table.attrs.tableWidth)) total = 0
  const tableWidth = total && total <= TABLE_LIMITS.maxSize ? total : null
  const content = grid.map(({ cells, height, header }) => {
    const row = cells.flatMap((cell, column) => {
      if (cell === null) return []
      const sizes = widths.slice(column, column + (cell?.attrs.colspan ?? 1))
      const colwidth = sizes.some(Boolean) ? sizes : null
      if (!cell) return (header ? tableHeader : tableCell).createAndFill({ colwidth })!
      return cell.type.create({ ...cell.attrs, colwidth }, cell.content, cell.marks)
    })
    return tableRow.create({ rowHeight: height || null }, row)
  })
  const result = first.type.create({ ...first.attrs, tableWidth }, content, first.marks)
  return TableMap.get(result).problems ? null : result
}

export function mergeTableTransaction(state: EditorState, direction: MergeDirection) {
  const positions = selectedTablePositions(state.selection)
  const result = mergeTables(positions.map(pos => state.doc.nodeAt(pos)!), direction)
  if (!result) return
  const [first, ...rest] = positions
  const tr = state.tr
  // Only the removals follow document order. Work backwards so each source
  // keeps its original position, even when the destination comes last.
  for (const pos of rest.sort((a, b) => b - a)) {
    if (!removeTableAt(tr, pos)) return
  }
  const tablePos = tr.mapping.map(first)
  tr.replaceWith(tablePos, tablePos + state.doc.nodeAt(first)!.nodeSize, result)
  const cellPos = selectInsertedCell(tr, { tablePos, row: 0, column: 0 })
  return { tr, cellPos }
}

export function mergeSelectedTables(view: EditorView, state: EditorState, direction: MergeDirection) {
  if (view.isDestroyed || !view.editable || state.doc !== view.state.doc || !state.selection.eq(view.state.selection)) return false
  const edit = mergeTableTransaction(view.state, direction)
  return !!edit && dispatchTableInsertion(view, edit.tr, edit.cellPos)
}
