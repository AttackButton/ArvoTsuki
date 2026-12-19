import { Editor } from '@tiptap/core'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { ListEditing } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'
import { resetTableAlignment, tableAlignment } from '../src/editor/table-alignment'
import { pickAxis, selectTableObject, tablePick } from '../src/editor/table-ranges'

let editor: Editor
const grid = '<tr><th>A</th><th>B</th><th>C</th></tr>' +
  '<tr><td>D</td><td>E</td><td>F</td></tr><tr><td>G</td><td>H</td><td>I</td></tr>'
function open(rows = grid) {
  editor = new Editor({
    extensions: [...editorExtensions(), ListEditing, EditorShortcuts],
    content: '<table>' + rows + '</table><p>Fim</p>',
    editorProps: { handleScrollToSelection: () => true },
  })
}
afterEach(() => editor?.destroy())

const table = () => editor.state.doc.firstChild!
function position(row: number, column: number) {
  const map = TableMap.get(table())
  return 1 + map.map[row * map.width + column]
}
function alignments() {
  const node = table()
  return TableMap.get(node).map.map(pos => node.nodeAt(pos)!.attrs.align)
}
function roundTrip() {
  const doc = editor.state.doc
  doc.check()
  const markdown = serializeMarkdown(doc)
  expect(parseDocument(markdown, editor.schema).eq(doc)).toBe(true)
  return markdown
}

