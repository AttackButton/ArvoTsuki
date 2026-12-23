import { Extension } from '@tiptap/core'
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model'
import { NodeSelection, Plugin, Selection, TextSelection, type EditorState } from '@tiptap/pm/state'
import { cellAround, CellSelection, TableMap } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { hiddenHeadingSections } from './heading-fold'
import { pickedLinePositions } from './line-selection'
import { continueCellList, pending } from './pending-list'
import { editorBindings, keyboardAction } from './shortcut-map'
import { tableDeletion } from './table-batch'
import { TableGap, gapKey, writeInGap } from './table-gap'
import { leaveTable } from './table-paragraph'
import { deletionShortcutTarget, requestTableTool } from './table-ranges'
import { insertAxis, tableReference, type TableAxis } from './table-structure'
import { logicalLineAt } from './text-lines'
export { leaveTable } from './table-paragraph'

type Direction = 1 | -1
type VerticalGoal = { doc: PMNode; pos: number; column: number; x: number }

function editingCell(state: EditorState) {
  const sel = state.selection
  if (!(sel instanceof TextSelection) || sel.ranges.length > 1 || pickedLinePositions(state).length) return
  const cell = cellAround(sel.$head)
  return cell && (sel.empty || cellAround(sel.$anchor)?.pos === cell.pos) ? cell : undefined
}

function emptyParagraphCell(cell: PMNode) {
  return cell.childCount === 1 && cell.firstChild?.type.name === 'paragraph' && !cell.firstChild.content.size
}

function emptyAxis(state: EditorState, axis: TableAxis) {
  const ref = tableReference(state)
  if (!ref || state.storedMarks?.length) return
  const row = axis === 'row'
  if (row ? ref.column !== 0 : ref.row !== 0) return
  const table = state.doc.nodeAt(ref.tablePos)!
  const { map, width, height } = TableMap.get(table)
  if ((row ? height : width) === 1) return
  // Include cells spanning into the axis. Headers and dimensions belong to
  // the grid, but even one space or a styled paragraph must be preserved.
  const blank = state.schema.nodes.paragraph.create()
  for (let i = 0; i < (row ? width : height); i++) {
    const slot = row ? ref.row * width + i : i * width + ref.column
    const cell = table.nodeAt(map[slot])!
    const { backgroundColor, align, verticalAlign, rotation, hiddenBorders, visualGroup } = cell.attrs
    if (backgroundColor || align || verticalAlign || rotation || hiddenBorders || visualGroup ||
        cell.childCount !== 1 || !blank.eq(cell.firstChild!)) return
  }
  return ref
}

// A merged cell occupies several slots but appears once in reading order.
function readingNeighbor(cell: ResolvedPos, direction: Direction) {
  const start = cell.start(-1)
  const ordered = [...new Set(TableMap.get(cell.node(-1)).map)]
  const next = ordered[ordered.indexOf(cell.pos - start) + direction]
  return next === undefined ? undefined : start + next
}

function tab(view: EditorView, cell: ResolvedPos, direction: Direction, repeat: boolean) {
  const next = readingNeighbor(cell, direction)
  if (next !== undefined) enterCell(view, next)
  else if (direction < 0) {
    const before = Selection.findFrom(view.state.doc.resolve(cell.before(-1)), -1)
    if (before) view.dispatch(view.state.tr.setSelection(before).scrollIntoView())
  } else if (!repeat) insertAxis(view, 'row', 'end', 1, true, undefined, true)
}

function cellEdge(doc: PMNode, pos: number, direction: Direction) {
  const end = pos + doc.nodeAt(pos)!.nodeSize
  const inside = doc.resolve(direction === 1 ? pos + 1 : end - 1)
  const selection = Selection.findFrom(inside, direction, true)
  if (selection && selection.from > pos && selection.to < end) return selection
  // A cell can consist solely of a block attachment without a paragraph.
  const atom = Selection.findFrom(inside, direction)
  if (atom && atom.from > pos && atom.to < end) return atom
}

function enterCell(view: EditorView, pos: number, direction: Direction = 1) {
  const selection = cellEdge(view.state.doc, pos, direction)
  if (selection) view.dispatch(view.state.tr.setSelection(selection).scrollIntoView())
}

// Ctrl+End from outside a table and the second press inside it must agree.
// A rowspan can put the bottom-right cell earlier in document order.
export function noteEnd(state: EditorState) {
  const { doc } = state
  const last = doc.lastChild
  const end = last?.type.spec.tableRole === 'table'
    ? cellEdge(doc, doc.content.size - last.nodeSize + 1 + TableMap.get(last).map.at(-1)!, -1)
    : Selection.atEnd(doc)
  if (!end) return
  // A selection inside a hidden body would expand it. The outermost
  // folded heading is the last visible text in that case.
  const folded = hiddenHeadingSections(state).find(s => s.body <= end.from && end.from < s.end)
  if (folded) return TextSelection.create(doc, folded.caret)
  if (end instanceof TextSelection) return end
}

