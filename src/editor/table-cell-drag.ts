import { Plugin, Selection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { clickedCell, pickAxisRange, tablePick, type Picked } from './table-ranges'
import { canSelect, focusSelection } from './selection-focus'
import type { TableAxis } from './table-structure'

// Use the rendered grid, including zoom, scroll and merged cells. A pointer
// beyond either end stays on the first or last track of the original table.
export function tableAxisIndex(table: HTMLTableElement, axis: TableAxis, coordinate: number) {
  const row = axis === 'row'
  const tracks = row ? table.rows : table.querySelector(':scope > colgroup')!.children
  let low = 0, high = tracks.length - 1
  while (low < high) {
    const mid = (low + high) >> 1
    const box = tracks[mid].getBoundingClientRect()
    if (coordinate < (row ? box.bottom : box.right)) high = mid
    else low = mid + 1
  }
  return low
}

function crossing(from: number, to: number, start: number, end: number) {
  if (to === from || (to >= start && to < end)) return Infinity
  return ((to < start ? start : end) - from) / (to - from)
}

function start(view: EditorView, event: MouseEvent) {
  const target = event.target
  if (!canSelect(view) || event.defaultPrevented || event.button !== 0 ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !(target instanceof Element) ||
      target.closest('button, label, input, select, textarea, figure, img, video, audio, [contenteditable=false]:not(.ProseMirror), [draggable=true]')) return
  const cell = target.closest<HTMLTableCellElement>('td,th')
  const table = cell?.closest('table')
  const ref = cell && clickedCell(view, cell)
  if (!cell || !table || !ref) return
  if (cell.rowSpan > 1) ref.row = tableAxisIndex(table, 'row', event.clientY)
  if (cell.colSpan > 1) ref.column = tableAxisIndex(table, 'column', event.clientX)

  const doc = view.state.doc
  // The empty space below a short cell's last paragraph can hit the block
  // after the table in Chromium. Keep this click (and any subsequent drag)
  // anchored to the actual cell, even when a neighbour wraps to many lines.
  const last = cell.lastElementChild
  if (target === cell && last && event.clientY >= last.getBoundingClientRect().bottom) {
    const end = view.posAtDOM(cell, cell.childNodes.length)
    const caret = Selection.findFrom(doc.resolve(end), -1, true)
    if (caret && caret.from > view.posAtDOM(cell, 0)) {
      event.preventDefault()
      view.dispatch(view.state.tr.setSelection(caret).setMeta('pointer', true))
      focusSelection(view)
    }
  }
  const win = cell.ownerDocument.defaultView!
  const controller = new win.AbortController()
  const { signal } = controller
  const stop = () => controller.abort()
  const gesture = {}
  let previous = event
  let axis: TableAxis | undefined
  let head: number | undefined
  let picked: Picked | null | undefined
  let cancelled = false

  const move = (e: MouseEvent) => {
    if (view.isDestroyed || !canSelect(view) || view.state.doc !== doc || !table.isConnected ||
        (e.type === 'mousemove' && !(e.buttons & 1))) return stop()
    if (!axis) {
      // A fast diagonal move can cross both boundaries in one event.
      const box = cell.getBoundingClientRect()
      const x = crossing(previous.clientX, e.clientX, box.left, box.right)
      const y = crossing(previous.clientY, e.clientY, box.top, box.bottom)
      previous = e
      if (x === Infinity && y === Infinity) return
      axis = y < x ? 'row' : 'column'
    }
    // Once the pointer leaves the cell, take over from the editor's text
    // drag and prosemirror-tables' rectangular selection. Let both receive
    // mouseup for cleanup, then restore the pick if a fast jump became a click.
    if (e.type === 'mousemove') {
      e.preventDefault()
      e.stopPropagation()
    }
    if (cancelled) return
    const index = tableAxisIndex(table, axis, axis === 'row' ? e.clientY : e.clientX)
    if (head === index && picked === tablePick.getState(view.state)) return
    pickAxisRange(view, ref, axis, index, undefined, undefined, gesture)
    head = index
    picked = tablePick.getState(view.state)
  }

  win.addEventListener('mousemove', move, { signal, capture: true })
  win.addEventListener('mouseup', e => { move(e); stop() }, { signal })
  win.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) cancelled = true
  }, { signal, capture: true })
  win.addEventListener('dragstart', stop, { signal })
  win.addEventListener('pointercancel', stop, { signal })
  win.addEventListener('blur', stop, { signal })
  return controller
}

export function tableCellDrag() {
  let gesture: AbortController | undefined
  return new Plugin({
    view: () => ({ destroy: () => gesture?.abort() }),
    props: {
      handleDOMEvents: {
        mousedown(view, event) {
          gesture?.abort()
          gesture = start(view, event)
          return !!gesture && event.defaultPrevented
        },
      },
    },
  })
}
