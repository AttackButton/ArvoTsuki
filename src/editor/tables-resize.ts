import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { TableMap, TableView, updateColumnsOnResize } from '@tiptap/pm/tables'
import type { EditorView, ViewMutationRecord } from '@tiptap/pm/view'
import { copyWholeTable } from './copy-table'
import { mountTableCopyButton } from './table-copy-button'
import { mountTableEdgeSelection } from './table-edge-selection'
import { mountTableExpand } from './table-expand'
import { selectedAxis, selectTableObject } from './table-ranges'
import { defaultColumnWidth, minimumTableRoom, TABLE_LIMITS } from '../shared/table'
import { fitIndentedColumns, minimumColumnWidth, resizeFittedColumn, trackAutomaticWidths } from './table-display-widths'

type Edge = { axis: 'row' | 'column'; index: number; sign: number; outside: boolean }
type FittedTable = { widths: number[]; room: number }
type Drag = Edge & {
  pointer: number
  start: number
  zoom: number
  members: number[]
  sizes: number[]
  automatic: boolean
  fitted?: FittedTable
  moved: boolean
}

export class ResizableTableView extends TableView {
  private drag?: Drag
  private fitted?: FittedTable
  private resizeObserver?: ResizeObserver
  private autoObserver?: ResizeObserver
  private autoLayout = ''
  private displayedWidths: number[] = []
  private readonly removeCopyButton: () => void
  private readonly expand: ReturnType<typeof mountTableExpand>
  private readonly edgeSelection: ReturnType<typeof mountTableEdgeSelection>

  constructor(node: PMNode, private readonly view: EditorView, private readonly getPos: () => number | undefined) {
    super(node, defaultColumnWidth)
    this.removeCopyButton = mountTableCopyButton(this.dom, this.table, () => {
      const pos = this.getPos()
      return pos !== undefined && copyWholeTable(this.view, pos)
    })
    this.expand = mountTableExpand(this.dom, view, getPos)
    this.edgeSelection = mountTableEdgeSelection(this.dom, this.table, view, getPos)
    this.applyLayout()
    this.dom.addEventListener('pointerdown', this.start)
    this.dom.addEventListener('pointermove', this.move)
    this.dom.addEventListener('pointerleave', this.leave)
    this.dom.addEventListener('pointerup', this.finish)
    this.dom.addEventListener('pointercancel', this.cancel)
    this.dom.addEventListener('lostpointercapture', this.cancel)
  }

