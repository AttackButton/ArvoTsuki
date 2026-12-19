import { CellSelection } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { TABLE_LIMITS } from '../shared/table'
import { resetTableSize, sizeAxes } from './table-batch'
import { tableAxisIndex } from './table-cell-drag'
import { minimumColumnWidth } from './table-display-widths'
import { sequence, tableArea, tablePick } from './table-ranges'
import { tableAt, type TableAxis, type TableReference } from './table-structure'

/** Read the same logical columns and rows used by the drag handles. A
 * merged cell's bounding box would give the sum of several measurements. */
export function tableSizeActions(view: EditorView, ref: TableReference, pointer?: { x: number; y: number }) {
  if (view.isDestroyed || !view.editable || !tableAt(view.state, ref)) return
  const { state } = view
  const area = tableArea(state, ref)
  const { table, map, tablePos } = area
  const wrapper = view.nodeDOM(tablePos)
  const grid = wrapper instanceof HTMLElement ? wrapper.querySelector('table') : null
  const columns = grid?.querySelector('colgroup')?.children
  const zoom = grid?.currentCSSZoom || 1
  const offset = map.map[ref.row * map.width + ref.column]
  const rect = map.findCell(offset)
  const pick = tablePick.getState(state)
  const selected = state.selection instanceof CellSelection && (area.cells.size > 1 || pick?.tablePos === tablePos)
  const available = () => !view.isDestroyed && view.editable && view.state.doc === state.doc

  function width(index: number) {
    // Keep the saved width when the view temporarily compresses an indented
    // table. Automatic columns have no stored width, so measure at note zoom.
    const pos = map.map[index]
    const stored = table.nodeAt(pos)!.attrs.colwidth?.[index - map.colCount(pos)]
    return Number(stored) || Math.round((columns?.[index]?.getBoundingClientRect().width ?? 0) / zoom)
  }

  function match(axis: TableAxis) {
    const row = axis === 'row'
    const count = row ? map.height : map.width
    if (count < 2) return
    let index = ref[axis]
    if (pointer && grid && (row ? rect.bottom - rect.top : rect.right - rect.left) > 1) {
      const hit = tableAxisIndex(grid, axis, row ? pointer.y : pointer.x)
      if (hit >= (row ? rect.top : rect.left) && hit < (row ? rect.bottom : rect.right)) index = hit
    }
    const tracks = area.axes[axis]
    // A mixed pick can include this cell solely via the opposite axis.
    // Never broaden such a pick to the whole table.
    if (selected && !tracks.includes(index) || area.mixed && tracks.length < 2) return
    const partial = selected && tracks.length > 1 && tracks.length < count
    const measured = row
      ? Math.round((grid?.rows[index]?.getBoundingClientRect().height ?? 0) / zoom) || Number(table.child(index).attrs.rowHeight)
      : width(index)
    if (!measured) return
    const value = Math.min(TABLE_LIMITS.maxSize, Math.max(row ? 20 : minimumColumnWidth, measured))
    function apply() {
      if (!available()) return
      const axes = { ...area.axes, [axis]: partial ? tracks : sequence(count) }
      // Replacing an imported total width with explicit sizes must not
      // redistribute the space occupied by columns outside the selection.
      const original = !row && partial && table.attrs.tableWidth
        ? sequence(count).map(i => Math.min(TABLE_LIMITS.maxSize, width(i))) : undefined
      sizeAxes(view, { ...area, axes }, axis, value, original)
    }
    return { index, value, partial, apply }
  }

  function reset() {
    if (!available()) return
    resetTableSize(view, area)
    // Automatic columns retain a temporary floor after text is deleted.
    // Let the browser measure the current content again, even on an
    // already automatic table where no document step was needed.
    for (const col of Array.from(columns ?? [])) {
      if (col instanceof HTMLElement) col.style.removeProperty('--column-floor')
    }
  }
  return { column: match('column'), row: match('row'), reset }
}
