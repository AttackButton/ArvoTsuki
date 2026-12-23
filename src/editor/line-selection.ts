import { Extension } from '@tiptap/core'
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model'
import { AllSelection, NodeSelection, Plugin, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import type { Mappable } from '@tiptap/pm/transform'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { isMediaHead, isMovableHead, markerPeers } from './list-depth'
import { taskCheckboxBefore, taskReplacesMarker } from './list-task-checkbox'
import { caretNear, extendMediaSelection, isBlockMedia, isMedia, lastMediaPick, mediaAtTarget, MediaRangeSelection } from './media-range-selection'
import { trackMediaSelection } from './media-selection-pointer'
import { rememberSelectionClear } from './selection-history'
import { canSelect, focusSelection } from './selection-focus'
import { DisjointTextSelection, startsTextLine, type TextSpan } from './disjoint-text-selection'
import { keyboardTextRange, stepMarkerSelection } from './keyboard-marker-selection'
import { addDraggedSpan, markerBoundaryAt, MarkerTextSelection, spanForTextSelection, textMarkerDecoration, textSelectionForSpan, trackMarkerTextDrag } from './marker-text-selection'
import { inlineLineBreaks, logicalLineAt, textOnly, toggleTextAt } from './text-lines'
export { inlineLineBreaks } from './text-lines'

export const EDIT_ORDINAL_EVENT = 'folio-edit-ordinal'

const isLine = (node: PMNode | null) =>
  node?.type.name === 'paragraph' || node?.type.name === 'heading'

// Keep a native editing caret. Only block commands consume the extra
// positions. A bookmark lets ProseMirror restore them with the relevant undo
// event. Ordinary typing and cursor movement create plain text selections.
class PickedLinesSelection extends TextSelection {
  constructor($anchor: ResolvedPos, $head: ResolvedPos, readonly positions: readonly number[], readonly markers: boolean) {
    super($anchor, $head)
  }

  getBookmark() {
    return new PickedLinesBookmark(this.anchor, this.head, this.positions, this.markers)
  }
}

class PickedLinesBookmark {
  constructor(readonly anchor: number, readonly head: number, readonly positions: readonly number[], readonly markers: boolean) {}

  map(mapping: Mappable): PickedLinesBookmark {
    const positions: number[] = []
    for (const pos of this.positions) {
      const mapped = mapping.mapResult(pos, 1)
      if (!mapped.deleted) positions.push(mapped.pos)
    }
    return new PickedLinesBookmark(mapping.map(this.anchor), mapping.map(this.head), positions, this.markers)
  }

  resolve(doc: PMNode) {
    const selection = TextSelection.between(doc.resolve(this.anchor), doc.resolve(this.head))
    const positions = this.positions.filter((pos) => isLine(doc.nodeAt(pos)))
    return selection instanceof TextSelection && positions.length
      ? new PickedLinesSelection(selection.$anchor, selection.$head, positions, this.markers)
      : selection
  }
}

export function pickedLinePositions(state: Pick<EditorState, 'selection'>): readonly number[] {
  return state.selection instanceof PickedLinesSelection ? state.selection.positions : []
}

// Picking lines or markers can leave the native text selection collapsed.
export function hasSelection(state: Pick<EditorState, 'selection'>): boolean {
  return !state.selection.empty || pickedLinePositions(state).length > 0
}

export function hasPickedMarkers(state: Pick<EditorState, 'selection'>): boolean {
  return state.selection instanceof PickedLinesSelection && state.selection.markers
}

export function setPickedLines(tr: Transaction, positions: readonly number[], markers = false): Transaction {
  const { selection, storedMarks } = tr
  if (!(selection instanceof TextSelection)) return tr
  const { $anchor, $head } = selection
  tr.setSelection(positions.length
    ? new PickedLinesSelection($anchor, $head, positions, markers)
    : new TextSelection($anchor, $head))
  if (storedMarks) tr.setStoredMarks(storedMarks)
  return tr
}

export function selectedLines(state: Pick<EditorState, 'doc' | 'selection'>, firstLinesOnly = false): readonly number[] {
  const picked = pickedLinePositions(state)
  if (picked.length) return picked
  const { selection, doc } = state
  // Only the first logical line of a textblock can already own a marker.
  // A caret just before its first inline break still belongs to that line.
  function includesFirstLine(node: PMNode, pos: number, from: number) {
    if (!firstLinesOnly || from <= pos + 1) return true
    const firstBreak = inlineLineBreaks(node).next().value
    return !firstBreak || from <= pos + 1 + firstBreak.offset
  }
  if (selection instanceof NodeSelection && isMediaHead(selection.$from.parent, selection.$from.index())) {
    return [selection.$from.start()]
  }
  if (selection.from === selection.to) {
    const { $from } = selection
    return isLine($from.parent) && includesFirstLine($from.parent, $from.before(), $from.pos) ? [$from.before()] : []
  }
  const positions = new Set<number>()
  for (const { $from, $to } of selection.ranges) {
    doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (!node.isTextblock) return true
      // A range ending at offset zero excludes that final paragraph. Empty
      // paragraphs strictly between the endpoints are included.
      if (isLine(node) && pos + 1 < $to.pos && includesFirstLine(node, pos, $from.pos)) positions.add(pos)
      return false
    })
  }
  return [...positions]
}

