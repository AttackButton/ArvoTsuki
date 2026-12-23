import { t } from '../i18n'
import { NodeSelection, TextSelection, type Selection, type Transaction } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { AttrStep } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'
import { DisjointTextSelection } from './disjoint-text-selection'
import { dragLineCount } from './drag-movement'
import { containsFoldedHeading, foldedLast, foldedRows } from './folded-movement'
import { hiddenHeadingSections } from './heading-fold'
import { pickedLinePositions } from './line-selection'
import { MAX_INDENT_LEVEL } from './list-depth'
import { selectedMedia } from './media-actions'
import { MediaRangeSelection, isMedia, mediaAtTarget } from './media-range-selection'
import { contentLeft, maxRowIndent, moveRight, moveStep } from './move-width'
import { rowEnd } from './moved-outline-blocks'
import { outlineAt, type OutlineLine } from './outline-movement'
import { currentTable, wholeTableSelected } from './selected-table'

export type MoveTarget = {
  selection: Selection
  element: HTMLElement
  label: string
  rows?: HTMLElement[]
  media?: HTMLElement[]
  separated?: boolean
}

// Use the same outside edges for the handle and the outline. The widest
// object need not be the first one, and each row can have its own indent.
export function moveTargetBounds({ element, rows, media }: MoveTarget) {
  if (rows && !media?.length) {
    // Measure each row separately. A single range spanning paragraphs also
    // includes the unused width of every fully enclosed block.
    const contents = element.ownerDocument.createRange()
    let left = Infinity, right = -Infinity
    for (const row of rows) {
      const paragraph = row.matches('p,h1,h2,h3,h4,h5,h6')
      if (paragraph) contents.selectNodeContents(row)
      const rect = paragraph ? contents.getBoundingClientRect() :
        (row.querySelector(':scope > table') ?? row).getBoundingClientRect()
      const start = rect.width ? rect.left : contentLeft(row)
      left = Math.min(left, start)
      right = Math.max(right, rect.width ? rect.right : start)
    }
    // Even consecutive empty lines have a draggable outline.
    return { left, right: Math.max(right, left + 12),
      top: rows[0].getBoundingClientRect().top, bottom: rows.at(-1)!.getBoundingClientRect().bottom }
  }
  let { top, right, left, bottom } = (media?.[0] ?? element).getBoundingClientRect()
  for (let i = 1; media && i < media.length; i++) {
    const rect = media[i].getBoundingClientRect()
    if (!rect.width) continue
    top = Math.min(top, rect.top)
    right = Math.max(right, rect.right)
    bottom = Math.max(bottom, rect.bottom)
    left = Math.min(left, rect.left)
  }
  return { top, right, left, bottom }
}

// An item may start with an empty paragraph required by the schema. Use its
// actual first line, never the enclosing <li> which also includes descendants.
function rowElement(view: EditorView, line: OutlineLine) {
  const start = line.pos + (line.headCount ? 1 : 0) + (line.headCount === 2 ? line.node.firstChild!.nodeSize : 0)
  const dom = view.nodeDOM(start)
  return dom instanceof HTMLElement ? dom : undefined
}

function rowElements(view: EditorView, lines: OutlineLine[], first: number, last: number,
  folds = foldedRows(lines, hiddenHeadingSections(view.state))) {
  const rows: HTMLElement[] = []
  for (let i = first; i <= last; i++) {
    const row = rowElement(view, lines[i])
    if (!row) return
    rows.push(row)
    i = folds[i]?.last ?? i
  }
  return rows
}

function mediaInRange(view: EditorView, from: number, to: number) {
  let media: HTMLElement[] | undefined = []
  view.state.doc.nodesBetween(from, to, (node, pos) => {
    if (!media) return false
    if (isMedia(node)) {
      const dom = view.nodeDOM(pos)
      if (dom instanceof HTMLElement) media.push(dom)
    } else if (node.isText) {
      if (node.text?.trim()) media = undefined
    } else if (pos >= from && (node.isLeaf || node.type.spec.tableRole === 'table')) {
      media = undefined
    }
  })
  return media
}

// Adjacent block cards merge into one span. Inline images in neighboring
// paragraphs stay in separate spans. Check the actual rows in both cases,
// ignoring wrapper tokens but never skipping an unselected empty paragraph.
function coversRows(selection: DisjointTextSelection, lines: OutlineLine[], first: number, last: number) {
  let index = 0
  for (let i = first; i <= last; i++) {
    const line = lines[i]
    const node = line.headCount ? line.node.child(line.headCount - 1) : line.node
    const end = rowEnd(line) - Number(node.isTextblock)
    const start = end - (node.isTextblock ? node.content.size : node.nodeSize)
    while (selection.spans[index]?.to <= start) index++
    const span = selection.spans[index]
    if (!span || span.from > start || span.to < end) return false
  }
  return true
}

