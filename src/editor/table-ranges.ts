import { PluginKey, Selection, type EditorState } from '@tiptap/pm/state'
import { CellSelection, findTable, TableMap } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { currentTable, wholeTableSelected } from './selected-table'
import { focusSelection } from './selection-focus'
import { selectedTablePositions, TableGroupSelection } from './table-group-selection'
import type { TableAxis, TableReference } from './table-structure'

// Keep the original CellSelection independent of the tracks covering it.
// Grid slots survive edits that change the document offsets of later cells.
type Corners = { anchor: number; head: number }
export type Tracks = { row: number[]; column: number[]; rectangle?: Corners; slots?: number[] }
type AxisPick = { tablePos: number; axis: TableAxis } & Tracks
// The last active axis determines how a modified click inside a cell behaves.
export type Picked = { tablePos: number; axis: 'table' } | (AxisPick & { inverseOf?: Corners & { pick?: AxisPick } })
export const tablePick = new PluginKey<Picked | null>('tablePick')
// Each drag or pair of clicks should result in one reversible selection.
export const tableSelectionGesture = 'folioTableSelectionGesture'
export function sequence(length: number, start = 0) {
  return Array.from({length}, (_, index) => start + index)
}

export type TableTool = 'insert' | 'select' | 'size' | 'copy' | 'edit' | 'sort' | 'divide' | 'split' | 'delete' | 'regular' | 'appearance'
export interface TableRequest {
  tool: TableTool
  reference: TableReference
  axis?: TableAxis
}

export function requestTableTool(view: EditorView, request: TableRequest) {
  view.dom.dispatchEvent(new CustomEvent<TableRequest>('table-operation', { detail: request }))
}

export function clickedCell(view: EditorView, element: Element): TableReference | undefined {
  const cell = element.closest('td,th')
  if (!cell || !view.dom.contains(cell)) return
  const inside = view.posAtDOM(cell, 0)
  const table = findTable(view.state.doc.resolve(inside))
  if (!table) return
  const area = TableMap.get(table.node).findCell(inside - table.pos - 2)
  return { tablePos: table.pos, row: area.top, column: area.left }
}

function nativeTracks(state: EditorState, tablePos: number): Tracks | null {
  const sel = state.selection
  if (!(sel instanceof CellSelection) || currentTable(state)?.pos !== tablePos) return null
  const map = TableMap.get(state.doc.nodeAt(tablePos)!)
  const anchor = sel.$anchorCell.pos - tablePos - 1, head = sel.$headCell.pos - tablePos - 1
  const row = sel.isRowSelection(), column = sel.isColSelection()
  if (!row && !column)
    return { row: [], column: [], rectangle: { anchor: map.map.indexOf(anchor), head: map.map.indexOf(head) } }
  const rect = map.rectBetween(anchor, head)
  return {
    row: row ? sequence(rect.bottom - rect.top, rect.top) : [],
    column: column ? sequence(rect.right - rect.left, rect.left) : [],
  }
}

export function selectedAxis(state: EditorState, tablePos: number, axis: TableAxis) {
  const pick = tablePick.getState(state)
  const tracks = pick?.tablePos === tablePos && pick.axis !== 'table' ? pick : nativeTracks(state, tablePos)
  return tracks?.[axis].length ? tracks[axis] : undefined
}

export function deletionShortcutTarget(state: EditorState, ref: TableReference, axis: TableAxis) {
  const sel = state.selection
  if (!(sel instanceof CellSelection)) return ref
  const pick = tablePick.getState(state)
  if (pick?.axis === 'table') return
  const selected = selectedAxis(state, ref.tablePos, axis)
  // A mixed selection can have its native head outside the selected tracks.
  if (selected) return selected.includes(ref[axis]) ? ref : { ...ref, [axis]: selected[0] }
  // Only a single cell has an unambiguous target without a full row or column.
  if (!pick && sel.$anchorCell.pos === sel.$headCell.pos) return ref
}

/** A keyboard or Shift selection is native until a margin gesture extends it. */
export function selectionTracks(state: EditorState, tablePos: number): Tracks | null {
  const pick = tablePick.getState(state)
  if (pick) return pick.tablePos === tablePos && pick.axis !== 'table' ? pick : null
  const tracks = nativeTracks(state, tablePos)
  // A selection spanning both dimensions represents the table as an object.
  return tracks?.row.length && tracks.column.length ? null : tracks
}

function sortedIndices(ids: number[]) {
  return [...new Set(ids)].sort((a, b) => a - b)
}

