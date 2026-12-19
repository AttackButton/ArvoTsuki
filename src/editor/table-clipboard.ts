import { closeHistory } from '@tiptap/pm/history'
import { Selection, TextSelection } from '@tiptap/pm/state'
import { cellAround, CellSelection } from '@tiptap/pm/tables'
import { DOMParser as ModelParser, Fragment, Slice, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { structuredTextSlice } from './clipboard-structured-text'
import { parseClipboardTableText } from './clipboard-table-text'
import { sanitizeClipboardHTML } from './schema'
import { textTableSlice } from './text-table-slice'

/** Read the same HTML, Markdown and spreadsheet formats as the note editor.
 * A table copied from the app has both HTML and TSV. Only HTML carries
 * the header, merged cells and text marks. Never load clipboard resources. */
export function clipboardTable(data: DataTransfer, context: ResolvedPos, allowAligned: boolean, autoLinkWebUrls = true) {
  const schema = context.doc.type.schema
  const html = data.getData('text/html')
  if (/<table\b/i.test(html)) {
    const template = document.createElement('template')
    template.innerHTML = sanitizeClipboardHTML(html)
    // A table nested inside one of the copied cells travels with that cell.
    const tables = template.content.querySelectorAll('table:not(table table)')
    if (tables.length !== 1) return
    const table = ModelParser.fromSchema(schema).parse(tables[0], { topNode: schema.nodes.table.create(),
      preserveWhitespace: /\bdata-pm-slice\s*=/i.test(html) })
    return table.childCount ? table : undefined
  }
  const content = structuredTextSlice(data, context, null, undefined, autoLinkWebUrls)?.content
  if (content?.childCount === 1 && content.firstChild?.type === schema.nodes.table) return content.firstChild
  if (!allowAligned) return
  const rows = parseClipboardTableText(data.getData('text/plain'), { aligned: true })
  if (rows) return textTableSlice(rows, schema, autoLinkWebUrls).content.firstChild!
}

// An explicit paste into one cell appends an independent table. Keep all
// existing blocks, including lists, even when the caret is inside a word.
export function insertNestedTable(view: EditorView, table: PMNode) {
  if (view.isDestroyed || !view.editable || table.type.spec.tableRole !== 'table') return false
  const { selection, tr } = view.state
  if (!(selection instanceof TextSelection) || !selection.empty || selection.$from.parent.type.spec.code) return false
  const target = cellAround(selection.$from)
  if (!target) return false
  const cell = target.nodeAfter!
  const end = target.pos + cell.nodeSize - 1
  const start = cell.childCount === 1 && cell.firstChild!.eq(view.state.schema.nodes.paragraph.create()) ? target.pos + 1 : end
  tr.replaceWith(start, end, table)
  if (!tr.docChanged || tr.doc.nodeAt(start)?.type !== table.type) return false
  tr.setSelection(Selection.near(tr.doc.resolve(start + 1)))
  view.dispatch(closeHistory(tr).setMeta('paste', true).scrollIntoView())
  view.dispatch(closeHistory(view.state.tr))
  return true
}

/** Bypass automatic TSV/Markdown detection for an explicit text conversion.
 * Open only boundary paragraphs so a paste in mid-sentence keeps both ends. */
export function insertTableText(view: EditorView, blocks: PMNode[]) {
  if (!blocks.length || view.isDestroyed || !view.editable) return false
  const { state } = view
  if (state.selection.$from.parent.type.spec.code || state.selection instanceof CellSelection) return false
  const open = blocks[0].type === state.schema.nodes.paragraph ? 1 : 0
  const tr = closeHistory(state.tr).replaceSelection(new Slice(Fragment.fromArray(blocks), open, open))
  if (!tr.docChanged) return false
  // Skip Tiptap's Markdown paste rules for literal text such as "**name**".
  view.dispatch(tr.setMeta('paste', true).scrollIntoView())
  view.dispatch(closeHistory(view.state.tr))
  return true
}
