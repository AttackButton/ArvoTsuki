import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { CellSelection, findTable, TableMap } from '@tiptap/pm/tables'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { currentTable, wholeTableSelected } from './selected-table'
import { clickedCell, pickAxisRange, pickedTableArea, requestTableTool, selectedCellArea, tableArea, tablePick, type Picked } from './table-ranges'
import { copyTableRange, replaceTableCells } from './table-batch'
import { tableContentClipboard } from './table-content-clipboard'
import { tableCellDrag } from './table-cell-drag'
import { hasCellCursor } from './table-expand'
import { TableGroupSelection, tableGroupDecorations } from './table-group-selection'

function transfer(view: EditorView, event: ClipboardEvent, cut: boolean) {
  if (!event.clipboardData || (cut && !view.editable)) return false
  // Cut retains the grid for a subsequent move. Native rectangles already
  // have a cut handler, only disjoint ranges need custom handling.
  const range = cut ? pickedTableArea(view.state) : selectedCellArea(view.state)
  if (!range) return false
  if (cut) {
    if (copyTableRange(view, range, event.clipboardData)) replaceTableCells(view, range, '')
  } else {
    const content = tableContentClipboard(view, range, true)
    if (!content) return true
    event.clipboardData.setData('text/html', content.html)
    event.clipboardData.setData('text/plain', content.text)
  }
  event.preventDefault()
  return true
}

export const TableRanges = Extension.create({
  name: 'tableRanges',
  priority: 1550,
  addProseMirrorPlugins: () => [tableCellDrag(), new Plugin<Picked | null>({
    key: tablePick,
    state: {
      init: () => null,
      apply(tr, prev) {
        const next = tr.getMeta(tablePick)
        if (next !== undefined) return next
        if (!prev || !(tr.selection instanceof CellSelection)) return null
        if (tr.selectionSet && !tr.docChanged) return null
        if (!tr.docChanged) return prev
        const pos = tr.mapping.map(prev.tablePos)
        const table = tr.doc.nodeAt(pos)
        if (table?.type.spec.tableRole !== 'table' || findTable(tr.selection.$from)?.pos !== pos) return null
        const before = TableMap.get(tr.before.nodeAt(prev.tablePos)!)
        const after = TableMap.get(table)
        return before.width === after.width && before.height === after.height ? { ...prev, tablePos: pos } : null
      },
    },
    props: {
      decorations(state) {
        if (state.selection instanceof TableGroupSelection) return tableGroupDecorations(state.selection)
        const table = currentTable(state)
        if (!table) return null
        const picked = tablePick.getState(state)
        const decorations = hasCellCursor(state.selection)
          ? [Decoration.node(table.pos, table.pos + table.node.nodeSize, { 'data-table-active': '' })] : []
        if (picked && picked.axis !== 'table') {
          const { cells } = tableArea(state, { tablePos: table.pos, row: 0, column: 0 })
          for (const offset of cells) {
            const pos = table.pos + 1 + offset
            decorations.push(Decoration.node(pos, pos + table.node.nodeAt(offset)!.nodeSize, { class: 'selectedCell' }))
          }
        }
        return DecorationSet.create(state.doc, decorations)
      },
      handleDOMEvents: {
        mousedown(view, event) {
          const picked = tablePick.getState(view.state)
          if (!picked || picked.axis === 'table' || !(event.target instanceof Element) || event.button ||
              !(event.ctrlKey || event.metaKey || event.shiftKey)) return false
          const ref = clickedCell(view, event.target)
          if (ref?.tablePos !== picked.tablePos) return false
          event.preventDefault()
          pickAxisRange(view, ref, picked.axis, ref[picked.axis], event)
          return true
        },
        copy(view, event) { return transfer(view, event, false) },
        cut(view, event) { return transfer(view, event, true) },
      },
      handleKeyDown(view, event) {
        if (event.isComposing || view.composing || !view.editable || event.target && event.target !== view.dom) return false
        const state = view.state
        const pick = tablePick.getState(state)
        if (!(state.selection instanceof CellSelection)) return false
        if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return false
        if (event.key !== 'Delete' && event.key !== 'Backspace') return false
        if (pick?.axis === 'table' && wholeTableSelected(state)) {
          requestTableTool(view, { tool: 'delete', reference: { tablePos: pick.tablePos, row: 0, column: 0 } })
          return true
        }
        const range = selectedCellArea(state)
        if (!range) return false
        replaceTableCells(view, range, '')
        return true
      },
    },
  })],
})