export function tableArea(state: EditorState, ref: TableReference) {
  const { tablePos, row, column } = ref
  const table = state.doc.nodeAt(tablePos)!
  const map = TableMap.get(table)
  const pick = tablePick.getState(state)
  const cells = new Set<number>()
  let rows: number[], columns: number[]
  let mixed: Tracks | undefined
  if (pick?.tablePos === tablePos && pick.axis !== 'table') {
    // Only the explicitly chosen tracks participate in resizing.
    rows = pick.column.length ? sequence(map.height) : pick.row
    columns = pick.row.length ? sequence(map.width) : pick.column
    if (pick.row.length && pick.column.length) mixed = pick
    for (const r of pick.row) for (const c of columns) cells.add(map.map[r * map.width + c])
    for (const c of pick.column) for (const r of rows) cells.add(map.map[r * map.width + c])
    if (pick.rectangle) {
      const { anchor, head } = pick.rectangle
      const rect = map.rectBetween(map.map[anchor], map.map[head])
      for (const pos of map.cellsInRect(rect)) cells.add(pos)
      // Project only the occupied rows and columns when copying. Their
      // Cartesian product also includes gaps that must stay unselected.
      if (!pick.column.length) rows = sortedIndices([...rows, ...sequence(rect.bottom - rect.top, rect.top)])
      if (!pick.row.length) columns = sortedIndices([...columns, ...sequence(rect.right - rect.left, rect.left)])
      mixed = pick
    }
    if (pick.slots?.length) {
      for (const slot of pick.slots) cells.add(map.map[slot])
      const occupiedRows = new Set<number>(), occupiedColumns = new Set<number>()
      map.map.forEach((pos, slot) => {
        if (!cells.has(pos)) return
        occupiedRows.add(Math.floor(slot / map.width))
        occupiedColumns.add(slot % map.width)
      })
      rows = [...occupiedRows]
      columns = sortedIndices([...occupiedColumns])
      mixed = pick
    }
  } else {
    const sel = state.selection
    const rect = sel instanceof CellSelection && currentTable(state)?.pos === tablePos
      ? map.rectBetween(sel.$anchorCell.pos - tablePos - 1, sel.$headCell.pos - tablePos - 1)
      : map.findCell(map.map[row * map.width + column])
    rows = sequence(rect.bottom - rect.top, rect.top)
    columns = sequence(rect.right - rect.left, rect.left)
    // Match ProseMirror's highlight. A span entering from above or the
    // left can intersect the rectangle without its cell being selected.
    for (const pos of map.cellsInRect(rect)) cells.add(pos)
  }
  return { table, tablePos, map, rows, columns, cells, axes: mixed ?? { row: rows, column: columns }, mixed: !!mixed }
}

/** Invert actual highlighted cells, including merged cells, within this table.
 * Keep full tracks available for subsequent margin clicks and store just the
 * remaining irregular part as grid slots, independent of text offsets. */
export function invertTableSelection(view: EditorView): boolean {
  if (view.isDestroyed || !view.editable) return false
  const { state } = view
  const { selection } = state
  if (!(selection instanceof CellSelection)) return false
  const tablePos = selection.$headCell.before(-1)
  const { map, cells } = tableArea(state, { tablePos, row: 0, column: 0 })
  const pick = tablePick.getState(state)
  const previous = pick?.axis === 'table' ? undefined : pick ?? undefined
  const tr = state.tr.setMeta(tableSelectionGesture, {}).setMeta('preserveReadingPosition', true)
  const at = (slot: number) => tablePos + 1 + map.map[slot]
  const first = map.map.findIndex(pos => !cells.has(pos))
  if (first < 0) {
    tr.setSelection(Selection.near(tr.doc.resolve(selection.$headCell.pos + 1))).setMeta(tablePick, null)
  } else if (previous?.inverseOf) {
    // Inverting again restores the original direction and axis gestures.
    const source = previous.inverseOf
    tr.setSelection(CellSelection.create(tr.doc, at(source.anchor), at(source.head)))
      .setMeta(tablePick, source.pick ? { ...source.pick, tablePos } : null)
  } else {
    const row = sequence(map.height).filter(r => {
      const start = r * map.width
      return map.map.slice(start, start + map.width).every(pos => !cells.has(pos))
    })
    const column = sequence(map.width).filter(c => {
      for (let i = c; i < map.map.length; i += map.width) if (cells.has(map.map[i])) return false
      return true
    })
    const covered = new Set<number>()
    const rest = new Map<number, number>()
    map.map.forEach((pos, i) => {
      if (cells.has(pos)) return
      if (row.includes(Math.floor(i / map.width)) || column.includes(i % map.width)) covered.add(pos)
      else if (!rest.has(pos)) rest.set(pos, i)
    })
    for (const pos of covered) rest.delete(pos)
    const slot = (pos: number) => map.map.indexOf(pos - tablePos - 1)
    const inverseOf = { anchor: slot(selection.$anchorCell.pos), head: slot(selection.$headCell.pos), pick: previous }
    const axis = row.length && !column.length ? 'row' : column.length && !row.length ? 'column' : previous?.axis ?? 'row'
    tr.setSelection(CellSelection.create(tr.doc, at(first))).setMeta(tablePick, {
      tablePos, axis, row, column, slots: rest.size ? [...rest.values()] : undefined, inverseOf,
    } satisfies Picked)
  }
  view.dispatch(tr)
  view.focus()
  return true
}