  private applyLayout() {
    this.expand.update(this.node.childCount, this.colgroup.childElementCount)
    const widths = this.columnWidths()
    this.setIndentWidths(widths)
    const width = this.node.attrs.tableWidth
    const indent = this.node.attrs.tableIndent
    const automatic = widths.includes(0)
    if (this.node.attrs.tableId) this.table.dataset.tableId = this.node.attrs.tableId
    else delete this.table.dataset.tableId
    if (this.node.attrs.hiddenDividers) this.table.dataset.hiddenDividers = this.node.attrs.hiddenDividers
    else delete this.table.dataset.hiddenDividers
    if (indent) this.table.dataset.tableIndent = String(indent)
    else delete this.table.dataset.tableIndent
    // Padding leaves the continuation margin of a surrounding list intact. The
    // visible indent shrinks when the note is narrow without changing the saved level.
    this.dom.style.paddingInlineStart = indent
      ? `calc(var(--table-wrapper-padding) + clamp(0px, ${indent} * var(--folio-line-step), 100% - ${minimumTableRoom}px))`
      : ''
    this.table.toggleAttribute('data-auto-layout', automatic)
    if (width) this.table.dataset.tableWidth = String(width)
    else delete this.table.dataset.tableWidth
    if (automatic) {
      this.table.style.minWidth = ''
      this.table.style.width = width ? `min(100%, ${width}px)` : ''
    }
    const layout = automatic ? [width, ...widths].join(',') : ''
    if (layout !== this.autoLayout) {
      this.autoLayout = layout
      this.autoObserver?.disconnect()
      this.autoObserver = layout ? trackAutomaticWidths(this.dom, this.colgroup, widths, !!width) : undefined
    }
    if (indent && widths.some(Boolean)) {
      if (!this.resizeObserver && typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(([entry]) => {
          if (!this.drag) this.fitToRoom(entry.contentRect.width)
        })
        this.resizeObserver.observe(this.dom)
      }
      const style = getComputedStyle(this.dom)
      this.fitToRoom(this.dom.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0))
    } else {
      this.resizeObserver?.disconnect()
      this.resizeObserver = undefined
      this.fitted = undefined
    }
  }

  private columnWidths() {
    return this.node.firstChild!.content.content.flatMap(cell =>
      Array.from({ length: cell.attrs.colspan as number }, (_, i) => Number(cell.attrs.colwidth?.[i]) || 0))
  }

  // Share the visible widths with cell decorations without reading layout
  // during typing. Unfixed columns must retain their intrinsic growth.
  private setIndentWidths(widths: number[]) {
    widths.forEach((width, i) => {
      if (this.displayedWidths[i] !== width)
        this.table.style.setProperty('--folio-column-' + i, width ? width + 'px' : 'var(--folio-auto-width)')
    })
    this.displayedWidths = widths
  }

  private fitToRoom(available: number) {
    const room = Math.floor(available)
    if (!this.node.attrs.tableIndent || room <= 0) return
    const widths = this.columnWidths().map(width => width || defaultColumnWidth)
    const displayed = fitIndentedColumns(widths, room)
    if (displayed !== widths) {
      this.fitted = { widths, room }
      this.table.removeAttribute('data-auto-layout')
      this.paintWidths(displayed)
    } else if (this.fitted) {
      this.fitted = undefined
      this.setIndentWidths(this.columnWidths())
      updateColumnsOnResize(this.node, this.colgroup, this.table, defaultColumnWidth)
      if (this.autoLayout) {
        this.table.toggleAttribute('data-auto-layout', true)
        this.table.style.minWidth = ''
      }
    }
  }

  private paintWidths(widths: number[]) {
    this.setIndentWidths(widths)
    this.table.style.minWidth = ''
    this.table.style.width = widths.reduce((total, width) => total + width, 0) + 'px'
    widths.forEach((width, i) => { (this.colgroup.children[i] as HTMLElement).style.width = width + 'px' })
  }

  private edgeAt(event: PointerEvent): Edge | undefined {
    const pos = this.getPos()
    if (!this.view.editable || pos === undefined || !(event.target instanceof Element) || event.target.closest('button')) return
    const x = event.clientX, y = event.clientY
    let cell = event.target.closest('td,th')
    if (!cell) {
      // At the outside border Chromium can hit the wrapper or table instead of a cell.
      const r = this.table.getBoundingClientRect()
      if (x < r.left - 4 || x > r.right + 4 || y < r.top - 4 || y > r.bottom + 4) return
      cell = this.dom.ownerDocument.elementFromPoint(
        Math.max(r.left + 2, Math.min(x, r.right - 2)),
        Math.max(r.top + 2, Math.min(y, r.bottom - 2)),
      )?.closest('td,th') ?? null
    }
    if (!cell || cell.closest('table') !== this.table) return
    const r = cell.getBoundingClientRect()
    const distances = [Math.abs(x - r.right), Math.abs(y - r.bottom), Math.abs(x - r.left), Math.abs(y - r.top)]
    const near = Math.min(...distances)
    if (near > 4) return
    const cellPos = this.view.posAtDOM(cell, 0) - 1
    const map = TableMap.get(this.node)
    const area = map.findCell(cellPos - pos - 1)
    // Reserve the top and left edges for the selection arrows. The corner
    // itself is still part of the outline for selecting the whole table.
    const left = !area.left && distances[2] <= 4
    const top = !area.top && distances[3] <= 4
    if (left !== top && event.pointerType !== 'touch') return
    switch (distances.indexOf(near)) {
      case 0: return { axis: 'column', index: area.right - 1, sign: 1, outside: area.right === map.width }
      case 1: return { axis: 'row', index: area.bottom - 1, sign: 1, outside: area.bottom === map.height }
      case 2: return { axis: 'column', index: Math.max(0, area.left - 1), sign: area.left ? 1 : -1, outside: !area.left }
      default: return { axis: 'row', index: Math.max(0, area.top - 1), sign: area.top ? 1 : -1, outside: !area.top }
    }
  }

  private start = (event: PointerEvent) => {
    if (event.defaultPrevented || event.button !== 0 || !event.isPrimary || this.drag) return
    const edge = this.edgeAt(event)
    if (!edge) return
    const column = edge.axis === 'column'
    const elements = column ? this.colgroup.children : this.table.rows
    if (!elements[edge.index]) return
    event.preventDefault()
    const zoom = this.table.currentCSSZoom || 1
    const selected = selectedAxis(this.view.state, this.getPos()!, edge.axis)
    const members = selected?.includes(edge.index) ? selected : [edge.index]
    const fitted = column ? this.fitted : undefined
    const sizes = fitted?.widths ?? Array.from(elements, element => {
      const rect = element.getBoundingClientRect()
      const size = Math.round((column ? rect.width : rect.height) / zoom)
      return Math.max(1, Math.min(TABLE_LIMITS.maxSize, size))
    })
    this.drag = { ...edge, pointer: event.pointerId, start: column ? event.clientX : event.clientY,
      members, sizes, zoom, automatic: column && this.table.hasAttribute('data-auto-layout'), fitted, moved: false }
    this.dom.setPointerCapture(event.pointerId)
    this.dom.dataset.resizeAxis = edge.axis
    this.dom.ownerDocument.addEventListener('keydown', this.escape, true)
  }

  private delta(event: PointerEvent, drag: Drag) {
    const column = drag.axis === 'column'
    const distance = (column ? event.clientX : event.clientY) - drag.start
    if (drag.outside && !drag.moved && Math.abs(distance) < 3) return 0
    if (distance) drag.moved = true
    const movement = drag.sign * distance / drag.zoom
    if (drag.fitted && drag.members.length === 1)
      return resizeFittedColumn(drag.sizes, drag.fitted.room, drag.index, movement) - drag.sizes[drag.index]
    // Bound the shared delta, not the individual widths. Otherwise a narrow
    // column would silently change the differences within the selection.
    const sizes = drag.members.map(index => drag.sizes[index])
    const min = Math.min(0, (column ? minimumColumnWidth : 20) - Math.min(...sizes))
    return Math.min(TABLE_LIMITS.maxSize - Math.max(...sizes), Math.max(min, Math.round(movement)))
  }

  private widths(drag: Drag, delta: number) {
    const widths = [...drag.sizes]
    for (const index of drag.members) widths[index] += delta
    return widths
  }

  private move = (event: PointerEvent) => {
    const drag = this.drag
    if (drag && !this.view.editable) return this.cancel()
    if (!drag) {
      if (event.buttons) return
      const edge = this.edgeAt(event)
      if (edge) this.dom.dataset.resizeAxis = edge.axis
      else delete this.dom.dataset.resizeAxis
      this.dom.toggleAttribute('data-table-edge', !!edge?.outside)
      return
    }
    if (drag.pointer !== event.pointerId) return
    const delta = this.delta(event, drag)
    if (!drag.moved) return
    if (drag.axis === 'column') {
      const widths = this.widths(drag, delta)
      if (drag.automatic) this.table.removeAttribute('data-auto-layout')
      this.paintWidths(drag.fitted ? fitIndentedColumns(widths, drag.fitted.room) : widths)
    } else {
      for (const index of drag.members)
        this.table.rows[index].style.height = drag.sizes[index] + delta + 'px'
    }
  }

  private finish = (event: PointerEvent) => {
    const drag = this.drag
    if (!drag || drag.pointer !== event.pointerId) return
    const delta = this.delta(event, drag)
    this.cancel()
    const pos = this.getPos()
    const { state } = this.view
    if (pos === undefined || !this.view.editable || state.doc.nodeAt(pos) !== this.node) return
    if (!delta) {
      if (drag.outside && !drag.moved) selectTableObject(this.view, pos, event.ctrlKey || event.metaKey)
      return
    }
    const tr = state.tr
    if (drag.axis === 'column' && this.node.attrs.tableWidth != null) tr.setNodeAttribute(pos, 'tableWidth', null)
    if (drag.axis === 'row') {
      const table = state.doc.resolve(pos + 1)
      for (const index of drag.members)
        tr.setNodeAttribute(table.posAtIndex(index), 'rowHeight', drag.sizes[index] + delta)
    } else {
      const widths = this.widths(drag, delta)
      const selected = new Set(drag.members)
      const map = TableMap.get(this.node)
      const seen = new Set<number>()
      for (const [index, cell] of map.map.entries()) {
        if (seen.has(cell)) continue
        seen.add(cell)
        const start = index % map.width
        const attrs = this.node.nodeAt(cell)!.attrs
        // Preserve the rest of the original distribution when converting a
        // pasted total width to individual sizes. Otherwise only fix the
        // columns the user actually dragged.
        const next = widths.slice(start, start + attrs.colspan).map((width, i) =>
          this.node.attrs.tableWidth || selected.has(start + i) ? width : attrs.colwidth?.[i] ?? 0)
        if (next.some((width, i) => width !== (attrs.colwidth?.[i] ?? 0)))
          tr.setNodeAttribute(pos + 1 + cell, 'colwidth', next)
      }
    }
    this.view.dispatch(closeHistory(tr))
  }

  private leave = () => {
    if (!this.drag) delete this.dom.dataset.resizeAxis
    this.dom.removeAttribute('data-table-edge')
  }
  private escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !this.drag) return
    event.preventDefault()
    event.stopPropagation()
    this.cancel()
  }

  private cancel = () => {
    const drag = this.drag
    if (!drag) return
    this.drag = undefined
    this.dom.ownerDocument.removeEventListener('keydown', this.escape, true)
    if (this.dom.hasPointerCapture(drag.pointer)) this.dom.releasePointerCapture(drag.pointer)
    this.leave()
    if (!drag.moved) return
    if (drag.axis === 'column') {
      updateColumnsOnResize(this.node, this.colgroup, this.table, defaultColumnWidth)
      this.applyLayout()
    } else {
      for (const index of drag.members) {
        const row = this.table.rows[index]
        if (row) row.style.height = row.dataset.rowHeight ? row.dataset.rowHeight + 'px' : ''
      }
    }
  }

  override update(node: PMNode) {
    if (node !== this.node) this.cancel()
    if (!super.update(node)) return false
    this.applyLayout()
    return true
  }

  override ignoreMutation(record: ViewMutationRecord) {
    const target = record.target instanceof Element ? record.target : record.target.parentElement
    if (target?.closest('.table-copy-button, .table-expand, .table-edge-select')) return true
    return (record.type === 'attributes' && record.target === this.dom) || super.ignoreMutation(record)
  }

  destroy() {
    this.removeCopyButton()
    this.edgeSelection.destroy()
    this.expand.destroy()
    this.cancel()
    this.resizeObserver?.disconnect()
    this.autoObserver?.disconnect()
    this.dom.removeEventListener('pointerdown', this.start)
    this.dom.removeEventListener('pointermove', this.move)
    this.dom.removeEventListener('pointerleave', this.leave)
    this.dom.removeEventListener('pointerup', this.finish)
    this.dom.removeEventListener('pointercancel', this.cancel)
    this.dom.removeEventListener('lostpointercapture', this.cancel)
  }
}