it('alinha toda a célula do cursor, preserva recuos e marcas e desfaz as alterações em um passo', () => {
  open('<tr><td align="right"><h3 style="text-align:left">Título</h3>' +
    '<p data-indent="2" style="text-align:justify"><strong>Filho</strong></p></td><td>Vizinha</td></tr>')
  const cell = () => table().firstChild!.firstChild!
  editor.commands.setTextSelection(position(0, 0) + cell().firstChild!.nodeSize + 3)
  const before = editor.state
  expect(runEditorAction(editor, 'alignCenter')).toBe(true)
  expect(tableAlignment(editor.state)).toEqual({ scope: 'cell', value: 'center' })
  expect(alignments()).toEqual(['center', null])
  expect(cell().firstChild!.attrs).toMatchObject({ level: 3, textAlign: null })
  expect(cell().lastChild!.attrs).toMatchObject({ indent: 2, textAlign: null })
  expect(cell().lastChild!.content.eq(before.selection.$head.parent.content)).toBe(true)
  expect(editor.state.selection.eq(before.selection)).toBe(true)
  roundTrip()
  expect(runEditorAction(editor, 'undo')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(editor.state.selection.eq(before.selection)).toBe(true)
})

it('aplica o alinhamento só ao parágrafo do texto selecionado dentro da célula', () => {
  open('<tr><td align="right"><p>Antes</p><p>Trecho</p><p>Depois</p></td></tr>')
  const cell = () => table().firstChild!.firstChild!
  const from = position(0, 0) + cell().firstChild!.nodeSize + 2
  editor.commands.setTextSelection({ from, to: from + 3 })
  expect(tableAlignment(editor.state)).toEqual({ scope: 'text', value: 'right' })
  expect(runEditorAction(editor, 'alignLeft')).toBe(true)
  expect(tableAlignment(editor.state)).toEqual({ scope: 'text', value: 'left' })
  expect(cell().attrs.align).toBe('right')
  expect(cell().content.content.map(block => block.attrs.textAlign)).toEqual([null, 'left', null])
  roundTrip()
})

it('a seleção em um subitem alinha a lista externa, sem alterar a prosa, outra lista ou a célula', () => {
  open('<tr><td align="right"><p>Antes</p><ul><li><p>Pai</p><ol><li><p>Filho</p></li></ol></li>' +
    '<li><p>Irmão</p></li></ul><p>Depois</p><ol><li><p>Outra</p></li></ol></td></tr>')
  const cell = () => table().firstChild!.firstChild!
  const item = editor.view.dom.querySelector('td ul ol p')!
  const line = editor.view.posAtDOM(item, 0)
  editor.commands.setTextSelection({ from: line + 3, to: line + 1 })
  const before = editor.state
  expect(tableAlignment(before)).toEqual({ scope: 'list', value: 'right' })
  runEditorAction(editor, 'alignCenter')
  expect(tableAlignment(editor.state)).toEqual({ scope: 'list', value: 'center' })
  expect(editor.state.selection.eq(before.selection)).toBe(true)
  expect(cell().attrs.align).toBe('right')
  for (const i of [0, 2, 3]) expect(cell().child(i).eq(before.doc.firstChild!.firstChild!.firstChild!.child(i))).toBe(true)
  const alignments: string[] = []
  cell().child(1).descendants(node => { if (node.isTextblock) alignments.push(node.attrs.textAlign) })
  expect(alignments).toEqual(['center', 'center', 'center'])
  expect(editor.view.dom.querySelector('td ul')?.getAttribute('data-cell-list-align')).toBe('center')
  expect(editor.view.dom.querySelector('td ul ol')?.hasAttribute('data-cell-list-align')).toBe(false)
  expect(roundTrip()).not.toContain('data-cell-list-align')
  resetTableAlignment(editor)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(tableAlignment(editor.state)).toEqual({ scope: 'list', value: 'right' })
  runEditorAction(editor, 'undo')
  expect(tableAlignment(editor.state)).toEqual({ scope: 'list', value: 'center' })
  runEditorAction(editor, 'undo')
  expect(editor.state.doc.eq(before.doc)).toBe(true)
})

it('fora da tabela a seleção continua alinhando apenas o parágrafo escolhido', () => {
  open()
  editor.commands.setContent('<ul><li><p>Um</p></li><li><p>Dois</p></li></ul>')
  const line = editor.view.posAtDOM(editor.view.dom.querySelector('li p')!, 0)
  editor.commands.setTextSelection({ from: line, to: line + 2 })
  runEditorAction(editor, 'alignRight')
  const list = editor.state.doc.firstChild!
  expect(list.firstChild!.firstChild!.attrs.textAlign).toBe('right')
  expect(list.lastChild!.firstChild!.attrs.textAlign).toBeNull()
  expect(editor.view.dom.querySelector('[data-cell-list-align]')).toBeNull()
})

it('indica alinhamentos mistos, uniformiza e restaura o padrão apenas no retângulo selecionado', () => {
  open('<tr><th align="right">A</th><th>B</th><th>C</th></tr>' +
    '<tr><td>D</td><td align="center">E</td><td align="right">F</td></tr>')
  const selection = CellSelection.create(editor.state.doc, position(1, 1), position(0, 0))
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  expect(tableAlignment(editor.state)).toEqual({ scope: 'cells', value: 'mixed' })
  expect(runEditorAction(editor, 'alignLeft')).toBe(true)
  expect(alignments()).toEqual(['left', 'left', null, 'left', 'left', 'right'])
  expect(tableAlignment(editor.state)).toEqual({ scope: 'cells', value: 'left' })
  resetTableAlignment(editor)
  expect(alignments()).toEqual([null, null, null, null, null, 'right'])
  expect(tableAlignment(editor.state)).toEqual({ scope: 'cells', value: null })
  expect(editor.state.selection.eq(selection)).toBe(true)
  roundTrip()
})

it('alinha a união de linha e coluna, incluindo a mesclagem que começa na linha anterior', () => {
  open('<tr><td rowspan="2">A</td><td>B</td><td>C</td></tr>' +
    '<tr><td>D</td><td>E</td></tr><tr><td>F</td><td>G</td><td>H</td></tr>')
  pickAxis(editor.view, { tablePos: 0, row: 1, column: 2 }, 'column', [2], [1])
  const picked = tablePick.getState(editor.state)
  expect(runEditorAction(editor, 'alignRight')).toBe(true)
  expect(alignments()).toEqual(['right', null, 'right', 'right', 'right', 'right', null, null, 'right'])
  expect(tablePick.getState(editor.state)).toEqual(picked)
  expect(tableAlignment(editor.state)).toEqual({ scope: 'cells', value: 'right' })
  roundTrip()
})

it('centraliza só o título pelo teclado e volta ao Markdown simples ao centralizar a coluna inteira', () => {
  open()
  editor.commands.setTextSelection(position(0, 1) + 2)
  editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'E', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
  }))
  expect(alignments()).toEqual([null, 'center', null, null, null, null, null, null, null])
  expect(roundTrip()).toContain('<table')
  pickAxis(editor.view, { tablePos: 0, row: 0, column: 1 }, 'column', [1])
  expect(runEditorAction(editor, 'alignCenter')).toBe(true)
  expect(alignments()).toEqual([null, 'center', null, null, 'center', null, null, 'center', null])
  expect(roundTrip()).toMatch(/^\|/)
})