export function clearNoteSelection(view: EditorView, remember = true) {
  const { selection, tr } = view.state
  if (pickedLinePositions(view.state).length) setPickedLines(tr, [])
  else if (selection instanceof CellSelection)
    tr.setSelection(Selection.near(tr.doc.resolve(selection.$headCell.pos + 1)))
  else if (!selection.empty) tr.setSelection(caretNear(selection))
  else return false
  view.dispatch(remember ? rememberSelectionClear(tr) : tr.setMeta('preserveReadingPosition', true))
  return true
}

function selectionOverlayOpen(view: EditorView) {
  // PDF and website cards keep their unopened preview menus in the DOM.
  const overlays = view.dom.ownerDocument.querySelectorAll<HTMLElement>('dialog[open], .popup, .note-search, .find-apply, [popover]')
  return [...overlays].some(element => !element.hidden && !element.closest('[data-leaving]') &&
    (!element.hasAttribute('popover') || element.matches(':popover-open')) && (element.checkVisibility?.() ?? true))
}

function clearPicks(view: EditorView) {
  const { selection } = view.state
  if (selection instanceof DisjointTextSelection ||
      selection instanceof TextSelection && selection.from === selection.to) return clearNoteSelection(view, false)
  return false
}

// The ::before box targets its li. A short marker sits outside the li,
// while a long one occupies only the start of a separate line inside it.
export function clickedMarker(event: MouseEvent) {
  const item = event.target
  if (!(item instanceof HTMLElement) || !item.matches('li[data-list-marker]')) return null
  if (item.hasAttribute('data-task-checked') && taskReplacesMarker(item)) return null
  const box = item.getBoundingClientRect()
  if (!item.hasAttribute('data-long-list-marker')) {
    if (event.clientX < box.left) return item.firstElementChild
    if (!item.hasAttribute('data-task-checked') || !taskCheckboxBefore(item)) return null
    // A leading checkbox can push the end of a wide number inside the li.
    // Its sibling rows and its own children keep their original left edge.
    const picked = item.querySelector(':scope > .marker-line-picked')
    const marker = getComputedStyle(item, picked || item.classList.contains('text-marker-selected') ? '::after' : '::before')
    const zoom = item.currentCSSZoom || 1
    const top = box.top + (parseFloat(marker.top) || 0) * zoom
    return event.clientX < box.right - parseFloat(marker.right) * zoom &&
      event.clientY >= top && event.clientY < top + parseFloat(marker.height) * zoom ? item.firstElementChild : null
  }
  const marker = getComputedStyle(item, '::before')
  const zoom = item.currentCSSZoom
  return event.clientX < box.left + parseFloat(marker.width) * zoom && event.clientY < box.top + parseFloat(marker.height) * zoom
    ? item.firstElementChild : null
}

function markerGroupPositions(state: EditorState, pos: number, extend: boolean) {
  const peers = markerPeers(state.doc, pos)
  if (!hasPickedMarkers(state)) return peers

  // The caret stays on the last clicked marker, even if Ctrl removed it.
  const { $head } = state.selection
  if (!extend && !peers.includes($head.before())) return peers

  const picked = new Set(pickedLinePositions(state))
  if (extend && peers.some(peer => picked.has(peer))) {
    if (picked.has(pos)) picked.delete(pos)
    else picked.add(pos)
  } else if (!extend && peers.every(peer => picked.has(peer))) {
    for (const peer of peers) picked.delete(peer)
    picked.add(pos)
  } else {
    for (const peer of peers) picked.add(peer)
  }
  return [...picked].sort((a, b) => a - b)
}

