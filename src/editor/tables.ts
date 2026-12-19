import { t } from '../i18n'
import { Node, type Command, type CommandProps } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, Slice } from '@tiptap/pm/model'
import { Plugin, TextSelection, type EditorState, type Command as PMCommand, type Transaction } from '@tiptap/pm/state'
import {
  deleteColumn, deleteRow, deleteTable,
  __clipCells, __insertCells, __pastedCells, CellSelection, isInTable, selectedRect, TableMap, tableEditing, toggleHeader, type TableRect,
} from '@tiptap/pm/tables'
import { TABLE_LIMITS, validTableSize } from '../shared/table'
import { cellTextTone, normalizeLegacyTableColor, normalizeTableColor } from '../shared/cell-color'
import { isLibraryId } from '../shared/note-link'
import { cellRotation, hiddenBorderMask, isCellVerticalAlign, isHiddenDividers, isVisualGroup } from '../shared/table-appearance'
import { ResizableTableView } from './tables-resize'
import { indentPastedTables, tableIndentAt } from './table-paste-width'
import { MAX_INDENT_LEVEL } from './list-depth'
import { hasSelection } from './line-selection'
import { colorTable } from './table-color-command'
import { visualCellGroups } from './visual-cell-groups'
import { textTableSlice } from './text-table-slice'
import { webAutoLinkEnabled } from './plain-web-links'
import { selectionTableText } from './copy-table'
import { currentTable } from './selected-table'
import { TableKeys } from './table-navigation'
import { insertAxisCommand, tableInsertionHistory } from './table-structure'
import { TableRanges } from './table-range-plugin'
import { tablePick } from './table-ranges'
import type { TableColorPalette, TableColorPattern } from '../shared/table-colors'
import './tables.css'

type TableOptions = { rows: number; cols: number; withHeaderRow?: boolean }
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    noteTables: {
      insertTable: (options: TableOptions) => ReturnType
      insertTextTable: (rows: string[][]) => ReturnType
      selectWholeTable: () => ReturnType
      colorTable: (pattern: TableColorPattern, palette: TableColorPalette | null) => ReturnType
      addRowBefore: () => ReturnType
      addRowAfter: () => ReturnType
      addColumnBefore: () => ReturnType
      addColumnAfter: () => ReturnType
      deleteRow: () => ReturnType
      deleteColumn: () => ReturnType
      deleteTable: () => ReturnType
      toggleHeaderRow: () => ReturnType
    }
  }
}

function insertTable({ rows, cols, withHeaderRow = false }: TableOptions): Command {
  return ({ state, tr, dispatch }) => {
    if (!validTableSize(rows, cols) || hasSelection(tr) || isInTable(state)) return false
    if (!dispatch) return true
    const { nodes } = state.schema
    const content = Array.from({ length: rows }, (_, r) => {
      const type = withHeaderRow && r === 0 ? nodes.tableHeader : nodes.tableCell
      return nodes.tableRow.create(null, Array.from({ length: cols }, () => type.createAndFill()!))
    })
    const table = nodes.table.create({ tableIndent: tableIndentAt(tr.selection.$from) }, content)
    const { from, to } = tr.selection
    const startStep = tr.steps.length
    tr.replaceSelection(new Slice(Fragment.from(table), 0, 0))
    const mapping = tr.mapping.slice(startStep)
    tr.doc.nodesBetween(mapping.map(from, -1), mapping.map(to, 1), (node, pos) => {
      if (node !== table) return true
      tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1))).scrollIntoView()
      return false
    })
    return tr.steps.length > startStep
  }
}

function resizeGrid(axis: 'row' | 'col', add: boolean, command: PMCommand): Command {
  return ({ state, dispatch }) => {
    if (!isInTable(state)) return false
    const rect = selectedRect(state)
    if (add && !validTableSize(rect.map.height + Number(axis === 'row'), rect.map.width + Number(axis === 'col'))) return false
    if (!add && (axis === 'row' ? rect.bottom - rect.top === rect.map.height : rect.right - rect.left === rect.map.width)) return false
    return command(state, dispatch)
  }
}

