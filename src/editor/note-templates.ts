import { t } from '../i18n'
import type { Editor } from '@tiptap/core'
import { GapCursor } from '@tiptap/pm/gapcursor'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { AllSelection, NodeSelection, Selection } from '@tiptap/pm/state'
import { cellAround, CellSelection } from '@tiptap/pm/tables'
import { ReplaceStep } from '@tiptap/pm/transform'
import { frontMatterEnd } from '../shared/markdown-frontmatter'
import { parseDocument, serializeMarkdown } from './codec'
import { pickedLinePositions } from './line-selection'
import { copiedGrid } from './table-batch'
import { selectedCellArea } from './table-ranges'

function selectionContent(editor: Editor) {
  const { state, view } = editor
  const { selection, doc, schema } = state
  if (selection.empty || pickedLinePositions(state).length)
    throw Error(t('Selecione um trecho de texto ou uma tabela para salvar como template.'))
  if (selection instanceof AllSelection) return doc
  const cells = selectedCellArea(state)
  if (cells) {
    const grid = copiedGrid(cells, true, false, cells.rows.length, cells.columns.length)
    if (!grid) throw Error(t('Selecione uma tabela ou um intervalo menor de células.'))
    return doc.copy(Fragment.from(grid))
  }
  if (selection instanceof NodeSelection) {
    const node = selection.node
    return doc.copy(Fragment.from(node.isInline ? schema.nodes.paragraph.create(null, node) : node))
  }
  if (!(selection instanceof CellSelection) && cellAround(selection.$from)?.pos !== cellAround(selection.$to)?.pos)
    throw Error(t('Selecione células inteiras ou um trecho dentro da mesma célula.'))

  // Use the editor's own list and indentation rules, without asking the OS
  // for the clipboard or converting the selection to HTML.
  let slice = selection.content()
  view.someProp('transformCopied', transform => { slice = transform(slice, view) })
  if (!slice.content.size) throw Error(t('Selecione um trecho com conteúdo.'))
  return doc.copy(slice.content)
}

export function captureNoteTemplate(editor: Editor, selectionOnly: boolean): string {
  if (editor.isDestroyed) throw Error(t('Abra uma nota para salvar o template.'))
  return serializeMarkdown(selectionOnly ? selectionContent(editor) : editor.state.doc)
}

// Anchors and footnotes are local to a page. A repeated insertion must not
// capture a link to an existing heading or share an editable footnote with it.
// Links, tag IDs and references to attachments still address the originals.
function independentCopy(doc: PMNode) {
  const ids = new Map<string, string>()
  function copy(node: PMNode): PMNode {
    const a = node.attrs
    if (node.type.name === 'footnoteReference') {
      if (!ids.has(a.id)) ids.set(a.id, 'fn-' + crypto.randomUUID())
      return node.type.create({ ...a, id: ids.get(a.id) }, null, node.marks)
    }
    if (node.isLeaf) return node
    const children = Fragment.fromArray(node.content.content.map(copy))
    if (a.headingId || a.tableId) return node.type.create({ ...a, headingId: null, tableId: null }, children)
    return node.copy(children)
  }
  return copy(doc).content
}

/** Insert after a selection. Never use ProseMirror's automatic slice fitting
 * here, as it can silently drop a template's outer structure to fit the target. */
export function insertNoteTemplate(editor: Editor, markdown: string): void {
  if (editor.isDestroyed || !editor.isEditable) throw Error(t('Abra a nota em modo de edição para inserir o template.'))
  if (!markdown.trim()) throw Error(t('O template não tem conteúdo para inserir.'))
  const { state, view } = editor
  const { selection, schema, tr } = state
  const { $to } = selection
  const parent = $to.parent
  const invalid = t('Posicione o cursor em um parágrafo para inserir este template.')
  if (selection.ranges.length !== 1 || selection instanceof CellSelection ||
      pickedLinePositions(state).length || parent.type.spec.code) throw Error(invalid)
  let content = independentCopy(parseDocument(markdown, schema))
  const blank = schema.nodes.paragraph.create()
  let from = selection.to, to = from
  if (parent.isTextblock) {
    if (content.childCount === 1 && content.firstChild!.sameMarkup(blank) && content.firstChild!.content.size) {
      content = content.firstChild!.content
    } else if (parent.eq(blank) && $to.node(-1).canReplace($to.index(-1), $to.index(-1) + 1, content)) {
      from = $to.before()
      to = $to.after()
    } else if ($to.parentOffset === parent.content.size) {
      from = to = $to.after()
    } else if (!$to.parentOffset) {
      from = to = $to.before()
    } else {
      // Only the left half of a split heading owns the original anchor.
      const attrs = parent.attrs.headingId ? { ...parent.attrs, headingId: null } : parent.attrs
      tr.split(from, 1, [{ type: parent.type, attrs }])
      from = to = from + 1
    }
  }
  if (from && frontMatterEnd(markdown))
    throw Error(t('O cabeçalho de metadados do Markdown precisa ficar no início. Crie uma nota com este template.'))
  if (tr.maybeStep(new ReplaceStep(from, to, new Slice(content, 0, 0))).failed) throw Error(invalid)
  const end = tr.doc.resolve(from + content.size)
  // Leave the caret outside a final card or grid, so typing cannot replace
  // the card and a second insertion does not end up in the last table cell.
  const last = content.lastChild!
  if (last.isBlock && (last.isAtom || last.type.spec.tableRole === 'table'))
    tr.setSelection(end.nodeAfter?.isTextblock ? Selection.near(end) : new GapCursor(end))
  else tr.setSelection(Selection.near(end, -1))
  // A preserved block or a footnote definition may depend on its position in
  // the document. Check the whole result before touching the live editor.
  serializeMarkdown(tr.doc)
  view.dispatch(closeHistory(tr).scrollIntoView())
  view.dispatch(closeHistory(view.state.tr))
}