function jumpToEdge(view: EditorView, cell: ResolvedPos, end: boolean, rowOnly: boolean) {
  const { doc, selection } = view.state
  const map = TableMap.get(cell.node(-1))
  // Resolve the grid slot even when its cell starts in an earlier row.
  const row = rowOnly ? cell.index(-1) : end ? map.height - 1 : 0
  const offset = map.map[row * map.width + (end ? map.width - 1 : 0)]
  let target = cellEdge(doc, cell.start(-1) + offset, end ? -1 : 1)
  if (!target) return
  if (!rowOnly && selection.eq(target)) target = end ? noteEnd(view.state) : Selection.atStart(doc)
  if (target) view.dispatch(view.state.tr.setSelection(target).scrollIntoView())
}

function neighbor(cell: ResolvedPos, direction: Direction, column?: number) {
  const start = cell.start(-1)
  const map = TableMap.get(cell.node(-1))
  const rect = map.findCell(cell.pos - start)
  const row = direction > 0 ? rect.bottom : rect.top - 1
  if (row < 0 || row >= map.height) return
  return start + map.map[row * map.width + (column ?? rect.left)]
}

// Search the rendered textblock, including automatic wrapping. Measuring
// only logarithmically many positions avoids scanning long pasted cells.
function adjacentLine(view: EditorView, head: ResolvedPos, direction: Direction, y: number) {
  const edge = direction > 0 ? head.end() : head.start()
  const beyond = (pos: number) => {
    const box = view.coordsAtPos(pos)
    return direction > 0 ? box.top > y : box.bottom < y
  }
  if (edge === head.pos || !beyond(edge)) return
  let low = 1, high = Math.abs(edge - head.pos)
  while (low < high) {
    const mid = (low + high) >> 1
    if (beyond(head.pos + mid * direction)) high = mid
    else low = mid + 1
  }
  return head.pos + low * direction
}

// Let Chromium choose the grapheme boundary on the target line. If that
// line is outside the viewport, hit testing can return a toolbar or null.
function closestX(view: EditorView, target: ResolvedPos, x: number) {
  const box = view.coordsAtPos(target.pos)
  const y = (box.top + box.bottom) / 2
  const bounds = (view.nodeDOM(target.before()) as HTMLElement | null)?.getBoundingClientRect()
  const left = bounds ? Math.max(bounds.left + 1, Math.min(bounds.right - 1, x)) : x
  const hit = view.posAtCoords({ left, top: y })
  const from = target.start(), to = target.end()
  const onLine = (rect: typeof box) => rect.top <= y && y <= rect.bottom
  if (hit && hit.pos >= from && hit.pos <= to && onLine(view.coordsAtPos(hit.pos))) return hit.pos
  let low = from, high = to
  while (low < high) {
    const mid = (low + high) >> 1
    const point = view.coordsAtPos(mid)
    if (point.bottom < y || (onLine(point) && point.left < x)) low = mid + 1
    else high = mid
  }
  let best = target.pos, distance = Math.abs(box.left - x)
  for (const pos of [low - 1, low]) {
    if (pos < from) continue
    const point = view.coordsAtPos(pos)
    if (onLine(point) && Math.abs(point.left - x) < distance) {
      best = pos
      distance = Math.abs(point.left - x)
    }
  }
  return best
}

function outsideTable(view: EditorView, cell: ResolvedPos, direction: Direction, x?: number) {
  const { doc, selection, tr } = view.state
  const boundary = doc.resolve(direction < 0 ? cell.before(-1) : cell.after(-1))
  // findFrom walks into the first/last cell of an adjacent table, as well
  // as into lists and other containers that don't have a direct text caret.
  let next = Selection.findFrom(boundary, direction)
  if (!next || next instanceof NodeSelection) {
    next = new TableGap(next?.$from ?? boundary, selection.head, direction, !!next)
  } else if (!cellAround(next.$head)) {
    const target = next.$head
    const inline = direction < 0 ? target.nodeBefore : target.nodeAfter
    if (inline?.type.name === 'image') {
      next = TextSelection.create(doc, target.pos - (direction < 0 ? inline.nodeSize : 0))
    } else if (x !== undefined) {
      next = TextSelection.create(doc, closestX(view, target, x))
    }
  }
  view.dispatch(tr.setSelection(next).scrollIntoView())
}