function pickMarker(state: EditorState, caret: TextSelection, extend: boolean) {
  const pos = caret.$head.before()
  const tr = state.tr.setSelection(caret)
  // Once text or individual lines are selected, a marker toggles just its
  // own line. Marker-only selections still add their whole peer group.
  if (extend && !hasPickedMarkers(state)) {
    const lines = pickedLinePositions(state)
    if (lines.length) return setPickedLines(tr, lines.includes(pos)
      ? lines.filter(line => line !== pos) : [...lines, pos])
    const spans = previousSpans(state)
    if (spans.length) {
      const selected = toggleTextAt(caret.$head, spans, pickedLineSpan(state.doc, pos))
      if (selected) return tr.setSelection(selected)
    }
  }
  return setPickedLines(tr, markerGroupPositions(state, pos, extend), true)
}

function markerCursor(view: EditorView, line: Element) {
  const pos = view.posAtDOM(line, 0) - 1
  const { doc, selection } = view.state
  if (pos < 0 || !isLine(doc.nodeAt(pos))) return null
  // Keep the caret's column when the marker belongs to the line being edited.
  let cursor = pos + 1
  if (selection.empty && selection.$head.depth > 0 && selection.$head.before() === pos) {
    const firstBreak = inlineLineBreaks(selection.$head.parent).next().value
    if (!firstBreak || selection.$head.parentOffset <= firstBreak.offset) cursor = selection.head
  }
  return TextSelection.create(doc, cursor)
}

export function editOrdinalAt(view: EditorView, line: Element): boolean {
  if (!view.editable || !view.dom.contains(line) || line.closest('ol, ul')?.tagName !== 'OL') return false
  const caret = markerCursor(view, line)
  if (!caret) return false
  view.dispatch(view.state.tr.setSelection(caret))
  view.focus()
  view.dom.dispatchEvent(new Event(EDIT_ORDINAL_EVENT))
  return true
}

function handleMarker(view: EditorView, event: MouseEvent) {
  if (event.button !== 0 || event.shiftKey || event.altKey) return false
  const extend = event.ctrlKey || event.metaKey
  const line = clickedMarker(event)
  if (!line) return false
  if (event.type === 'dblclick') {
    if (extend || !editOrdinalAt(view, line)) return false
  } else {
    const caret = markerCursor(view, line)
    if (!caret) return false
    const tr = pickMarker(view.state, caret, extend)
    focusSelection(view)
    view.dispatch(tr)
  }
  event.preventDefault()
  return true
}

export function pickedLineSpan(doc: PMNode, pos: number): TextSpan {
  const line = doc.nodeAt(pos)!
  if (!line.content.size) {
    const $line = doc.resolve(pos)
    const media = $line.index() === 0 && isMovableHead($line.parent, 1) ? $line.parent.child(1) : undefined
    return { from: pos, to: pos + line.nodeSize + (media?.nodeSize ?? 0), wholeBlock: true }
  }
  const end = inlineLineBreaks(line).next().value?.offset ?? line.content.size
  return { from: pos + 1, to: pos + 1 + end, fromParts: { marker: true, task: true } }
}

function previousSpans(state: EditorState): readonly TextSpan[] {
  const picked = pickedLinePositions(state)
  if (picked.length) return picked.map(pos => pickedLineSpan(state.doc, pos))
  const sel = state.selection
  if (sel instanceof NodeSelection && isMedia(sel.node) || sel instanceof MediaRangeSelection || sel instanceof AllSelection)
    return sel.empty ? [] : [{ from: sel.from, to: sel.to, wholeBlock: sel instanceof NodeSelection ? sel.node.isBlock : true }]
  return sel instanceof DisjointTextSelection ? sel.spans :
    sel instanceof TextSelection && !sel.empty ? [spanForTextSelection(sel)] : []
}

function selectTextOnly(view: EditorView, pos: number, event: MouseEvent, wholeLine: boolean) {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
      !(event.target instanceof Element) || event.target.closest('button, label, input, img, figure')) return false
  const { doc, selection, tr } = view.state
  const cursor = doc.resolve(pos)
  if (!isLine(cursor.parent)) return false
  // Keep ProseMirror's own double-click word and drag behavior. Only the
  // boundary before the first character needs an explicit prefix choice.
  if (wholeLine) {
    const { from, to } = logicalLineAt(cursor)
    tr.setSelection(new MarkerTextSelection(doc.resolve(from), doc.resolve(to), textOnly))
  } else {
    if (!(selection instanceof TextSelection) || selection.empty || !selection.$from.sameParent(cursor) ||
        !startsTextLine(selection.$from)) return false
    tr.setSelection(new MarkerTextSelection(selection.$from, selection.$to, textOnly))
  }
  view.dispatch(tr.setMeta('pointer', true))
  return true
}

interface ClickGesture {
  cancelDrag: () => void
  firstClick?: { doc: PMNode; spans: readonly TextSpan[] }
}

