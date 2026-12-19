import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { currentTable } from './selected-table'
import { TableGroupSelection } from './table-group-selection'
import { writeEditorClipboard } from './write-editor-clipboard'
import { delimitedTex } from '../shared/markdown-math'

export function plainTable(table: PMNode) {
  const map = TableMap.get(table)
  const seen = new Set<number>()
  const rows: string[] = []
  for (let row = 0; row < map.height; row++) {
    const fields: string[] = []
    for (let col = 0; col < map.width; col++) {
      const pos = map.map[row * map.width + col]
      const cell = table.nodeAt(pos)!
      const text = seen.has(pos) ? '' : cell.textBetween(0, cell.content.size, '\n', node =>
        node.type.name === 'hardBreak' ? '\n' : node.type.name === 'inlineTag' ? '#' + node.attrs.path :
          node.type.name === 'inlineMath' || node.type.name === 'blockMath' ? delimitedTex(node.attrs.tex, node.isBlock) :
          node.attrs.alt ?? node.attrs.title ?? node.attrs.name ?? '')
      seen.add(pos)
      fields.push(/["\r\n\t]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text)
    }
    rows.push(fields.join('\t'))
  }
  return rows.join('\n')
}

// Native Ctrl+C on a cell rectangle should also be useful in plain-text targets.
export function selectionTableText(slice: Slice, view: EditorView, selection = view.state.selection): string {
  if (selection instanceof TableGroupSelection)
    return selection.ranges.map(range => plainTable(range.$from.nodeAfter!)).join('\n\n')
  if (!(selection instanceof CellSelection)) return ''
  const first = slice.content.firstChild
  if (first?.type.spec.tableRole === 'table') return plainTable(first)
  if (first?.type.spec.tableRole === 'row') return plainTable(view.state.schema.nodes.table.create(null, slice.content))
  return ''
}

export function copyWholeTable(view: EditorView, tablePos?: number): boolean {
  const { state } = view
  const table = tablePos === undefined ? currentTable(state)?.node : state.doc.nodeAt(tablePos)
  if (!table || table.type.spec.tableRole !== 'table') return false
  return copyTableNode(view, table, plainTable(table))
}

// A reviewed OCR table can be copied before it belongs to a note. Use the
// same closed slice as an existing table, independent of the editor selection.
export function copyTableNode(view: EditorView, table: PMNode, text: string): boolean {
  const { dom } = view.serializeForClipboard(new Slice(Fragment.from(table), 0, 0))
  const html = dom.querySelector('table')!
  // ProseMirror ignores a trailing BR directly in a paragraph as a caret
  // spacer. In a serialized table it is an explicit line break.
  for (const br of html.querySelectorAll('p > br:last-child')) {
    if (br.nextSibling) continue
    const span = html.ownerDocument.createElement('span')
    br.replaceWith(span)
    span.append(br)
  }
  // External editors can reproduce the contrast without the note's stylesheet.
  for (const cell of html.querySelectorAll<HTMLElement>('[data-cell-ink]')) {
    if (cell.dataset.cellInk === 'light') cell.style.color = '#fff'
    if (cell.dataset.cellInk === 'dark') cell.style.color = '#000'
  }
  const widths = table.firstChild!.content.content.flatMap(cell =>
    cell.attrs.colwidth ?? Array<number>(cell.attrs.colspan).fill(0)) as number[]
  if (widths.every(width => width > 0)) {
    const group = html.ownerDocument.createElement('colgroup')
    for (const width of widths) {
      const col = html.ownerDocument.createElement('col')
      col.style.width = width + 'px'
      group.append(col)
    }
    html.prepend(group)
  }
  return writeEditorClipboard(view.dom.ownerDocument, dom.innerHTML, text)
}
