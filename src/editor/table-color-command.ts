import type { Command } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { isInTable, selectedRect } from '@tiptap/pm/tables'
import { pickedTableArea, sequence } from './table-ranges'
import { isTableColorPalette, tableColorPatterns, type TableColorPalette, type TableColorPattern } from '../shared/table-colors'

export function colorTable(pattern: TableColorPattern, palette: TableColorPalette | null): Command {
  return ({ state, tr, dispatch }) => {
    if (!isInTable(state) || !tableColorPatterns.includes(pattern) || (palette !== null && !isTableColorPalette(palette))) return false
    if (!dispatch) return true
    const rect = selectedRect(state)
    const { map, table, tableStart } = rect
    const selected = pickedTableArea(state)
    const rows = pattern === 'rows' || pattern === 'cells'
      ? (pattern === 'rows' ? selected?.axes.row : selected?.rows) ?? sequence(rect.bottom - rect.top, rect.top)
      : sequence(pattern === 'header' ? 1 : map.height)
    const columns = pattern === 'columns' || pattern === 'cells'
      ? (pattern === 'columns' ? selected?.axes.column : selected?.columns) ?? sequence(rect.right - rect.left, rect.left)
      : sequence(map.width)
    const primary = palette?.primary.toLowerCase() ?? null
    const secondary = palette?.secondary.toLowerCase() ?? null
    const alternateRows = pattern === 'alternateRows' || pattern === 'checkerboard'
    const alternateColumns = pattern === 'alternateColumns' || pattern === 'checkerboard'
    const seen = new Set<number>()
    const initialSteps = tr.steps.length
    for (const row of rows) {
      for (const col of columns) {
        // A spanning cell belongs to every row and column it covers. For a
        // whole-table pattern its upper-left slot determines its single fill.
        const pos = map.map[row * map.width + col]
        if (seen.has(pos) || (pattern === 'cells' && selected && !selected.cells.has(pos))) continue
        seen.add(pos)
        const alternate = (alternateRows ? row : 0) + (alternateColumns ? col : 0)
        const color = alternate % 2 ? secondary : primary
        if (table.nodeAt(pos)?.attrs.backgroundColor === color) continue
        tr.setNodeAttribute(tableStart + pos, 'backgroundColor', color)
      }
    }
    if (tr.steps.length > initialSteps) closeHistory(tr)
    return true
  }
}