export function selectedRange(view: EditorView): MoveTarget | undefined {
  const { selection } = view.state
  if (selection.empty || pickedLinePositions(view.state).length) return
  const picked = selection instanceof DisjointTextSelection
  const closed = hiddenHeadingSections(view.state)
  const selectedHead = selection instanceof TextSelection && selection.$from.sameParent(selection.$to) &&
    !selection.$from.parentOffset && closed.some(section => section.caret === selection.to)
  if (!picked && !selectedHead && !(selection instanceof MediaRangeSelection ||
    selection instanceof TextSelection && !selection.$from.sameParent(selection.$to))) return
  const objects = picked ? selectedMedia(view.state) : undefined
  if (objects && objects.length < 2) return
  const outline = outlineAt(selection, undefined, 'move', undefined, { closed })
  if (!outline) return
  const separated = picked && !coversRows(selection, outline.lines, outline.a, outline.b)
  const media = separated
    ? objects!.map(item => view.nodeDOM(item.pos)).filter((el): el is HTMLElement => el instanceof HTMLElement)
    : mediaInRange(view, picked ? selection.spans[0].from : selection.from, picked ? selection.spans.at(-1)!.to : selection.to)
  if (!selectedHead && outline.a === outline.b && (media?.length ?? 0) < 2) return
  const rows = rowElements(view, outline.lines, outline.a, outline.b)
  if (rows) return { selection, element: rows[0], rows, label: t('Mover seleção'), media, separated }
}

const tableSizes = new Set(['colwidth', 'rowHeight', 'tableWidth'])
const sizeAttributes = new Set(['width', 'height', 'widthPercent', 'halfSize', ...tableSizes])

// Attribute edits, including undo and redo, preserve the positions but
// replace the document. Never start a drag with the previous Selection.
export function resizedTarget(view: EditorView, tr: Transaction, range?: MoveTarget) {
  if (!tr.steps.every((step): step is AttrStep => step instanceof AttrStep && sizeAttributes.has(step.attr))) return
  const { selection } = view.state
  const selected = tr.steps.find(step => selection.ranges.some(({ $from, $to }) => step.pos >= $from.pos && step.pos < $to.pos))
  if (selected && range) return range
  const first = selected ?? tr.steps[0]
  if (!first) return
  // A page-wide sizing command has no single target under the pointer.
  if (!selected && !tableSizes.has(first.attr) && tr.steps.some(step => step.pos !== first.pos)) return
  const dom = view.nodeDOM(first.pos)
  if (!(dom instanceof HTMLElement)) return
  return objectTarget(view, dom.querySelector(':scope > table') ?? dom)
}

export function objectTarget(view: EditorView, target: Element): MoveTarget | undefined {
  const { state } = view
  if (pickedLinePositions(state).length || state.selection instanceof DisjointTextSelection ||
    state.selection.ranges.length > 1 && !wholeTableSelected(state)) return
  const media = mediaAtTarget(view, target)
  if (media) {
    const element = view.nodeDOM(media.from)
    if (element instanceof HTMLElement && !(state.selection instanceof CellSelection))
      return { selection: media, element, label: media.node.isInline ? t('Mover linha') : t('Mover bloco') }
    return
  }
  const element = target.closest<HTMLElement>('table, pre:not(.code-block > pre), .code-block, figure')
  if (!element || !view.dom.contains(element)) return
  const wrapper = element instanceof HTMLTableElement ? element.parentElement : element
  if (!wrapper?.parentNode) return
  const pos = view.posAtDOM(wrapper.parentNode, Array.prototype.indexOf.call(wrapper.parentNode.childNodes, wrapper))
  if (pos < 0 || view.nodeDOM(pos) !== wrapper) return
  const node = state.doc.nodeAt(pos)
  if (!node?.isBlock) return
  const table = node.type.spec.tableRole === 'table'
  if (!table && node.type.name !== 'codeBlock' && !node.isAtom) return
  if (state.selection instanceof CellSelection && (!wholeTableSelected(state) || currentTable(state)?.pos !== pos)) return
  return { selection: NodeSelection.create(state.doc, pos), element, label: table ? t('Mover tabela') : t('Mover bloco') }
}

// Measure blank paragraphs outside the editable DOM. The first heading on a
// page has no top margin until it moves down, even when it has a marker.
function canvasSpace(root: HTMLElement, room: number, heading?: HTMLElement) {
  if (room <= 0) return { pitch: 0, offset: 0, extraRows: 0 }
  const doc = root.ownerDocument
  const probe = doc.createElement('div')
  probe.className = 'tiptap'
  probe.style.cssText = 'position:absolute;visibility:hidden;contain:strict;inset:0 auto auto 0;min-height:0'
  const first = doc.createElement('p')
  first.append(doc.createElement('br'))
  const second = first.cloneNode(true) as HTMLElement
  const next = doc.createElement(heading?.localName ?? 'p')
  next.append(doc.createElement('br'))
  probe.append(first, second, next)
  root.after(probe)
  try {
    const top = second.getBoundingClientRect().top
    const pitch = top - first.getBoundingClientRect().top
    const offset = heading ? next.getBoundingClientRect().top - top - pitch : 0
    const extraRows = pitch > 0 ? Math.max(0, Math.floor((room - offset) / pitch)) : 0
    return { pitch, offset, extraRows }
  } finally { probe.remove() }
}

