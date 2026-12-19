import { t } from '../i18n'
import type { EditorView } from '@tiptap/pm/view'
import { hasHeader } from './table-batch'
import { canSelect } from './selection-focus'
import { tableAxisIndex } from './table-cell-drag'
import { pickAxis, pickAxisRange, selectionTracks, sequence, tablePick, type Picked, type Tracks } from './table-ranges'
import type { TableAxis } from './table-structure'
import './table-edge-selection.css'

type Edge = { axis: TableAxis; index: number; offset: number }
type Drag = { down: PointerEvent; edge: Edge; end: number; moved: boolean; before: Tracks | null; gesture: object }
type FirstClick = Edge & {
  add: boolean
  before: Tracks | null
  after: Picked | null | undefined
  gesture: object
}

// Use the rendered tracks, not the first row's cells. A merged header can
// span several columns, and a merged first cell can span several rows.
export function mountTableEdgeSelection(wrapper: HTMLElement, table: HTMLTableElement,
  view: EditorView, getPos: () => number | undefined) {
  const button = wrapper.ownerDocument.createElement('button')
  button.type = 'button'
  button.className = 'table-edge-select'
  button.contentEditable = 'false'
  button.hidden = true
  wrapper.append(button)

  const columns = table.querySelector('colgroup')!.children
  let hover: Edge | undefined
  let pointer: PointerEvent | undefined
  let drag: Drag | undefined
  let dragged = false
  let firstClick: FirstClick | undefined

  function edgeAt(axis: TableAxis, event: PointerEvent, grid = table.getBoundingClientRect()): Edge {
    const column = axis === 'column'
    const start = column ? grid.left : grid.top
    const end = column ? grid.right : grid.bottom
    const pointer = column ? event.clientX : event.clientY
    const position = Math.max(start, Math.min(pointer, end))
    const offset = (position - start) / (table.currentCSSZoom || 1)
    return { axis, index: tableAxisIndex(table, axis, position), offset }
  }

  function hit(event: PointerEvent, target = event.target): Edge | 'corner' | undefined {
    if (!canSelect(view) || event.pointerType === 'touch' || !(target instanceof Element)) return
    const onArrow = target === button
    if (!onArrow && target.closest('button, .tableWrapper') !== wrapper) return
    const rect = table.getBoundingClientRect()
    const x = event.clientX, y = event.clientY
    const top = Math.abs(y - rect.top) <= 4, left = Math.abs(x - rect.left) <= 4
    // Keep the button still once the pointer leaves the border to click it.
    if (onArrow) {
      if (!hover || !(hover.axis === 'column' ? columns : table.rows)[hover.index]) return
      if (hover.axis === 'column' ? !top : !left) return hover
    }
    if (top && left) return view.editable ? 'corner' : undefined
    if (top && x >= rect.left && x <= rect.right) return edgeAt('column', event, rect)
    if (left && y >= rect.top && y <= rect.bottom) return edgeAt('row', event, rect)
  }

  function show(target?: Edge | 'corner') {
    // Leave clicks on the corner to the same outline handler as the bottom
    // and right edges. The grid icon is purely visual.
    wrapper.toggleAttribute('data-table-corner', target === 'corner')
    const edge = target === 'corner' ? undefined : target
    const sameTrack = hover?.axis === edge?.axis && hover?.index === edge?.index
    if (sameTrack && hover?.offset === edge?.offset) return
    hover = edge
    if (!sameTrack) button.hidden = !edge
    if (!edge) return
    button.style.setProperty('--arrow-offset', edge.offset + 'px')
    if (sameTrack) return
    button.dataset.axis = edge.axis
    button.setAttribute('aria-label', edge.axis === 'column' ? t('Selecionar coluna {0}', edge.index + 1) : t('Selecionar linha {0}', edge.index + 1))
  }

  function select({ edge, end, down, before, gesture }: Drag) {
    const tablePos = getPos()
    if (!canSelect(view) || tablePos === undefined) return
    const { axis, index } = edge
    pickAxisRange(view, { tablePos, row: 0, column: 0, [axis]: index }, axis, end, down, before, gesture)
  }

  function down(event: PointerEvent) {
    if (event.defaultPrevented || event.button || !event.isPrimary || drag) return
    const edge = hit(event)
    if (!edge || edge === 'corner') return
    const tablePos = getPos()
    if (tablePos === undefined) return
    event.preventDefault()
    event.stopPropagation()
    show(edge)
    drag = { down: event, edge, end: edge.index, moved: false, before: selectionTracks(view.state, tablePos), gesture: {} }
    button.setPointerCapture(event.pointerId)
    wrapper.ownerDocument.addEventListener('keydown', escape, true)
  }

  function rememberPointer(event: PointerEvent) {
    if (!pointer) wrapper.ownerDocument.addEventListener('scroll', refresh, true)
    pointer = event
  }

  function preview(event: PointerEvent) {
    // Chromium can send pointerover with the button already down between
    // two clicks. Keep the current arrow available for the second press.
    if (drag || event.buttons || event.pointerType === 'touch') return
    rememberPointer(event)
    show(hit(event))
  }

  function move(event: PointerEvent) {
    if (!drag) return event.buttons ? leave() : preview(event)
    if (drag.down.pointerId !== event.pointerId) return
    const axis = drag.edge.axis
    const next = edgeAt(axis, event)
    show(next)
    const end = next.index
    if (end === drag.end) return
    drag.end = end
    drag.moved = true
    firstClick = undefined
    select(drag)
  }

  function cancel() {
    const active = drag
    drag = undefined
    wrapper.ownerDocument.removeEventListener('keydown', escape, true)
    if (active && button.hasPointerCapture(active.down.pointerId)) button.releasePointerCapture(active.down.pointerId)
  }

  function escape(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    dragged = true
    cancel()
  }

  function leave() {
    if (drag) return
    wrapper.ownerDocument.removeEventListener('scroll', refresh, true)
    pointer = undefined
    show()
  }

  // Scrolling can move a different track or the text under a stationary
  // pointer. Pointer capture also reports the button as the release target.
  function refresh() {
    if (!pointer || drag) return
    const target = wrapper.ownerDocument.elementFromPoint(pointer.clientX, pointer.clientY)
    if (!target || !wrapper.contains(target)) return leave()
    show(hit(pointer, target))
  }

  button.onpointerup = event => {
    if (drag?.down.pointerId !== event.pointerId) return
    // The button may straddle a divider. A click still picks its own track.
    if (drag.moved || event.clientX !== drag.down.clientX || event.clientY !== drag.down.clientY) move(event)
    dragged = drag.moved
    drag = undefined
  }
  button.onlostpointercapture = event => {
    cancel()
    rememberPointer(event)
    refresh()
  }
  button.onpointercancel = () => { cancel(); leave() }
  button.ondblclick = event => { event.preventDefault(); event.stopPropagation() }
  button.onclick = event => {
    event.stopPropagation()
    const edge = hover
    const tablePos = getPos()
    if (!edge || tablePos === undefined || !canSelect(view) || (event.detail && dragged)) return
    const add = event.ctrlKey || event.metaKey
    const canPair = !event.shiftKey && !event.altKey
    const { axis, index } = edge
    const ref = { tablePos, row: 0, column: 0, [axis]: index }
    const otherAxis = axis === 'row' ? 'column' : 'row'
    // A first click may toggle the clicked track off. Build the complete
    // gesture from the original tracks, unless another selection intervened.
    if (canPair && event.detail && !(event.detail % 2) &&
        firstClick?.axis === axis && firstClick.index === index && firstClick.add === add &&
        firstClick.after === tablePick.getState(view.state)) {
      const { before, gesture } = firstClick
      const prior = before?.[axis] ?? []
      const other = before?.[otherAxis] ?? []
      firstClick = undefined
      const length = axis === 'column' ? columns.length : table.rows.length
      const skipHeader = axis === 'row' && index !== 0 && hasHeader(view.state.doc.nodeAt(tablePos)!)
      const ids = sequence(length).filter(i => i % 2 === index % 2 && (i !== 0 || !skipHeader))
      const complete = ids.every(id => prior.includes(id))
      if (add) {
        const tracks = complete ? prior.filter(id => !ids.includes(id)) : [...prior, ...ids]
        pickAxis(view, ref, axis, tracks, other, gesture, before ?? undefined)
      } else {
        const same = complete && ids.length === prior.length && !other.length && !before?.rectangle && !before?.slots
        pickAxis(view, ref, axis, same ? [index] : ids, [], gesture)
      }
      return
    }
    const before = selectionTracks(view.state, tablePos)
    const gesture = {}
    if (canPair && !add && before && !before.rectangle && !before.slots && !before[otherAxis].length &&
        before[axis].length === 1 && before[axis][0] === index)
      pickAxis(view, ref, axis, [], [], gesture)
    else pickAxisRange(view, ref, axis, index, event, undefined, gesture)
    firstClick = canPair && event.detail
      ? { ...edge, add, before, gesture, after: tablePick.getState(view.state) } : undefined
  }

  wrapper.addEventListener('pointerdown', down, true)
  wrapper.addEventListener('pointerover', preview, true)
  wrapper.addEventListener('pointermove', move, true)
  wrapper.addEventListener('pointerup', preview, true)
  wrapper.addEventListener('pointerleave', leave)
  return { destroy() {
    cancel()
    leave()
    wrapper.removeEventListener('pointerdown', down, true)
    wrapper.removeEventListener('pointerover', preview, true)
    wrapper.removeEventListener('pointermove', move, true)
    wrapper.removeEventListener('pointerup', preview, true)
    wrapper.removeEventListener('pointerleave', leave)
    button.remove()
  } }
}