export function tablePasteFits(state: EditorState, pastedRows: number, pastedCols: number) {
  if (!isInTable(state) || state.selection instanceof CellSelection) return true
  const { map, top, left } = selectedRect(state)
  return validTableSize(Math.max(map.height, top + pastedRows), Math.max(map.width, left + pastedCols))
}

export function insertPastedCells(state: EditorState, rect: TableRect, slice: Slice,
  cells: NonNullable<ReturnType<typeof __pastedCells>>, repeat: boolean, dispatch: (tr: Transaction) => void) {
  const area = repeat ? __clipCells(cells, rect.right - rect.left, rect.bottom - rect.top) : cells
  const source = slice.content
  const rows = source.childCount === 1 && source.firstChild?.type.spec.tableRole === 'table' ? source.firstChild.content : source
  __insertCells(state, tr => {
    // ProseMirror pastes the cell fragments but discards their row attributes.
    // Only transfer a height when all the cells on the destination row are replaced.
    if (rect.left === 0 && area.width >= rect.map.width && rows.firstChild?.type.spec.tableRole === 'row') {
      const $table = tr.doc.resolve(rect.tableStart)
      for (let r = 0; r < area.height; r++) {
        const height = rows.child(r % rows.childCount).attrs.rowHeight
        if (height && height !== $table.parent.child(rect.top + r).attrs.rowHeight)
          tr.setNodeAttribute($table.posAtIndex(rect.top + r), 'rowHeight', height)
      }
    }
    dispatch(tr)
  }, rect.tableStart, rect, area)
}

const roles: Record<string, string> = { table: 'table', tableRow: 'row', tableCell: 'cell', tableHeader: 'header_cell' }