function vertical(view: EditorView, cell: ResolvedPos, direction: Direction, goal?: VerticalGoal) {
  const { doc, selection: { $head } } = view.state
  const start = cell.start(-1)
  const table = view.nodeDOM(start - 1) as HTMLElement | null
  const left = (table?.getBoundingClientRect().left ?? 0) - (table?.scrollLeft ?? 0) * (table?.currentCSSZoom || 1)
  const measured = typeof view.dom.ownerDocument.createRange().getClientRects === 'function'
  const cursor = measured && view.coordsAtPos($head.pos)
  const previous = goal?.pos === $head.pos && goal.doc === doc ? goal : undefined
  const column = previous?.column ?? TableMap.get(cell.node(-1)).colCount(cell.pos - start)
  const x = previous?.x ?? (cursor ? cursor.left - left : $head.parentOffset)
  let pos = cursor ? adjacentLine(view, $head, direction, (cursor.top + cursor.bottom) / 2) :
    logicalLineAt($head)[direction < 0 ? 'before' : 'after']
  if (pos === undefined) {
    const edge = direction < 0 ? $head.before() : $head.after()
    const block = Selection.findFrom(doc.resolve(edge), direction, true)
    if (block && cellAround(block.$head)?.pos === cell.pos) pos = block.head
    else {
      const next = neighbor(cell, direction, column)
      if (next === undefined) {
        outsideTable(view, cell, direction, cursor ? left + x : undefined)
        return
      }
      const selection = cellEdge(doc, next, direction)
      if (!selection) return previous
      if (!(selection instanceof TextSelection)) {
        view.dispatch(view.state.tr.setSelection(selection).scrollIntoView())
        return
      }
      pos = selection.head
    }
  }
  const target = doc.resolve(pos)
  if (cursor) pos = closestX(view, target, left + x)
  else {
    const { from, to } = logicalLineAt(target)
    pos = Math.min(to, from + x)
  }
  view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, pos)).scrollIntoView())
  return { doc, pos, x, column }
}

function composing(view: EditorView, event: KeyboardEvent) {
  return view.composing || event.isComposing || event.keyCode === 229
}

