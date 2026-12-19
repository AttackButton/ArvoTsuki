import { Editor } from '@tiptap/core'
import { undoDepth } from '@tiptap/pm/history'
import { NodeSelection, TextSelection, type Selection } from '@tiptap/pm/state'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { afterEach, expect, it } from 'vitest'
import { createDragMovement } from '../src/editor/drag-movement'
import { clearNoteSelection } from '../src/editor/line-selection'
import { ListEditing } from '../src/editor/lists'
import { moveHistory, recordMove } from '../src/editor/move-history'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'

const photo = '<p><img src="../assets/11111111-1111-1111-1111-111111111111.png" alt="Mapa"></p>'
const table = '<table><tr><td>A</td><td>B</td></tr></table>'
let editor: Editor
function open(content = photo + '<p>Texto</p><p>Outro</p>' + photo) {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing, EditorShortcuts],
    content, editorProps: { handleScrollToSelection: () => true } })
}
afterEach(() => editor?.destroy())
function drag(selection: Selection, rows: number, indent = 0) {
  const { transaction } = createDragMovement(editor, selection, true).plan(rows, indent)
  expect(transaction.docChanged).toBe(true)
  recordMove(editor, selection, transaction)
  return editor.state.selection
}

it('desfaz um movimento por vez, refaz e restaura a origem inteira em uma única edição', () => {
  open()
  const original = editor.state.doc
  const first = drag(NodeSelection.create(original, 1), 1)
  const second = drag(first, 1, 1)
  const history = moveHistory(editor, second)!
  expect(history.count).toBe(2)
  expect(undoDepth(editor.state)).toBe(2)
  history.undo()
  expect(editor.state.doc.eq(first.$from.doc)).toBe(true)
  expect(moveHistory(editor, editor.state.selection)?.count).toBe(1)
  expect(runEditorAction(editor, 'redo')).toBe(true)
  expect(editor.state.doc.eq(second.$from.doc)).toBe(true)
  expect(moveHistory(editor, editor.state.selection)?.count).toBe(2)
  moveHistory(editor, editor.state.selection)!.restore()
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(editor.state.selection.from).toBe(1)
  expect(moveHistory(editor, editor.state.selection)).toBeUndefined()
  expect(undoDepth(editor.state)).toBe(3)
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(second.$from.doc)).toBe(true)
  expect(moveHistory(editor, editor.state.selection)?.count).toBe(2)
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(moveHistory(editor, editor.state.selection)?.count).toBe(1)
})

it('reconhece o trecho selecionado ao desfazer Esc e preserva a direção da seleção', () => {
  open('<p>Antes</p><p>Primeira</p><p>Segunda</p><p>Depois</p>')
  const original = editor.state.doc
  const selection = TextSelection.create(original, 20, 10)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  const moved = drag(drag(selection, 1), 0, 1)
  expect(clearNoteSelection(editor.view)).toBe(true)
  expect(moveHistory(editor, moved)).toBeUndefined()
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.selection.eq(moved)).toBe(true)
  const history = moveHistory(editor, editor.state.selection)!
  expect(history.count).toBe(2)
  history.restore()
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(editor.state.selection.eq(selection)).toBe(true)
})

it('atribui a sequência a uma única ocorrência e recusa um menu antigo depois de uma edição diferente', () => {
  open()
  const moved = drag(NodeSelection.create(editor.state.doc, 1), 1)
  const history = moveHistory(editor, moved)!
  const other = NodeSelection.create(editor.state.doc, editor.state.doc.content.size - 2)
  expect(moveHistory(editor, other)).toBeUndefined()
  const second = drag(other, -1)
  expect(moveHistory(editor, second)?.count).toBe(1)
  history.undo()
  expect(editor.state.doc).toBe(second.$from.doc)
  const previous = moveHistory(editor, second)!
  editor.commands.insertContentAt(1, 'Preservar')
  const changed = editor.state.doc
  expect(moveHistory(editor, second)).toBeUndefined()
  previous.undo()
  previous.restore()
  expect(editor.state.doc).toBe(changed)
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(second.$from.doc)).toBe(true)
  expect(moveHistory(editor, editor.state.selection)).toBeUndefined()
})

it('reconhece a seleção da tabela em seus dois formatos e exclui grades parciais', () => {
  open(table + '<p>Texto</p>')
  const first = drag(NodeSelection.create(editor.state.doc, 0), 1)
  const { doc } = editor.state
  const { map } = TableMap.get(doc.lastChild!)
  const start = doc.firstChild!.nodeSize + 1
  const full = CellSelection.create(doc, start + map[1], start + map[0])
  expect(moveHistory(editor, first)?.count).toBe(1)
  expect(moveHistory(editor, full)?.count).toBe(1)
  expect(moveHistory(editor, CellSelection.create(doc, start + map[0]))).toBeUndefined()
  const second = drag(full, 0, 1)
  expect(moveHistory(editor, second)?.count).toBe(2)
  const object = NodeSelection.create(editor.state.doc, start - 1)
  expect(moveHistory(editor, object)?.count).toBe(2)
  moveHistory(editor, object)!.undo()
  expect(moveHistory(editor, editor.state.selection)?.count).toBe(1)
})
