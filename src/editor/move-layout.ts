import { t } from '../i18n'
import { NodeSelection, TextSelection, type Selection, type Transaction } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { AttrStep } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'
import { minimumTableRoom } from '../shared/table'
import { dragLineCount } from './drag-movement'
import { hiddenHeadingSections } from './heading-fold'
import { pickedLinePositions } from './line-selection'
import { MAX_INDENT_LEVEL } from './list-depth'
import { MediaRangeSelection, isMedia, mediaAtTarget } from './media-range-selection'
import { objectMinimum } from './object-minimum'
import { outlineAt, type OutlineLine } from './outline-movement'
import { currentTable, wholeTableSelected } from './selected-table'
import { minimumColumnWidth } from './table-display-widths'

export type MoveTarget = {
  selection: Selection
  element: HTMLElement
  label: string
  rows?: HTMLElement[]
  media?: HTMLElement[]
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

function rowElements(view: EditorView, lines: OutlineLine[], first: number, last: number) {
  const rows: HTMLElement[] = []
  for (let i = first; i <= last; i++) {
    const row = rowElement(view, lines[i])
    if (!row) return
    rows.push(row)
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

export function selectedRange(view: EditorView): MoveTarget | undefined {
  const { selection } = view.state
  if (selection.empty || pickedLinePositions(view.state).length || selection.ranges.length !== 1 ||
    !(selection instanceof MediaRangeSelection || selection instanceof TextSelection && !selection.$from.sameParent(selection.$to))) return
  const outline = outlineAt(selection)
  if (!outline) return
  const media = mediaInRange(view, selection.from, selection.to)
  if (outline.a === outline.b && (media?.length ?? 0) < 2) return
  const rows = rowElements(view, outline.lines, outline.a, outline.b)
  if (rows) return { selection, element: rows[0], rows, label: t('Mover seleção'), media }
}

const tableSizes = new Set(['colwidth', 'rowHeight', 'tableWidth'])
const sizeAttributes = new Set(['width', 'height', 'widthPercent', 'halfSize', ...tableSizes])

// Attribute edits, including undo and redo, preserve the positions but
// replace the document. Never start a drag with the previous Selection.
export function resizedTarget(view: EditorView, tr: Transaction, range?: MoveTarget) {
  if (!tr.steps.every((step): step is AttrStep => step instanceof AttrStep && sizeAttributes.has(step.attr))) return
  const { selection } = view.state
  const selected = tr.steps.find(step => step.pos >= selection.from && step.pos < selection.to)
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
  if (pickedLinePositions(state).length || state.selection.ranges.length > 1 && !wholeTableSelected(state)) return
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

function contentLeft(element: HTMLElement) {
  const rect = element.getBoundingClientRect()
  return rect.left + (parseFloat(getComputedStyle(element).paddingLeft) || 0) * (element.currentCSSZoom || 1)
}

function minimumRoom(element: HTMLElement, step: number) {
  const zoom = element.currentCSSZoom || 1
  if (element.matches('.tableWrapper')) {
    const columns = element.querySelector(':scope > table > colgroup')?.childElementCount ?? 0
    const controls = parseFloat(getComputedStyle(element).paddingRight) || 0
    return (Math.max(minimumTableRoom, columns * minimumColumnWidth) + controls) * zoom
  }
  if (element.tagName === 'FIGURE') {
    if (element.matches('.youtube-card')) return objectMinimum('youtubeCard', 16 / 9, element.hasAttribute('data-player-open')).width * zoom
    if (element.matches('.media-file')) return objectMinimum('mediaFile', 16 / 9, !!element.querySelector('audio, video')).width * zoom
    return objectMinimum('documentFile', 1).width * zoom
  }
  // Reserve the editor's 24ch writing column. An image can use less room,
  // provided its aspect ratio and the minimum side used by resize survive.
  const image = element.querySelector<HTMLImageElement>('img[data-page-image]')
  if (image && !element.textContent?.trim() && image.naturalHeight)
    return objectMinimum('image', image.naturalWidth / image.naturalHeight).width * zoom
  return step * 6
}

// Read geometry from the original document throughout a gesture. Measuring
// only the searched rows avoids layout work proportional to the note length
// on every pointermove. All distances here include the current page zoom.
export function moveLayout(view: EditorView, target: MoveTarget) {
  const outline = outlineAt(target.selection, { lineCount: dragLineCount(target.selection) }, 'move', undefined, true)
  if (!outline) return
  const { lines, a, last } = outline
  const elements = target.rows ?? rowElements(view, lines, a, last)
  if (!elements) return
  const first = elements[0], tail = elements.at(-1)!
  const zoom = first.currentCSSZoom || 1
  const step = (parseFloat(getComputedStyle(first).getPropertyValue('--folio-line-step')) || 36) * zoom
  const cell = first.closest('td, th')
  const boundary = cell ?? view.dom
  const wrapper = cell?.closest('.tableWrapper')
  const room = boundary.getBoundingClientRect().right
  let maxIndent = MAX_INDENT_LEVEL
  for (const element of elements) {
    if (!element.getClientRects().length) return
    const free = room - contentLeft(element) - minimumRoom(element, step)
    maxIndent = Math.min(maxIndent, Math.max(0, Math.floor(free / step)))
  }
  const origin = first.getBoundingClientRect()
  const bounds = moveTargetBounds(elements.length > 1 ? { ...target, rows: elements } : target)

  // A closed heading and its invisible descendants must stay together.
  // Do not guess a drop location inside or across an invisible interval.
  let low = 0, high = lines.length - 1
  for (const fold of hiddenHeadingSections(view.state)) {
    const index = lines.findIndex(line => line.pos === fold.pos || line.headCount && line.pos + 1 === fold.pos)
    if (index < 0) continue
    if (index > last) high = Math.min(high, index - 1)
    else if (index < a) low = Math.max(low, lines.findLastIndex(line => line.pos < fold.end) + 1)
    else return
  }

  function box(index: number) {
    if (lines[index]) return rowElement(view, lines[index])?.getBoundingClientRect()
  }
  function destination(dy: number) {
    // Move the leading edge through the centers of the neighboring rows.
    // dy includes scrolling, while the live rectangles are in viewport pixels.
    // The handle can be above a tall table or pinned to the viewport edge.
    const up = dy < 0
    const y = (up ? first.getBoundingClientRect().top : tail.getBoundingClientRect().bottom) + dy
    let left = up ? low : last + 1, right = up ? a : high + 1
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
  return { step, maxIndent, destination, indicator, minRows: low - a, maxRows: high - last, count: last - a + 1 }
}
