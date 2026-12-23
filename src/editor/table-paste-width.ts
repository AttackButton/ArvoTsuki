import type { EditorView } from '@tiptap/pm/view'
import { CellSelection, selectedRect } from '@tiptap/pm/tables'
import { Fragment, Slice, type ResolvedPos } from '@tiptap/pm/model'
import { MAX_INDENT_LEVEL } from './list-depth'
import { hasHeadGutter } from './marker-gutter'
import { minimumTableRoom } from '../shared/table'

export type TablePasteWidths = { block?: number; grid?: number }

export function tableIndentAt(pos: ResolvedPos) {
  const line = pos.parent
  if (line.type.name !== 'paragraph' && line.type.name !== 'heading') return 0
  const owner = pos.node(-1)
  const itemHead = pos.index(-1) === 0 && ['listItem', 'taskItem', 'unmarkedItem'].includes(owner.type.name)
  // A marked item's head indent already moves its entire branch. The
  // line-only adjustment, however, normally stops at the next sibling.
  const carried = itemHead && (owner.type.name !== 'unmarkedItem' || hasHeadGutter(owner.attrs.markerGutter))
  const indent = (carried ? 0 : Number(line.attrs.indent ?? 0)) + (itemHead ? Number(owner.attrs.lineIndent ?? 0) : 0)
  return Math.max(0, Math.min(MAX_INDENT_LEVEL, indent))
}

export function indentPastedTables(slice: Slice, context: ResolvedPos) {
  // Only a stand-alone grid borrows the insertion point's indentation.
  // A table embedded in copied prose or a list retains its own margin.
  if (slice.content.content.some(node => node.type.name !== 'table')) return slice
  const indent = tableIndentAt(context)
  if (!indent || !slice.content.content.some(node => node.type.name === 'table' && !node.attrs.tableIndent)) return slice
  // Nested tables already travel with their containing table or list.
  return new Slice(Fragment.fromArray(slice.content.content.map(node => node.type.name === 'table' && !node.attrs.tableIndent
    ? node.type.create({ ...node.attrs, tableIndent: indent }, node.content, node.marks) : node)), slice.openStart, slice.openEnd)
}

function contentWidth(element: HTMLElement) {
  // clientWidth is already expressed in the document's CSS pixels at any note zoom.
  if (!element.clientWidth) return
  const style = getComputedStyle(element)
  return element.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
}

export function measureTablePaste(view: EditorView, pos = view.state.selection.from, drop = false): TablePasteWidths {
  const root = view.dom
  const style = getComputedStyle(root)
  const padding = parseFloat(style.getPropertyValue('--table-wrapper-padding')) || 0
  const controls = parseFloat(style.getPropertyValue('--table-expand-room')) || 0
  const $pos = view.state.doc.resolve(pos)
  const indent = tableIndentAt($pos)
  let block = contentWidth(root)
  let grid: number | undefined
  let wrapper: HTMLElement | null = null
  for (let depth = 1; depth <= $pos.depth; depth++) {
    const element = view.nodeDOM($pos.before(depth))
    if (!(element instanceof HTMLElement)) continue
    if (element.matches('.tableWrapper')) wrapper = element
    if (!drop && wrapper && element.matches('td,th')) {
      // A table pasted by itself overwrites a rectangle starting at the
      // destination column. Mixed blocks instead use the cell's inner width.
      const table = element.closest('table')!
      const zoom = table.currentCSSZoom || 1
      const available = contentWidth(wrapper)
      if (available && block) {
        let left = element.getBoundingClientRect().left
        let selectionWidth = Infinity
        if (view.state.selection instanceof CellSelection) {
          const rect = selectedRect(view.state)
          const columns = table.querySelectorAll(':scope > colgroup > col')
          if (columns[rect.left] && columns[rect.right - 1]) {
            left = columns[rect.left].getBoundingClientRect().left
            selectionWidth = (columns[rect.right - 1].getBoundingClientRect().right - left) / zoom
          }
        }
        const offset = Math.max(0, (left - table.getBoundingClientRect().left) / zoom)
        grid = Math.floor(Math.min(selectionWidth, available - offset))
      }
    }
    if (depth === $pos.depth && indent && block) {
      const step = getComputedStyle(root).getPropertyValue('--folio-line-step')
      if (step.endsWith('px')) {
        // Use the wrapper's own capped offset, even when the source paragraph
        // is deliberately wider than the note to allow typing in deep outlines.
        block -= Math.min(indent * parseFloat(step), Math.max(0, block - minimumTableRoom))
        break
      }
    }
    const width = contentWidth(element)
    if (width != null && width > 0) block = Math.min(block ?? Infinity, width)
  }
  // A new table has a padded wrapper. An existing grid already accounts for it.
  return { block: block && Math.max(1, Math.floor(block - 2 * padding - controls)), grid: grid && grid > 0 ? grid : undefined }
}

export function widthForClipboardTables(fragment: DocumentFragment, widths?: TablePasteWidths) {
  if (!widths || fragment.querySelector('[data-pm-slice]')) return
  if (widths.grid) {
    // Ignore the wrappers and whitespace many source editors add around a single table.
    let child: Node | null = fragment.querySelector('table')
    while (child?.parentNode && Array.from(child.parentNode.childNodes).every(other =>
      other === child || other.nodeType === 8 || other.nodeType === 3 && !other.textContent?.trim())) {
      child = child.parentNode
      if (child === fragment) return widths.grid
    }
  }
  return widths.block
}