// Read geometry from the original document throughout a gesture. Measuring
// only the searched rows avoids layout work proportional to the note length
// on every pointermove. All distances here include the current page zoom.
export function moveLayout(view: EditorView, target: MoveTarget) {
  if (target.separated) return
  const closed = hiddenHeadingSections(view.state)
  const outline = outlineAt(target.selection, { lineCount: dragLineCount(target.selection) }, 'move', undefined,
    { entireScope: true, closed })
  if (!outline) return
  const { lines, a } = outline
  const folds = foldedRows(lines, closed)
  const last = foldedLast(outline, folds)
  const elements = target.rows && !folds.length ? target.rows : rowElements(view, lines, a, last, folds)
  if (!elements) return
  // The transaction uses document rows. Only count visible ones in the
  // overlay, including when we cross another folded section in one step.
  const visible = [0]
  if (folds.length) {
    for (let i = 0; i < lines.length; i++) {
      const run = folds[i]
      visible.push(visible[i] + Number(!run || run.first === i))
    }
  }
  function visibleDistance(rows: number) {
    const start = rows < 0 ? a : last + 1
    if (!folds.length) return rows
    const end = Math.min(lines.length, start + rows)
    return visible[end] - visible[start] + (start + rows - end)
  }
  const foldedHeading = containsFoldedHeading(folds, a, last)
  const first = elements[0], tail = elements.at(-1)!
  const step = moveStep(first)
  const cell = first.closest('td, th')
  const boundary = cell ?? view.dom
  const wrapper = cell?.closest('.tableWrapper')
  const room = moveRight(view, first)
  let maxIndent = MAX_INDENT_LEVEL
  for (const element of elements) {
    if (!element.getClientRects().length) return
    maxIndent = Math.min(maxIndent, maxRowIndent(element, step, room))
  }
  const origin = first.getBoundingClientRect()
  const bounds = moveTargetBounds(elements.length > 1 ? { ...target, rows: elements } : target)

  // Equal centers make the binary search pass the entire closed body in
  // one step, without asking invisible descendants for their geometry.
  function rowBox(index: number) {
    const line = lines[folds[index]?.first ?? index]
    if (line) return rowElement(view, line)?.getBoundingClientRect()
  }
  // Freeze the number of blank lines that fit when the drag starts. Only
  // the origin follows scrolling. A stationary pointer cannot grow the page.
  const floor = rowBox(lines.length - 1)?.bottom
  const spare = floor === undefined || outline.scope || cell ? 0 : view.dom.getBoundingClientRect().bottom - floor
  const { pitch, offset, extraRows } = canvasSpace(view.dom, spare,
    a === 0 && first.matches('h1,h2,h3,h4,h5,h6') ? first : undefined)
  function box(index: number) {
    if (index < lines.length) return rowBox(index)
    const floor = rowBox(lines.length - 1)
    if (!floor) return
    const top = floor.bottom + (index - lines.length) * pitch
    return { top: index === lines.length ? top : top + offset, bottom: top + pitch + offset }
  }
  function destination(dy: number) {
    // Move the leading edge through the centers of the neighboring rows.
    // dy includes scrolling, while the live rectangles are in viewport pixels.
    // The handle can be above a tall table or pinned to the viewport edge.
    const up = dy < 0
    const y = (up ? first.getBoundingClientRect().top : tail.getBoundingClientRect().bottom) + dy
    let left = up ? 0 : last + 1, right = up ? a : lines.length + extraRows
    while (left < right) {
      const mid = (left + right) >> 1
      const rect = box(mid)
      if (!rect) return 0
      if (y < (rect.top + rect.bottom) / 2) right = mid
      else left = mid + 1
    }
    return up ? left - a : left - last - 1
  }
  function indicator(rows: number, indent: number) {
    const anchor = first.getBoundingClientRect()
    const edge = rows > 0 ? box(last + rows)?.bottom : rows < 0 ? box(a + rows)?.top : undefined
    // Follow the live scroll offset without measuring the whole group again.
    // The insertion line spans the editing area regardless of indentation.
    const dx = anchor.left - origin.left + step * indent
    const area = boundary.getBoundingClientRect()
    const clip = wrapper?.getBoundingClientRect() ?? area
    return {
      left: bounds.left + dx, right: bounds.right + dx,
      top: bounds.top + anchor.top - origin.top, height: bounds.bottom - bounds.top,
      guideY: edge ?? anchor.top, guideLeft: Math.max(area.left, clip.left), guideRight: Math.min(area.right, clip.right),
    }
  }
  return { step, maxIndent, destination, indicator, minRows: -a, maxRows: lines.length - last - 1 + extraRows, extraRows,
    count: elements.length, foldedHeading, visibleDistance }
}
