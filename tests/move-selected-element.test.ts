import { Editor } from '@tiptap/core'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { NodeSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { ListEditing, moveLine } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts } from '../src/editor/shortcuts'

let editor: Editor
const grid = '<table data-table-indent="2"><tr><th style="background-color:#ffee88" data-colwidth="140">A</th>' +
  '<td>B</td></tr><tr><td data-colwidth="140">C</td><td>D</td></tr></table>'
function open(html: string) {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing, EditorShortcuts], content: html })
}
afterEach(() => editor?.destroy())

function position(type: string) {
  let result = -1
  editor.state.doc.descendants((node, pos) => { if (node.type.name === type) result = pos })
  return result
}
function selectGrid() {
  const pos = position('table')
  const { doc, tr } = editor.state
  const { map } = TableMap.get(doc.nodeAt(pos)!)
  editor.view.dispatch(tr.setSelection(CellSelection.create(doc, pos + 1 + map.at(-1)!, pos + 1 + map[0])))
}

it.each(['cells', 'node'])('move a tabela inteira via Alt+setas com seleção %s, conservando atributos, sentido e histórico', selection => {
  open('<p>Antes</p>' + grid + '<p>Depois</p>')
  if (selection === 'cells') selectGrid()
  else editor.commands.setNodeSelection(position('table'))
  const initial = editor.state
  const press = (key: string) => {
    const event = new KeyboardEvent('keydown', { key, altKey: true })
    editor.view.someProp('handleKeyDown', handler => handler(editor.view, event))
  }
  press('ArrowUp')
  expect(editor.state.doc.firstChild).toBe(initial.doc.child(1))
  if (selection === 'cells') {
    const after = editor.state.selection as CellSelection
    expect(after).toBeInstanceOf(CellSelection)
    expect(after.$anchorCell.pos).toBeGreaterThan(after.$headCell.pos)
    expect(after.isRowSelection() && after.isColSelection()).toBe(true)
  } else expect((editor.state.selection as NodeSelection).node).toBe(initial.doc.child(1))
  const top = editor.state
  press('ArrowUp')
  expect(editor.state.doc).toBe(top.doc)
  press('ArrowDown')
  expect(editor.state.doc.toJSON()).toEqual(initial.doc.toJSON())
  expect(editor.state.selection.eq(initial.selection)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(top.doc)).toBe(true)
  expect(editor.state.selection.eq(top.selection)).toBe(true)
})

it('mantém a seleção invertida da grade inteira ao criar espaço no fim da nota', () => {
  open(grid)
  selectGrid()
  const before = editor.state
  expect(moveLine(editor, 1)).toBe(true)
  const { doc, selection } = editor.state
  expect(doc.firstChild!.eq(editor.schema.nodes.paragraph.create())).toBe(true)
  expect(doc.lastChild).toBe(before.doc.lastChild)
  expect(selection).toBeInstanceOf(CellSelection)
  expect((selection as CellSelection).$anchorCell.pos).toBeGreaterThan((selection as CellSelection).$headCell.pos)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(editor.state.selection.eq(before.selection)).toBe(true)
})

it('move a tabela entre continuações no mesmo item e mantém a legenda e a numeração', () => {
  open('<ol start="6"><li><p>Legenda</p>' + grid + '<p>Descrição</p></li></ol>')
  selectGrid()
  expect(moveLine(editor, 1)).toBe(true)
  const item = editor.state.doc.firstChild!.firstChild!
  expect(item.content.content.map(n => n.type.name)).toEqual(['paragraph', 'paragraph', 'table'])
  expect(item.firstChild!.textContent).toBe('Legenda')
  expect(editor.state.doc.firstChild!.attrs.start).toBe(6)
  expect(moveLine(editor, -1)).toBe(true)
  expect(editor.state.doc.firstChild!.firstChild!.child(1).type.name).toBe('table')
  const doc = editor.state.doc
  expect(moveLine(editor, -1)).toBe(false)
  expect(editor.state.doc).toBe(doc)
})

it('a tabela que ocupa a linha do marcador se move junto com seu item', () => {
  open('<p>Introdução</p><ol start="5"><li><p></p>' + grid + '</li></ol><p>Fim</p>')
  selectGrid()
  const list = editor.state.doc.child(1)
  expect(moveLine(editor, -1)).toBe(true)
  expect(editor.state.doc.firstChild?.eq(list)).toBe(true)
  expect(editor.state.selection).toBeInstanceOf(CellSelection)
})

it('uma seleção parcial ou o cursor em uma célula não deslocam a tabela', () => {
  open('<p>Antes</p>' + grid + '<p data-indent="1">Continuação</p><p>Fim</p>')
  selectGrid()
  const before = editor.state.doc
  const single = (editor.state.selection as CellSelection).$headCell.pos
  editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(before, single)))
  expect(moveLine(editor, 1)).toBe(false)
  editor.commands.setTextSelection(single + 2)
  moveLine(editor, 1)
  expect(editor.state.doc).toBe(before)
  selectGrid()
  expect(moveLine(editor, 1)).toBe(true)
  expect(editor.state.doc.child(1).textContent).toBe('Continuação')
  expect(editor.state.doc.child(2).type.name).toBe('table')
  expect(editor.state.doc.lastChild!.textContent).toBe('Fim')
})

it('move um cartão AV selecionado e mantém fonte, loop e seleção após movimentos sucessivos', () => {
  open('<p>Antes</p><figure data-notarium="media" data-loop="false"><a href="https://example.org/aula.webm">Aula</a></figure><p>Depois</p>')
  editor.commands.setNodeSelection(position('mediaFile'))
  const block = (editor.state.selection as NodeSelection).node
  expect(moveLine(editor, 1)).toBe(true)
  expect((editor.state.selection as NodeSelection).node).toBe(block)
  expect(editor.state.doc.lastChild).toBe(block)
  expect(moveLine(editor, -1)).toBe(true)
  expect(editor.state.doc.child(1)).toBe(block)
})
