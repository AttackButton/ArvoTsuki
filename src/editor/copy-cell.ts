import type { Node as PMNode } from '@tiptap/pm/model'
import { TextSelection, type Selection } from '@tiptap/pm/state'
import { cellAround } from '@tiptap/pm/tables'
import { pickedLinePositions } from './line-selection'
import type { TableArea } from './table-batch'

export function emptyCell(cell: PMNode) {
  return cell.content.content.every(block => block.isTextblock && !block.content.size)
}

export function emptyCellArea(area: TableArea) {
  for (const pos of area.cells) if (!emptyCell(area.table.nodeAt(pos)!)) return false
  return true
}

// A marker pick can have a collapsed native range. Only an ordinary caret
// should fall back to the entire contents of its cell.
export function cellCopyTarget(selection: Selection) {
  if (!(selection instanceof TextSelection) || !selection.empty || pickedLinePositions({ selection }).length) return
  const boundary = cellAround(selection.$from)
  const cell = boundary?.nodeAfter
  if (!boundary || !cell) return
  return { cell, start: boundary.pos + 1, empty: emptyCell(cell) }
}