it('mantém o comando de parágrafo fora da tabela', () => {
  open()
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  expect(tableAlignment(editor.state)).toBeUndefined()
  expect(runEditorAction(editor, 'alignRight')).toBe(true)
  expect(editor.state.doc.lastChild!.attrs.textAlign).toBe('right')
  expect(alignments()).toEqual(Array(9).fill(null))
})

it('mantém a justificação como opção de parágrafo, sem aplicá-la à âncora de uma seleção de grade', () => {
  open('<tr><td><p>Antes</p><p>Depois</p></td><td>Vizinha</td></tr>')
  editor.commands.setTextSelection(position(0, 0) + 2)
  runEditorAction(editor, 'alignJustify')
  expect(tableAlignment(editor.state)).toEqual({ scope: 'cell', value: 'mixed' })
  expect(table().firstChild!.firstChild!.firstChild!.attrs.textAlign).toBe('justify')
  expect(alignments()).toEqual([null, null])
  selectTableObject(editor.view, 0)
  const before = editor.state.doc
  runEditorAction(editor, 'alignJustify')
  expect(editor.state.doc.eq(before)).toBe(true)
  runEditorAction(editor, 'alignRight')
  expect(alignments()).toEqual(['right', 'right'])
  expect(table().firstChild!.firstChild!.firstChild!.attrs.textAlign).toBeNull()
  roundTrip()
})

it('preserva as marcas de digitação numa célula vazia e bloqueia edições em modo de leitura', () => {
  open('<tr><td></td><td>Vizinha</td></tr>')
  editor.commands.setTextSelection(position(0, 0) + 2)
  editor.commands.toggleBold()
  runEditorAction(editor, 'alignCenter')
  expect(editor.isActive('bold')).toBe(true)
  editor.setEditable(false)
  expect(resetTableAlignment(editor)).toBe(false)
  expect(runEditorAction(editor, 'alignRight')).toBe(false)
  expect(alignments()).toEqual(['center', null])
  roundTrip()
})

it('alinha tabelas selecionadas em grupo sem tocar no texto ou na tabela intermediária', () => {
  open()
  const grid = '<table><tr><td>Dados</td></tr></table>'
  editor.commands.setContent(grid + '<p>Uma</p>' + grid + '<p>Outra</p>' + grid)
  const original = editor.state.doc
  selectTableObject(editor.view, original.content.size - original.lastChild!.nodeSize)
  selectTableObject(editor.view, 0, true)
  const selection = editor.state.selection
  runEditorAction(editor, 'alignCenter')
  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(tableAlignment(editor.state)).toEqual({ scope: 'cells', value: 'center' })
  const doc = editor.state.doc
  for (const i of [1, 2, 3]) expect(doc.child(i).eq(original.child(i))).toBe(true)
  for (const i of [0, 4]) expect(doc.child(i).firstChild!.firstChild!.attrs.align).toBe('center')
  roundTrip()
})
