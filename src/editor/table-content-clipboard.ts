import { Slice, type Node as PMNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { emptyCell } from './copy-cell'
import { cellBlocksClipboard } from './outline-clipboard'
import { transformPaste } from './paste-options'
import { defaultPasteOptions } from './paste-settings'
import type { TableArea } from './table-batch'

const withoutMarkers = { ...defaultPasteOptions, bullets: false, numbers: false, tasks: false }

export function tableContentClipboard(view: EditorView, area: TableArea, markers: boolean) {
  const cells: { cell: PMNode; start: number }[] = []
  // Rows contain each merged cell just once, in visual reading order.
  area.table.forEach((row, rowOffset) => row.forEach((cell, cellOffset) => {
    const offset = rowOffset + 1 + cellOffset
    if (!area.cells.has(offset) || emptyCell(cell)) return
    if (!markers) {
      const slice = transformPaste(new Slice(cell.content, 0, 0), withoutMarkers, view.state)
      cell = cell.copy(slice.content)
      if (emptyCell(cell)) return
    }
    cells.push({ cell, start: area.tablePos + offset + 2 })
  }))
  if (cells.length) return cellBlocksClipboard(view, view.state.selection, cells)
}