export function selectTableObject(view: EditorView, tablePos: number, toggle = false) {
  const state = view.state
  if (toggle) {
    const previous = wholeTableSelected(state) ? [currentTable(state)!.pos] : selectedTablePositions(state.selection)
    const positions = previous.includes(tablePos) ? previous.filter(pos => pos !== tablePos) : [...previous, tablePos]
    if (!positions.length) {
      view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(tablePos + 1))).setMeta(tableSelectionGesture, {}))
      view.focus()
      return
    }
    if (positions.length > 1) {
      const selection = TableGroupSelection.create(state.doc, positions)
      if (selection) view.dispatch(state.tr.setSelection(selection))
      view.focus()
      return
    }
    tablePos = positions[0]
  }
  const table = state.doc.nodeAt(tablePos)
  if (table?.type.spec.tableRole !== 'table') return
  const { map } = TableMap.get(table)
  const start = tablePos + 1
  view.dispatch(view.state.tr.setSelection(CellSelection.create(view.state.doc, start + map[0], start + map.at(-1)!))
    .setMeta(tablePick, { axis: 'table', tablePos }))
  view.focus()
}

export function pickAxis(view: EditorView, ref: TableReference, axis: TableAxis, ids: number[], other: number[] = [],
  gesture?: object, base?: Tracks) {
  const { rectangle, slots } = base ?? {}
  const { tablePos } = ref
  const map = TableMap.get(view.state.doc.nodeAt(tablePos)!)
  const indices = sortedIndices(ids)
  const row = axis === 'row' ? indices : other
  const column = axis === 'column' ? indices : other
  const start = tablePos + 1 + map.map[slots?.[0] ?? ((row[0] ?? ref.row) * map.width + (column[0] ?? ref.column))]
  const tr = view.state.tr.setMeta(tableSelectionGesture, gesture ?? {})
  if (row.length || column.length || slots?.length) {
    // CellSelection requires a rectangle. Anchor the caret in a single cell
    // and keep disjoint indices separate so gaps never receive a command.
    const active = indices.length || !other.length ? axis : row.length ? 'row' : 'column'
    tr.setSelection(CellSelection.create(tr.doc, start)).setMeta(tablePick, { tablePos, axis: active, row, column, rectangle, slots })
  } else if (rectangle) {
    const pos = (slot: number) => tablePos + 1 + map.map[slot]
    tr.setSelection(CellSelection.create(tr.doc, pos(rectangle.anchor), pos(rectangle.head))).setMeta(tablePick, null)
  } else tr.setSelection(Selection.near(tr.doc.resolve(start + 1)))
  view.dispatch(tr)
  focusSelection(view)
}

// Edge arrows and cell gestures extend and toggle the same selection.
export function pickAxisRange(view: EditorView, ref: TableReference, axis: TableAxis, end: number,
  event?: MouseEvent, dragStart?: Tracks | null, gesture?: object) {
  // Recompute each drag from its initial selection so reversing direction
  // can shrink the new range without removing any previously picked tracks.
  const tracks = dragStart === undefined ? selectionTracks(view.state, ref.tablePos) : dragStart
  const prior = tracks?.[axis] ?? []
  const add = event?.ctrlKey || event?.metaKey
  const start = event?.shiftKey ? prior[0] ?? ref[axis] : ref[axis]
  let ids = sequence(Math.abs(start - end) + 1, Math.min(start, end))
  if (add && !event.shiftKey && dragStart === undefined && prior.includes(end)) ids = prior.filter(i => i !== end)
  else if (add || event?.shiftKey) ids = [...prior, ...ids]
  const keepOther = add || (event?.shiftKey && prior.length > 0)
  const other = axis === 'row' ? 'column' : 'row'
  pickAxis(view, ref, axis, ids, keepOther ? tracks?.[other] : undefined, gesture, keepOther ? tracks ?? undefined : undefined)
}

export function pickedTableArea(state: EditorState) {
  const picked = tablePick.getState(state)
  if (picked && picked.axis !== 'table') return tableArea(state, { tablePos: picked.tablePos, row: 0, column: 0 })
}

/** Native rectangles and disjoint picks, excluding an explicit table object. */
export function selectedCellArea(state: EditorState) {
  if (!(state.selection instanceof CellSelection) || tablePick.getState(state)?.axis === 'table') return
  return tableArea(state, { tablePos: state.selection.$headCell.before(-1), row: 0, column: 0 })
}