export const TableKeys = Extension.create({
  name: 'noteTableKeys',
  priority: 1300,
  addProseMirrorPlugins() {
    let goal: VerticalGoal | undefined
    let pendingDelete: { state: EditorState; axis: TableAxis } | 'held' | undefined
    const reset = () => {
      pendingDelete = undefined
      goal = undefined
      return false
    }
    return [new Plugin({ props: {
      attributes({ selection }): Record<string, string> {
        if (selection instanceof TableGap) return { 'data-table-gap': selection.besideObject ? 'object' : 'line' }
        return {}
      },
      handleTextInput: (view, _from, _to, text) => writeInGap(view, text),
      handleDOMEvents: {
        pointerdown: reset,
        blur: reset,
        beforeinput(view, event) {
          if (event.target !== view.dom || event.isComposing || event.inputType !== 'insertText' ||
              !event.data || !writeInGap(view, event.data)) return false
          event.preventDefault()
          return true
        },
        keydown(view, event) {
          // Stop lower-priority shortcuts without cancelling the IME, a
          // control's native event or focus traversal before the first block.
          if (composing(view, event)) {
            pendingDelete = undefined
            return !!editingCell(view.state)
          }
          if (event.target !== view.dom) return (event.key === 'Enter' || event.key === 'Tab' ||
            event.key.startsWith('Arrow')) && !!editingCell(view.state)
          // Releasing Alt first must not turn a held shortcut into a plain
          // Delete on the new cell or on a still-active table selection.
          if (event.repeat && event.key === 'Delete' && pendingDelete === 'held') {
            event.preventDefault()
            return true
          }
          if (event.key !== 'Tab' || !event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false
          const cell = editingCell(view.state)
          return !!cell && !cell.index() && !cell.index(-1) &&
            keyboardAction(event, editorBindings(view.state), 'table') === 'tablePreviousCell' &&
            !Selection.findFrom(view.state.doc.resolve(cell.before(-1)), -1)
        },
      },
      handleKeyDown: (view, event) => {
        const { key, shiftKey, altKey, repeat } = event
        const mod = event.ctrlKey || event.metaKey
        const plain = !mod && !altKey && !shiftKey
        const previous = pendingDelete
        // Modifiers can be released and pressed again between the two taps.
        if (!['Control', 'Meta', 'Alt', 'Shift'].includes(key)) pendingDelete = undefined
        if (!plain || (key !== 'ArrowUp' && key !== 'ArrowDown')) goal = undefined
        if (!view.editable || event.defaultPrevented || composing(view, event) ||
            (event.target && event.target !== view.dom) || event.getModifierState?.('AltGraph')) return false
        if (view.state.selection instanceof TableGap)
          return plain && gapKey(view, view.state.selection, key)
        const cell = editingCell(view.state)
        if (!cell && !(view.state.selection instanceof CellSelection) && !(repeat && previous)) return false
        const bindings = editorBindings(view.state)
        const action = keyboardAction(event, bindings, 'table')
        if (action === 'tableLeave' || action === 'tableLeaveBefore')
          return repeat || leaveTable(view, action === 'tableLeave' ? 1 : -1)
        if (action === 'tableDeleteCurrentRow' || action === 'tableDeleteCurrentColumn') {
          if (key === 'Delete') pendingDelete = 'held'
          if (repeat) return true
          const ref = tableReference(view.state)
          if (!ref) return false
          const axis = action === 'tableDeleteCurrentRow' ? 'row' : 'column'
          const reference = deletionShortcutTarget(view.state, ref, axis)
          if (reference) requestTableTool(view, { tool: 'delete', reference, axis })
          return true
        }
        const deleting = action === 'tableDeleteRow' || action === 'tableDeleteColumn'
        // Holding either press must never remove an axis or erase its neighbor.
        if (deleting && repeat && previous) {
          pendingDelete = 'held'
          return true
        }
        if (!cell) return false
        const { selection } = view.state
        if (deleting) {
          // Only the native Delete combinations may erase text or a word.
          if (!selection.empty || !emptyParagraphCell(cell.nodeAfter!)) return key !== 'Delete' || altKey || shiftKey
          if (repeat) return true
          const axis = action === 'tableDeleteRow' ? 'row' : 'column'
          const ref = emptyAxis(view.state, axis)
          if (!ref) return true
          if (previous && previous !== 'held' && previous.axis === axis && previous.state === view.state) {
            tableDeletion(view.state, ref, axis).run(view)
            pendingDelete = 'held'
          } else pendingDelete = { state: view.state, axis }
        } else if (action === 'tableStart' || action === 'tableEnd' || action === 'tableRowStart' || action === 'tableRowEnd') {
          // Holding a key at the table boundary must not jump out of the table.
          if (!repeat) jumpToEdge(view, cell, action === 'tableEnd' || action === 'tableRowEnd',
            action === 'tableRowStart' || action === 'tableRowEnd')
        } else if (action === 'tableNextCell' || action === 'tablePreviousCell') {
          tab(view, cell, action === 'tablePreviousCell' ? -1 : 1, repeat)
        } else if (action === 'tableInsertRow') {
          if (!repeat) insertAxis(view, 'row', 'after')
        } else if (action === 'tableNextRow') {
          const next = neighbor(cell, 1)
          if (next !== undefined) enterCell(view, next)
          else if (!repeat) insertAxis(view, 'row', 'end')
        } else if (action === 'tableBreak' || action === 'tableHardBreak') {
          // A profile created before the dedicated inline break may already
          // bind its default key to an editor command.
          if (action === 'tableHardBreak' && bindings?.tableHardBreak === undefined &&
              (keyboardAction(event, bindings) || keyboardAction(event, bindings, 'zoom'))) return false
          if (selection.$head.parent.type.spec.code) view.dispatch(view.state.tr.insertText('\n').scrollIntoView())
          else if (action === 'tableHardBreak') this.editor.chain().setMeta(pending, null).setHardBreak().run()
          else if (!continueCellList(this.editor)) this.editor.commands.setHardBreak()
        } else if (action === 'tableInsertColumnLeft' || action === 'tableInsertColumnRight') {
          if (!repeat) insertAxis(view, 'column', action === 'tableInsertColumnLeft' ? 'before' : 'after')
        } else if (plain && (key === 'ArrowLeft' || key === 'ArrowRight')) {
          const direction = key === 'ArrowLeft' ? -1 : 1
          const edge = cellEdge(view.state.doc, cell.pos, direction === -1 ? 1 : -1)
          if (selection.head !== edge?.head) return false
          // ProseMirror's table keymap can otherwise cross into another
          // cell when a backward range already ends on the left boundary.
          if (!selection.empty) view.dispatch(view.state.tr.setSelection(edge).scrollIntoView())
          else {
            const next = readingNeighbor(cell, direction)
            if (next === undefined) outsideTable(view, cell, direction)
            else if (emptyParagraphCell(cell.nodeAfter!)) enterCell(view, next, direction)
          }
        } else if (plain && selection.empty && (key === 'ArrowDown' || key === 'ArrowUp')) {
          goal = vertical(view, cell, key === 'ArrowDown' ? 1 : -1, goal)
        } else if (!action && !altKey && ((key === 'Enter' && mod !== shiftKey) || (key === 'Tab' && !mod) ||
            (key === 'Delete' && !shiftKey && selection.empty && emptyParagraphCell(cell.nodeAfter!)))) {
          // Don't fall through to the usual paragraph shortcuts (indent,
          // hard break) or join an empty cell on Delete. A replacement
          // command on the same shortcut still gets its normal turn.
          const replacement = keyboardAction(event, bindings)
          return (!replacement || replacement === keyboardAction(event)) && !keyboardAction(event, bindings, 'zoom')
        } else return false
        return true
      },
    } })]
  },
})