function pickLine(view: EditorView, event: MouseEvent, gesture: ClickGesture) {
  gesture.cancelDrag()
  const { firstClick } = gesture
  gesture.firstClick = undefined
  if (event.button !== 0) return false
  if (extendMediaSelection(view, event)) return true
  if (handleMarker(view, event)) return true
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) {
    clearPicks(view)
    return false
  }
  if (!(event.target instanceof Element) || event.target.closest('button, label, input'))
    return false
  const link = event.target.closest('a[href]')
  if (link && event.target.matches('img[data-page-image]')) return false
  const line = event.target.closest('p, h1, h2, h3, h4, h5, h6')
  if (!line || !view.dom.contains(line)) return false
  const { state } = view
  const start = view.posAtDOM(line, 0) - 1
  const node = start >= 0 ? state.doc.nodeAt(start) : null
  if (!node || !isLine(node)) return false
  const previous = pickedLinePositions(state)
  const focused = view.hasFocus()
  const hit = markerBoundaryAt(view, event)
  const cursor = Math.max(start + 1, Math.min(hit?.pos ?? start + 1, start + node.nodeSize - 1))
  const spans = previousSpans(state)
  event.preventDefault()
  focusSelection(view)
  const doc = view.dom.ownerDocument
  let dragged = false
  const move = (e: MouseEvent) => {
    if (view.state.doc !== state.doc) { cancel(); return }
    if (!dragged && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 3) return
    const next = markerBoundaryAt(view, e)
    if (!next) return
    const picked = addDraggedSpan(state.doc, spans, { pos: cursor, parts: hit?.parts }, next)
    if (!picked) return
    dragged = true
    if (!picked.eq(view.state.selection)) view.dispatch(view.state.tr.setSelection(picked))
    e.preventDefault()
  }
  const up = (e: MouseEvent) => {
    move(e)
    cancel()
    if (dragged || view.state.doc !== state.doc) return
    if (link) {
      if (e.target instanceof Element && e.target.closest('a[href]') === link)
        view.someProp('handleClick', handle => handle(view, cursor, e))
      return
    }
    // The first click has already toggled a word, possibly clearing the
    // last range. Interpret the double click against the original selection.
    const double = event.detail === 2 && firstClick?.doc === state.doc
    if (double || (!previous.length && spans.length)) {
      if (event.detail === 1) gesture.firstClick = { doc: state.doc, spans }
      const selection = toggleTextAt(state.doc.resolve(cursor), double ? firstClick.spans : spans, double, hit?.affinity)
      if (selection) view.dispatch(view.state.tr.setSelection(selection).setMeta('pointer', true))
      return
    }
    const positions = new Set(previous.length || !focused ? previous : selectedLines(state))
    if ((previous.length || !state.selection.empty) && positions.has(start)) positions.delete(start)
    else positions.add(start)
    const tr = view.state.tr.setSelection(TextSelection.create(state.doc, cursor))
    view.dispatch(setPickedLines(tr, [...positions]))
  }
  const cancel = () => {
    doc.removeEventListener('mousemove', move)
    doc.removeEventListener('mouseup', up)
    doc.defaultView?.removeEventListener('blur', cancel)
    gesture.cancelDrag = () => {}
  }
  doc.addEventListener('mousemove', move)
  doc.addEventListener('mouseup', up)
  doc.defaultView?.addEventListener('blur', cancel)
  gesture.cancelDrag = cancel
  return true
}

