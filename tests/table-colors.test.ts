import { Editor } from '@tiptap/core'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { afterEach, expect, it } from 'vitest'
import { editorExtensions } from '../src/editor/schema'
import { DEFAULT_TABLE_PALETTE as palette } from '../src/shared/table-colors'

let editor: Editor
const primary = palette.primary, secondary = palette.secondary
const grid = '<tr><th>A</th><th>B</th><th>C</th></tr>' +
  '<tr><td>D</td><td>E</td><td>F</td></tr><tr><td>G</td><td>H</td><td>I</td></tr>'
function open(rows = grid) {
  editor = new Editor({ extensions: editorExtensions(), content: '<table>' + rows + '</table><p>Fim</p>' })
}
afterEach(() => editor?.destroy())
function cell(row: number, col: number) {
  const map = TableMap.get(editor.state.doc.firstChild!)
  return 1 + map.map[row * map.width + col]
}
function selectCells(from: number, to: number) {
  editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, from, to)))
}
function colors() {
  const table = editor.state.doc.firstChild!
  return TableMap.get(table).map.map(pos => table.nodeAt(pos)!.attrs.backgroundColor)
}

it('preenche e limpa um retângulo em um passo preservando a seleção em ambos os sentidos', () => {
  open()
  selectCells(cell(2, 1), cell(1, 0))
  const original = editor.state.selection.toJSON()
  expect(editor.can().colorTable('cells', palette)).toBe(true)
  expect(colors()).toEqual(Array(9).fill(null))
  expect(editor.commands.colorTable('cells', palette)).toBe(true)
  const selected = [null, null, null, primary, primary, null, primary, primary, null]
  expect(colors()).toEqual(selected)
  expect(editor.state.selection.toJSON()).toEqual(original)
  editor.commands.colorTable('cells', palette)
  expect(editor.commands.undo()).toBe(true)
  expect(colors()).toEqual(Array(9).fill(null))
  expect(editor.commands.redo()).toBe(true)
  expect(colors()).toEqual(selected)
  editor.commands.colorTable('cells', null)
  expect(colors()).toEqual(Array(9).fill(null))
})

it('alterna nas coordenadas visuais e preenche só o cabeçalho sem mudar o corpo', () => {
  open()
  editor.commands.setTextSelection(cell(1, 1) + 2)
  const caret = editor.state.selection.toJSON()
  editor.commands.colorTable('alternateRows', palette)
  expect(colors()).toEqual([primary, primary, primary, secondary, secondary, secondary, primary, primary, primary])
  editor.commands.colorTable('alternateColumns', palette)
  expect(colors()).toEqual([primary, secondary, primary, primary, secondary, primary, primary, secondary, primary])
  editor.commands.colorTable('checkerboard', palette)
  expect(colors()).toEqual([primary, secondary, primary, secondary, primary, secondary, primary, secondary, primary])
  editor.commands.colorTable('header', null)
  expect(colors()).toEqual([null, null, null, secondary, primary, secondary, primary, secondary, primary])
  expect(editor.state.selection.toJSON()).toEqual(caret)
  expect(editor.state.selection.$head.parent.textContent).toBe('E')
  editor.commands.colorTable('table', null)
  expect(colors()).toEqual(Array(9).fill(null))
})

it('estende a linha e a coluna até as células mescladas que começam fora delas', () => {
  open('<tr><td rowspan="2">A</td><td>B</td><td>C</td></tr><tr><td colspan="2">D</td></tr>')
  editor.commands.setTextSelection(cell(1, 1) + 2)
  editor.commands.colorTable('rows', palette)
  expect(colors()).toEqual([primary, null, null, primary, primary, primary])
  editor.commands.setTextSelection(cell(0, 2) + 2)
  editor.commands.colorTable('columns', { primary: secondary, secondary: primary })
  expect(colors()).toEqual([primary, null, secondary, primary, secondary, secondary])
  editor.commands.colorTable('checkerboard', palette)
  expect(colors()).toEqual([primary, secondary, primary, primary, primary, primary])
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  expect(editor.can().colorTable('rows', palette)).toBe(false)
})