const Table = Node.create<{ notify?: (message: string) => void }>({
  name: 'table', group: 'block', content: 'tableRow+', isolating: true,
  addAttributes: () => ({
    tableId: {
      default: null, keepOnSplit: false,
      parseHTML: (el: HTMLElement) => isLibraryId(el.dataset.tableId) ? el.dataset.tableId.toLowerCase() : null,
      renderHTML: ({ tableId }) => isLibraryId(tableId) ? { 'data-table-id': tableId } : {},
    },
    tableWidth: {
      default: null,
      parseHTML: (el: HTMLElement) => integer(el.getAttribute('data-table-width'), TABLE_LIMITS.maxSize),
      renderHTML: ({ tableWidth }) => tableWidth ? { 'data-table-width': tableWidth, style: 'width:' + tableWidth + 'px' } : {},
    },
    tableIndent: {
      default: 0,
      parseHTML: (el: HTMLElement) => integer(el.getAttribute('data-table-indent'), MAX_INDENT_LEVEL) ?? 0,
      renderHTML: ({ tableIndent }) => tableIndent ? { 'data-table-indent': tableIndent } : {},
    },
    hiddenDividers: {
      default: null,
      parseHTML: (el: HTMLElement) => isHiddenDividers(el.dataset.hiddenDividers) ? el.dataset.hiddenDividers : null,
      renderHTML: ({ hiddenDividers }) => isHiddenDividers(hiddenDividers) ? { 'data-hidden-dividers': hiddenDividers } : {},
    },
  }),
  extendNodeSchema(extension) {
    return roles[extension.name] ? { tableRole: roles[extension.name] } : {}
  },
  parseHTML: () => [{ tag: 'table' }],
  renderHTML: ({ HTMLAttributes }) => ['table', HTMLAttributes, ['tbody', 0]],
  addNodeView: () => ({ node, view, getPos }) => new ResizableTableView(node, view, getPos),
  addCommands: () => ({
    insertTable,
    selectWholeTable: () => ({ state, tr, dispatch }) => {
      const table = currentTable(state)
      if (!table) return false
      if (dispatch) {
        const { map } = TableMap.get(table.node)
        const start = table.pos + 1
        tr.setSelection(CellSelection.create(tr.doc, start + map[0], start + map[map.length - 1]))
        tr.setMeta(tablePick, { tablePos: table.pos, axis: 'table' })
      }
      return true
    },
    insertTextTable: (rows: string[][]) => ({ state, tr, dispatch }) => {
      const columns = rows[0]?.length ?? 0
      if (!validTableSize(rows.length, columns) || rows.some(row => row.length !== columns) ||
          !tablePasteFits(state, rows.length, columns)) return false
      if (!dispatch) return true
      const slice = textTableSlice(rows, state.schema, webAutoLinkEnabled(state))
      if (isInTable(state)) {
        insertPastedCells(state, selectedRect(state), slice, __pastedCells(slice)!,
          state.selection instanceof CellSelection, transaction => { closeHistory(transaction) })
      } else {
        closeHistory(tr).replaceSelection(indentPastedTables(slice, tr.selection.$from)).scrollIntoView()
      }
      return true
    },
    colorTable,
    addRowBefore: () => insertAxisCommand('row', 'before'),
    addRowAfter: () => insertAxisCommand('row', 'after'),
    addColumnBefore: () => insertAxisCommand('column', 'before'),
    addColumnAfter: () => insertAxisCommand('column', 'after'),
    deleteRow: () => resizeGrid('row', false, deleteRow),
    deleteColumn: () => resizeGrid('col', false, deleteColumn),
    deleteTable: () => ({ state, dispatch }: CommandProps) => deleteTable(state, dispatch),
    toggleHeaderRow: () => ({ state, dispatch }: CommandProps) => toggleHeader('row')(state, dispatch),
  }),
  addProseMirrorPlugins() {
    return [
      new Plugin({ props: {
        clipboardTextSerializer: selectionTableText,
        handlePaste: (view, _event, slice) => {
          if (!isInTable(view.state)) {
            const { $from } = view.state.selection
            // ProseMirror lifts a single pasted block out of a list when the
            // caret is at the start of its first line. Keep the enclosing
            // item and its required paragraph using the normal slice fitter.
            if (slice.openStart || slice.openEnd || slice.content.childCount !== 1 || slice.content.firstChild?.type.name !== 'table' ||
                $from.depth < 2 || $from.parentOffset || $from.index(-1) ||
                !['listItem', 'taskItem', 'unmarkedItem'].includes($from.node(-1).type.name)) return false
            view.dispatch(closeHistory(view.state.tr).replaceSelection(slice).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
            return true
          }
          const cells = __pastedCells(slice)
          if (!cells) return false
          if (!tablePasteFits(view.state, cells.height, cells.width)) {
            this.options.notify?.(t('A colagem ultrapassaria o limite de tamanho da tabela.'))
            return true
          }
          insertPastedCells(view.state, selectedRect(view.state), slice, cells, view.state.selection instanceof CellSelection,
            tr => view.dispatch(closeHistory(tr).setMeta('paste', true).setMeta('uiEvent', 'paste')))
          return true
        },
      } }),
      tableEditing({ allowTableNodeSelection: true }),
      visualCellGroups(),
      tableInsertionHistory(),
    ]
  },
})

const TableRow = Node.create({
  name: 'tableRow', content: '(tableCell | tableHeader)*',
  addAttributes: () => ({
    rowHeight: {
      default: null,
      parseHTML: (el: HTMLElement) => integer(el.getAttribute('data-row-height'), TABLE_LIMITS.maxSize),
      renderHTML: ({ rowHeight }) => rowHeight ? { 'data-row-height': rowHeight, style: 'height:' + rowHeight + 'px' } : {},
    },
  }),
  parseHTML: () => [{ tag: 'tr' }],
  renderHTML: ({ HTMLAttributes }) => ['tr', HTMLAttributes, 0],
  addNodeView: () => ({ node, HTMLAttributes }) => {
    const dom = document.createElement('tr')
    for (const [name, value] of Object.entries(HTMLAttributes)) dom.setAttribute(name, String(value))
    return {
      dom, contentDOM: dom,
      update(row) {
        if (row.type !== node.type) return false
        if (row.attrs.rowHeight) dom.dataset.rowHeight = String(row.attrs.rowHeight)
        else delete dom.dataset.rowHeight
        dom.style.height = row.attrs.rowHeight ? row.attrs.rowHeight + 'px' : ''
        return true
      },
      // Preview the height while dragging. Only pointer release commits the edit.
      ignoreMutation: record => record.type === 'attributes' && record.target === dom && record.attributeName === 'style',
    }
  },
})

function integer(value: string | null, max: number) {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 && n <= max ? n : null
}

function tableCell(header: boolean) {
  const tag = header ? 'th' : 'td'
  return Node.create({
    name: header ? 'tableHeader' : 'tableCell', content: 'block+', isolating: true,
    addAttributes: () => ({
      colspan: {
        default: 1,
        parseHTML: (el: HTMLElement) => integer(el.getAttribute('colspan'), TABLE_LIMITS.columns) ?? 1,
        renderHTML: ({ colspan }) => colspan > 1 ? { colspan } : {},
      },
      rowspan: {
        default: 1,
        parseHTML: (el: HTMLElement) => integer(el.getAttribute('rowspan'), TABLE_LIMITS.rows) ?? 1,
        renderHTML: ({ rowspan }) => rowspan > 1 ? { rowspan } : {},
      },
      colwidth: {
        default: null,
        parseHTML: (el: HTMLElement) => {
          const sizes = el.getAttribute('data-colwidth')?.split(',').map(Number)
          return sizes?.length === (integer(el.getAttribute('colspan'), TABLE_LIMITS.columns) ?? 1) &&
            sizes.every(n => Number.isInteger(n) && n >= 0 && n <= TABLE_LIMITS.maxSize) && sizes.some(Boolean) ? sizes : null
        },
        renderHTML: ({ colwidth }) => colwidth ? { 'data-colwidth': colwidth.join(',') } : {},
      },
      align: {
        default: null,
        parseHTML: (el: HTMLElement) => {
          const align = el.getAttribute('align') || el.style.textAlign
          return ['left', 'center', 'right'].includes(align) ? align : null
        },
        renderHTML: ({ align }) => align ? { align } : {},
      },
      verticalAlign: {
        default: null,
        parseHTML: (el: HTMLElement) => {
          const value = (el.dataset.valign || el.style.verticalAlign || el.getAttribute('valign'))?.toLowerCase()
          return isCellVerticalAlign(value) && value !== 'top' ? value : null
        },
        renderHTML: ({ verticalAlign }) => isCellVerticalAlign(verticalAlign)
          ? { 'data-valign': verticalAlign, style: 'vertical-align:' + verticalAlign } : {},
      },
      rotation: {
        default: null,
        parseHTML: (el: HTMLElement) => cellRotation(el.getAttribute('data-cell-rotation')),
        renderHTML: ({ rotation }) => rotation === 90 || rotation === 270 ? { 'data-cell-rotation': rotation } : {},
      },
      hiddenBorders: {
        default: 0,
        parseHTML: (el: HTMLElement) => hiddenBorderMask(el.getAttribute('data-hidden-borders')) ?? 0,
        renderHTML: ({ hiddenBorders }) => hiddenBorders ? { 'data-hidden-borders': hiddenBorders } : {},
      },
      visualGroup: {
        default: null,
        parseHTML: (el: HTMLElement) => isVisualGroup(el.dataset.visualGroup) ? el.dataset.visualGroup : null,
        renderHTML: ({ visualGroup }) => isVisualGroup(visualGroup) ? { 'data-visual-group': visualGroup } : {},
      },
      backgroundColor: {
        default: null,
        parseHTML: (el: HTMLElement) => el.style.backgroundColor ? normalizeTableColor(el.style.backgroundColor) :
          normalizeLegacyTableColor(el.getAttribute('bgcolor')),
        renderHTML: ({ backgroundColor }) => {
          const color = normalizeTableColor(backgroundColor)
          return color ? { style: 'background-color:' + color, 'data-cell-ink': cellTextTone(color) } : {}
        },
      },
    }),
    parseHTML: () => [{ tag }],
    renderHTML: ({ HTMLAttributes }) => [tag, HTMLAttributes, 0],
  })
}
const bodyCell = tableCell(false)
const headerCell = tableCell(true)
export function tableExtensions(notify?: (message: string) => void) {
  return [TableRanges, TableKeys, Table.configure({ notify }), TableRow, bodyCell, headerCell]
}
