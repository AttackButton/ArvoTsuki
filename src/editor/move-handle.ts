import { t } from '../i18n'
import type { Editor } from '@tiptap/core'
import { NodeSelection, type Selection, type Transaction } from '@tiptap/pm/state'
import { createDragMovement } from './drag-movement'
import { recordMove } from './move-history'
import { moveLayout, moveTargetBounds, objectTarget, resizedTarget, selectedRange, type MoveTarget } from './move-layout'
import { createMoveScroll, createMoveWheel, movePreview, moveScrollZone, type MoveEdge } from './move-scroll'
import { editorBindings, shortcutHint } from './shortcut-map'
import { selectTableObject } from './table-ranges'
import './move-handle.css'

type Point = { x: number; y: number }
type Planner = ReturnType<typeof createDragMovement>
type Drag = {
  pointer: number
  start: Point
  point: Point
  scroll: number
  revealed: number
  edgeScroll: ReturnType<typeof createMoveScroll>
  wheel: ReturnType<typeof createMoveWheel>
  target: MoveTarget
  layout: NonNullable<ReturnType<typeof moveLayout>>
  planner: Planner
  preview?: { rows: number; indent: number; result: ReturnType<Planner['plan']> }
  moved: boolean
}
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))

// A single control lives outside ProseMirror's editable DOM. It never gets
// copied into Markdown, changes wrapping or captures drags on the media itself.
export function mountMoveHandle(editor: Editor, includeDescendants: () => boolean,
  openMenu: (target: Selection, at: Point) => void) {
  const { view } = editor
  const root = view.dom
  const scroller = root.closest<HTMLElement>('.paper-scroll')
  if (!scroller) return
  const doc = root.ownerDocument
  const win = doc.defaultView!
  const events = new AbortController()
  const { signal } = events
  const handle = doc.createElement('button')
  handle.type = 'button'
  handle.className = 'note-move-handle'
  handle.hidden = true
  handle.dataset.editorToolbarPopup = ''
  handle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M2 12h20M8.5 5.5 12 2l3.5 3.5M8.5 18.5 12 22l3.5-3.5M5.5 8.5 2 12l3.5 3.5M18.5 8.5 22 12l-3.5 3.5"/></svg>'
  const layer = doc.createElement('div')
  layer.className = 'note-move-layer'
  layer.hidden = true
  layer.setAttribute('aria-hidden', 'true')
  const outline = layer.appendChild(doc.createElement('div'))
  outline.className = 'note-move-preview'
  const guide = layer.appendChild(doc.createElement('div'))
  guide.className = 'note-move-guide'
  const opposite = layer.appendChild(doc.createElement('div'))
  opposite.className = 'note-move-guide-opposite'
  opposite.hidden = true
  const badge = layer.appendChild(doc.createElement('div'))
  badge.className = 'note-move-badge'
  doc.body.append(handle, layer)
  let candidate: MoveTarget | undefined
  let drag: Drag | undefined
  let reveal = 0, dismiss = 0, frame = 0
  let range: MoveTarget | undefined
  let lastSelection = view.state.selection
  const observer = win.ResizeObserver && new win.ResizeObserver(position)

  function hide() {
    observer?.disconnect()
    win.clearTimeout(reveal)
    win.clearTimeout(dismiss)
    dismiss = 0
    candidate = undefined
    handle.hidden = true
  }

  function stop() {
    const previous = drag
    drag = undefined
    doc.removeEventListener('wheel', wheel, true)
    win.cancelAnimationFrame(frame)
    frame = 0
    layer.hidden = true
    delete handle.dataset.moving
    hide()
    if (previous && handle.hasPointerCapture(previous.pointer)) handle.releasePointerCapture(previous.pointer)
  }

  function available() {
    return !editor.isDestroyed && view.editable && root.isConnected && !view.composing &&
      !doc.fullscreenElement && !doc.querySelector('dialog[open], .popup:not([popover]), :popover-open')
  }

  function position() {
    if (drag) return
    if (!candidate || !available() || !candidate.element.isConnected ||
        candidate.element.closest('[data-preview-expanded]')) return hide()
    const { element } = candidate
    const { top, left, bottom, right: objectRight } = moveTargetBounds(candidate)
    const viewport = scroller!.getBoundingClientRect()
    const column = root.getBoundingClientRect()
    const size = 24
    const start = Math.max(column.left, viewport.left)
    const end = Math.min(column.right, viewport.right - 3)
    const right = Math.min(objectRight, end)
    if (right <= left || end - start < size || right <= start ||
        bottom <= viewport.top || top >= viewport.bottom) return hide()
    let x = right + 5
    let y = top
    if (element instanceof HTMLTableElement) {
      // The existing copy button occupies the last 20 zoomed pixels.
      const copyWidth = 20 * (element.currentCSSZoom || 1)
      x = Math.min(right + 2 * (element.currentCSSZoom || 1), end - copyWidth) - size - 3
      y = top - size
    } else if (x + size > end) {
      x = right - size - 2
      y = top - size - 2
    }
    handle.style.left = clamp(x, start, end - size) + 'px'
    handle.style.top = clamp(y, viewport.top + 2, viewport.bottom - size - 2) + 'px'
  }

  function show() {
    position()
    if (!candidate || drag) return
    const { element, rows, label, media } = candidate
    observer?.observe(root)
    observer?.observe(scroller!)
    for (const row of rows ?? [element]) observer?.observe(row)
    for (const item of media ?? []) observer?.observe(item)
    handle.setAttribute('aria-label', label)
    if (candidate.separated) {
      const bindings = editorBindings(view.state)
      const keys = [shortcutHint('moveLineUp', bindings), shortcutHint('moveLineDown', bindings)].filter(Boolean)
      handle.title = t('Para arrastar a faixa inteira, clique no primeiro objeto e use Shift+clique no último.') +
        (keys.length ? ' ' + t('Para mover só as linhas escolhidas, use {0}.', keys.join(' / ')) : '')
      handle.setAttribute('aria-disabled', 'true')
      handle.setAttribute('aria-description', handle.title)
    } else {
      handle.title = label + ' ' + t('· Arraste para mudar a posição e o recuo. Esc cancela.')
      handle.removeAttribute('aria-disabled')
      handle.removeAttribute('aria-description')
    }
    handle.hidden = false
  }

  function hover(event: PointerEvent) {
    if (drag || event.pointerType === 'touch') return
    const element = event.target
    if (!(element instanceof Element)) return
    // The resize grips capture the pointer. Follow their live preview, even
    // when the image grip itself is mounted outside the editable document.
    if (element.matches('.image-resize-handle, .object-handle, .tableWrapper[data-resize-axis]') &&
        element.hasPointerCapture(event.pointerId)) {
      if (!candidate) {
        const { selection } = view.state
        const target = element.matches('.image-resize-handle') ? view.nodeDOM(selection.from) :
          element.querySelector(':scope > table') ?? element
        if (target instanceof HTMLElement) {
          candidate = objectTarget(view, target)
          if (candidate) show()
        }
      }
      return
    }
    if (handle.contains(element)) {
      win.clearTimeout(dismiss)
      dismiss = 0
      return
    }
    if (event.buttons || element.closest('[data-markdown-visual]')) return hide()
    let next: MoveTarget | undefined
    if (view.editable && root.contains(element) && !element.closest('.object-handle, .table-edge-select, .table-expand, .table-copy-button')) {
      if (lastSelection !== view.state.selection) {
        lastSelection = view.state.selection
        range = selectedRange(view)
      }
      if (range?.rows && event.clientY >= range.element.getBoundingClientRect().top &&
          event.clientY <= range.rows.at(-1)!.getBoundingClientRect().bottom) next = range
      else next = objectTarget(view, element)
    }
    if (!next) {
      if (handle.hidden) hide()
      else if (!dismiss) dismiss = win.setTimeout(hide, 320)
      return
    }
    win.clearTimeout(dismiss)
    dismiss = 0
    if (candidate?.element === next.element && candidate.selection.eq(next.selection)) return
    hide()
    candidate = next
    reveal = win.setTimeout(show, 450)
  }

  function begin(event: PointerEvent) {
    if (!candidate || drag || !event.isPrimary || !available()) return
    // Keep focus in the editor for the movement shortcuts, even on right-click.
    if (event.button !== 0 && !candidate.separated) return
    event.preventDefault()
    event.stopPropagation()
    if (candidate.separated) return
    const { selection } = candidate
    if (selection.$from.doc !== view.state.doc) return hide()
    const layout = moveLayout(view, candidate)
    if (!layout) return hide()
    const start = { x: event.clientX, y: event.clientY }
    drag = { pointer: event.pointerId, start, point: start, scroll: scroller!.scrollTop, revealed: 0,
      edgeScroll: createMoveScroll(), wheel: createMoveWheel(), layout, target: candidate,
      planner: createDragMovement(editor, selection, includeDescendants(), layout), moved: false }
    win.clearTimeout(dismiss)
    observer?.disconnect()
    handle.setPointerCapture(event.pointerId)
    doc.addEventListener('wheel', wheel, { capture: true, passive: false, signal })
  }

  function destination(active: Drag, viewport: DOMRect) {
    const { point, start, layout, planner } = active
    // Pointer capture continues beyond the note. Use the nearest visible
    // edge for placement and the real pointer position for auto-scrolling.
    const dx = clamp(point.x, viewport.left, viewport.right) - start.x
    const dy = clamp(point.y, viewport.top, viewport.bottom) - start.y +
      scroller!.scrollTop - active.scroll - active.revealed
    // An intentional horizontal step needs most of one indentation unit.
    // Vertical jitter near the handle above a table must not move it up.
    const distance = Math.max(24, layout.step)
    const wanted = Math.sign(dx) * Math.floor(Math.abs(dx) / distance + .28)
    const indent = Math.min(wanted, layout.maxIndent)
    const rows = Math.abs(dy) < 9 ? 0 : layout.destination(dy)
    if (!active.preview || active.preview.rows !== rows || active.preview.indent !== indent) {
      const result = planner.plan(rows, indent)
      active.preview = { rows, indent, result }
    }
    const result = active.preview.result
    const outside = point.y < viewport.top || point.y > viewport.bottom ||
      point.x < viewport.left || point.x > viewport.right
    const atEnd = (dy < -9 && !layout.minRows) || (dy > 9 && !layout.maxRows)
    const limited = outside || atEnd || result.indent !== wanted || Math.abs(result.rows) < Math.abs(rows)
    return { result, limited, ...layout.indicator(result.rows, result.indent) }
  }

  function preview(active: Drag, viewport: DOMRect, target: ReturnType<typeof destination>, edge?: MoveEdge) {
    const { point, layout } = active
    const { result, limited, left, right, guideY, guideLeft, guideRight } = target
    const column = root.getBoundingClientRect()
    const line = Math.max(viewport.left, column.left, guideLeft)
    const extent = Math.min(viewport.right, column.right, guideRight)
    const x = clamp(left, line, extent - 12)
    const { lineY, y, height } = movePreview(viewport, result.rows, guideY, target, edge)
    const width = Math.max(12, Math.min(extent, right) - x)
    Object.assign(outline.style, {
      top: y + 'px', left: x + 'px', width: width + 'px', height: height + 'px',
    })
    guide.hidden = !result.rows
    if (!guide.hidden) Object.assign(guide.style, {
      top: lineY + 'px', left: line + 'px', width: extent - line + 'px',
    })
    // The solid guide marks the insertion point. A thinner line on the
    // other side brackets the visible footprint of a collapsed heading.
    const otherY = result.rows > 0 ? y - 6 : y + height + 6
    opposite.hidden = guide.hidden || !layout.foldedHeading || otherY < viewport.top || otherY > viewport.bottom
    if (!opposite.hidden) Object.assign(opposite.style, {
      top: otherY + 'px', left: line + 'px', width: extent - line + 'px',
    })
    const count = layout.count > 1 ? layout.count + ' ' + t('block::linhas') : active.target.label.replace(/^Mover /, '')
    const shift = result.indent ? ' · ' + (result.indent > 0 ? '→ ' : '← ') + Math.abs(result.indent) : ''
    const move = result.rows ? ' · ' + (result.rows > 0 ? '↓ ' : '↑ ') + Math.abs(layout.visibleDistance(result.rows)) : ''
    badge.textContent = count + move + shift + (limited ? ' ' + t('· Limite') : '')
    const badgeWidth = badge.offsetWidth
    const badgeX = clamp(point.x + 14, viewport.left, viewport.right - badgeWidth - 4)
    const badgeHeight = badge.offsetHeight
    let badgeY = clamp(point.y + 16, viewport.top, viewport.bottom - badgeHeight - 4)
    if (!guide.hidden && badgeX < extent && badgeX + badgeWidth > line && badgeY < lineY + 8 && badgeY + badgeHeight > lineY - 8)
      badgeY = lineY + 8 + badgeHeight < viewport.bottom ? lineY + 8 : lineY - 8 - badgeHeight
    badge.style.left = badgeX + 'px'
    badge.style.top = badgeY + 'px'
  }

  function paint(time: number) {
    frame = 0
    if (!drag?.moved) return
    const area = scroller!.getBoundingClientRect()
    let target = destination(drag, area)
    const before = scroller!.scrollTop
    const manual = drag.wheel.step(time, before)
    const deltaY = drag.point.y - drag.start.y
    const auto = manual ? undefined : drag.edgeScroll(time, area, drag.point.y,
      deltaY, target.result.rows, target.guideY, target)
    const mode = manual ? moveScrollZone(area, drag.point.y, deltaY).mode : auto?.mode
    const step = manual ?? auto
    if (step) {
      if (step.pixels) scroller!.scrollTop = before + step.pixels
      const applied = scroller!.scrollTop - before
      if (applied) {
        if (auto?.mode === 'reveal') drag.revealed += applied
        target = destination(drag, area)
      }
      const canContinue = !step.pixels || applied !== 0
      if (canContinue && (!manual || manual.pending)) frame = win.requestAnimationFrame(paint)
    }
    // At the first/last reachable row, show the actual drop position again.
    const rows = target.result.rows
    let pin: MoveEdge | undefined
    if (mode === 'top' && rows > drag.layout.minRows && scroller!.scrollTop > 0) pin = 'top'
    if (mode === 'bottom' && rows < drag.layout.maxRows &&
        scroller!.scrollTop + scroller!.clientHeight < scroller!.scrollHeight) pin = 'bottom'
    preview(drag, area, target, pin)
  }

  function startPreview(active: Drag) {
    active.moved = true
    handle.dataset.moving = ''
    layer.hidden = false
    if (!frame) frame = win.requestAnimationFrame(paint)
  }

  function wheel(event: WheelEvent) {
    if (!drag) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !event.deltaY) return
    const area = scroller!
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? area.clientHeight :
      event.deltaMode === WheelEvent.DOM_DELTA_LINE ? (parseFloat(getComputedStyle(root).lineHeight) || 16) * (root.currentCSSZoom || 1) : 1
    drag.wheel.add(win.performance.now(), area.scrollTop, area.scrollHeight - area.clientHeight, event.deltaY * unit)
    drag.edgeScroll = createMoveScroll()
    startPreview(drag)
  }

  function move(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return
    if (event.clientY !== drag.point.y) drag.wheel.reset()
    drag.point = { x: event.clientX, y: event.clientY }
    if (!drag.moved && Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) < 5) return
    event.preventDefault()
    startPreview(drag)
  }

  function release(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId) return
    event.preventDefault()
    const active = drag
    const { selection } = active.target
    if (!available() || selection.$from.doc !== view.state.doc) return stop()
    move(event)
    const target = active.moved ? destination(active, scroller!.getBoundingClientRect()) : undefined
    const tr = target?.result.transaction.docChanged ? target.result.transaction : undefined
    stop()
    if (tr) {
      recordMove(editor, selection, tr)
    } else if (active.moved) {
      scroller!.scrollTop = active.scroll
    } else {
      if (selection instanceof NodeSelection && selection.node.type.spec.tableRole === 'table')
        return selectTableObject(view, selection.from)
      if (!selection.eq(view.state.selection)) view.dispatch(view.state.tr.setSelection(selection))
    }
    if (tr || !active.moved) view.focus()
  }

  function changed({ transaction }: { transaction: Transaction }) {
    if (transaction.docChanged || transaction.selectionSet && !view.state.selection.eq(lastSelection)) {
      stop()
      lastSelection = view.state.selection
      range = selectedRange(view)
      // The pointer can still be over the slider or the Apply button.
      // Allow the size dialog to close before checking visibility.
      candidate = transaction.docChanged ? resizedTarget(view, transaction, range) : range
      if (candidate) reveal = win.setTimeout(show, transaction.docChanged ? 0 : 450)
    }
  }
  function key(event: KeyboardEvent) {
    if (drag && event.key === 'Escape') {
      event.preventDefault()
      event.stopImmediatePropagation()
      scroller!.scrollTop = drag.scroll
      stop()
    } else if (event.target === handle && (event.key === 'Enter' || event.key === ' ') && candidate && !drag) {
      event.preventDefault()
      if (candidate.separated) return
      const selection = candidate.selection
      hide()
      view.dispatch(view.state.tr.setSelection(selection))
      view.focus()
    } else if (!drag && event.target !== handle && event.key !== 'Tab') hide()
  }
  range = selectedRange(view)
  doc.addEventListener('pointermove', hover, { capture: true, signal })
  doc.addEventListener('pointerup', hover, { capture: true, signal })
  doc.addEventListener('pointerdown', event => {
    if (!handle.contains(event.target as Node)) stop()
  }, { capture: true, signal })
  doc.addEventListener('pointerout', event => {
    if (!drag && !event.relatedTarget && !dismiss) dismiss = win.setTimeout(hide, 320)
  }, { signal })
  doc.addEventListener('scroll', event => {
    if (drag) {
      if (!frame) frame = win.requestAnimationFrame(paint)
    } else if (candidate && (event.target === scroller || event.target === root)) {
      // Shrinking the last rows can reduce scrollTop while the size dialog
      // closes. Keep a pending reveal and remeasure an already visible grip.
      if (!handle.hidden) position()
    } else hide()
  }, { capture: true, signal })
  win.addEventListener('keydown', key, { capture: true, signal })
  win.addEventListener('resize', stop, { signal })
  win.addEventListener('blur', stop, { signal })
  handle.addEventListener('pointerdown', begin)
  handle.addEventListener('contextmenu', event => {
    event.preventDefault()
    if (drag || !candidate || candidate.separated || !available()) return
    const target = candidate.selection
    hide()
    openMenu(target, { x: event.clientX, y: event.clientY })
  })
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', release)
  handle.addEventListener('pointercancel', stop)
  handle.addEventListener('lostpointercapture', stop)
  editor.on('transaction', changed)
  return () => {
    stop()
    events.abort()
    editor.off('transaction', changed)
    handle.remove()
    layer.remove()
  }
}