export const LineSelection = Extension.create({
  name: 'folioLineSelection',
  priority: 1100,
  addProseMirrorPlugins() {
    const gesture: ClickGesture = { cancelDrag: () => {} }
    let extendingKey: string | undefined
    return [new Plugin<number | null>({
      key: lastMediaPick,
      state: {
        init: () => null,
        apply(tr, last) {
          // Adjacent Ctrl picks merge into a single range. Its head no longer
          // identifies the object that was clicked most recently.
          const clicked = tr.getMeta(lastMediaPick)
          if (clicked !== undefined) return clicked
          if (last === null || tr.selectionSet && !tr.docChanged) return null
          const next = tr.mapping.mapResult(last)
          return next.deleted ? null : next.pos
        },
      },
      view(view) {
        const doc = view.dom.ownerDocument
        const stopMedia = trackMediaSelection(view, previousSpans)
        const stopTracking = trackMarkerTextDrag(view, previousSpans)
        const outside = (event: PointerEvent) => {
          const target = event.target
          // Only the margin of this page dismisses its markers. A click on a
          // tab or the tree may be about to save the outgoing selection.
          if (!canSelect(view) || !hasPickedMarkers(view.state) || !(target instanceof Element)) return
          const page = view.dom.closest('article') ?? doc.body
          if (page.contains(target) && !view.dom.contains(target) &&
            !target.closest('[role=toolbar], [data-editor-toolbar-popup]')) clearPicks(view)
        }
        doc.addEventListener('pointerdown', outside, true)
        return { destroy() {
          gesture.cancelDrag()
          stopMedia()
          stopTracking()
          doc.removeEventListener('pointerdown', outside, true)
        } }
      },
      props: {
        handleDOMEvents: {
          focus(view, event) {
            // Returning through other cards' controls can leave the native
            // range at the old text caret. Restore the actual selection.
            const { selection } = view.state
            if (view.editable && selection instanceof NodeSelection && isMedia(selection.node) &&
                mediaAtTarget(view, event.relatedTarget)) view.focus()
            return false
          },
          mousedown(view, event) {
            extendingKey = undefined
            return pickLine(view, event, gesture)
          },
          dblclick: handleMarker,
        },
        handleDoubleClick: (view, pos, event) => selectTextOnly(view, pos, event, false),
        handleTripleClick: (view, pos, event) => selectTextOnly(view, pos, event, true),
        createSelectionBetween(view, anchor, head) {
          const key = extendingKey
          extendingKey = undefined
          if (key && anchor.doc === view.state.doc) {
            const range = keyboardTextRange(view, anchor, head, key)
            if (range) return range
          }
          if (anchor.pos === head.pos) return null
          const [from, to] = anchor.pos < head.pos ? [anchor, head] : [head, anchor]
          if (isBlockMedia(from.nodeAfter) || isBlockMedia(to.nodeBefore))
            return new MediaRangeSelection(anchor, head)
          return null
        },
        handleClickOn(view, _pos, node, nodePos, event, direct) {
          // The first block atom may already be selected when a page opens.
          // Chromium focuses the next editable paragraph on mousedown. Sync
          // the native range even when the model already selects the object.
          if (!direct || !node.isAtom || !NodeSelection.isSelectable(node) ||
              event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
              (event.target instanceof Element && event.target.closest('a'))) return false
          const object = NodeSelection.create(view.state.doc, nodePos)
          if (!object.eq(view.state.selection))
            view.dispatch(view.state.tr.setSelection(object).setMeta('pointer', true))
          focusSelection(view)
          return true
        },
        handleKeyDown(view, event) {
          extendingKey = undefined
          gesture.firstClick = undefined
          if (event.key === 'Escape') return !event.ctrlKey && !event.metaKey && !event.shiftKey &&
            !event.altKey && !event.isComposing && !view.composing && !event.defaultPrevented &&
            (!event.target || event.target === view.dom) && !selectionOverlayOpen(view) && clearNoteSelection(view)
          const { selection } = view.state
          if (!(selection instanceof TextSelection) || pickedLinePositions(view.state).length ||
              event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return false
          if (stepMarkerSelection(view, event, selection)) return true
          if (event.key === 'Home' || event.shiftKey && ['End', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key))
            extendingKey = event.key
          return false
        },
        decorations(state) {
          if (state.selection instanceof DisjointTextSelection) {
            const decorations: Decoration[] = []
            for (const span of state.selection.spans) {
              const range = textSelectionForSpan(state.doc, span)
              decorations.push(Decoration.inline(span.from, span.to, { class: 'text-range-picked' }))
              state.doc.nodesBetween(span.from, span.to, (node, pos) => {
                if (isMedia(node)) {
                  decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'media-range-selected' }))
                  return
                }
                const marker = textMarkerDecoration(node, pos, range)
                if (marker) decorations.push(marker)
              })
            }
            return DecorationSet.create(state.doc, decorations)
          }
          const picks = pickedLinePositions(state)
          if (!picks.length) {
            const { selection } = state
            if (selection.empty || selection instanceof NodeSelection) return null
            const decorations: Decoration[] = []
            state.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
              if (isMedia(node)) {
                decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'media-range-selected' }))
              } else if (selection instanceof TextSelection || selection instanceof AllSelection) {
                const marker = textMarkerDecoration(node, pos, selection)
                if (marker) decorations.push(marker)
              }
            })
            return decorations.length ? DecorationSet.create(state.doc, decorations) : null
          }
          const cls = hasPickedMarkers(state) ? 'marker-line-picked' : 'heading-line-picked'
          return DecorationSet.create(state.doc, picks.map((pos) =>
            Decoration.node(pos, pos + state.doc.nodeAt(pos)!.nodeSize, { class: cls }),
          ))
        },
      },
    })]
  },
})
