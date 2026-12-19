import { Editor } from '@tiptap/core'
import { undoDepth } from '@tiptap/pm/history'
import { AllSelection, NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { afterEach, expect, it } from 'vitest'
import { ListEditing } from '../src/editor/lists'
import { contextClipboardContent } from '../src/editor/outline-clipboard'
import { editorExtensions } from '../src/editor/schema'
import { shortcutLabel } from '../src/editor/shortcut-map'
import { EditorShortcuts, type ShortcutOptions } from '../src/editor/shortcuts'
import { pickedTableArea, tablePick } from '../src/editor/table-ranges'

let editor: Editor
afterEach(() => editor?.destroy())

function open(content: string, bindings?: ShortcutOptions['bindings']) {
  editor = new Editor({
    extensions: [...editorExtensions(), ListEditing, EditorShortcuts.configure({ bindings })],
    editorProps: { handleScrollToSelection: () => true },
    content,
  })
}

function caret(text: string, offset = 0) {
  const p = [...editor.view.dom.querySelectorAll('p,h1,h2')].find(node => node.textContent === text)!
  editor.commands.setTextSelection(editor.view.posAtDOM(p, 0) + offset)
}

function press(shiftKey = false, key = 't', repeat = false) {
  const event = new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey, repeat, bubbles: true, cancelable: true })
  editor.view.dom.dispatchEvent(event)
  return event.defaultPrevented
}

function text() {
  const { doc, selection } = editor.state
  return doc.textBetween(selection.from, selection.to, '\n', '\n')
}

it('Ctrl+T seleciona a linha, o ramo iniciado nela e a nota, sem criar edições', () => {
  open('<ol><li><p>Pai</p><ol><li><p>Filho</p><ol><li>Neto</li></ol></li><li>Irmão</li></ol></li></ol><p>Fim</p>')
  const doc = editor.state.doc
  caret('Filho', 2)
  expect(press()).toBe(true)
  expect(editor.state.selection).toBeInstanceOf(TextSelection)
  expect(text()).toBe('Filho')
  expect(contextClipboardContent(editor.view).text).toBe('  a. Filho')
  press()
  expect(text()).toBe('Filho\nNeto')
  expect(contextClipboardContent(editor.view).text).toBe('  a. Filho\n    i. Neto')
  press()
  expect(editor.state.selection).toBeInstanceOf(AllSelection)
  expect(text()).toBe('Pai\nFilho\nNeto\nIrmão\nFim')
  press()
  expect(editor.state.selection).toBeInstanceOf(AllSelection)
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it('segue recuos visuais, para na linha em branco e recomeça após mover o cursor', () => {
  open('<p>Raiz</p><p data-indent="1">Filho</p><p data-indent="2">Neto</p>' +
    '<p data-indent="1"></p><p data-indent="2">Outro</p>')
  caret('Raiz')
  press()
  press()
  expect(text()).toBe('Raiz\nFilho\nNeto')
  caret('Outro')
  press()
  expect(text()).toBe('Outro')
  press()
  expect(editor.state.selection).toBeInstanceOf(AllSelection)
  caret('')
  press()
  expect(editor.state.selection).toBeInstanceOf(NodeSelection)
  expect(text()).toBe('')
})

it('respeita Shift+Enter e inclui as continuações na seleção do ramo', () => {
  open('<ol><li><p>Linha<br>Continuação</p><ul><li>Filho</li></ul></li><li>Outro</li></ol>')
  caret('LinhaContinuação', 7)
  press()
  expect(text()).toBe('Continuação')
  expect(contextClipboardContent(editor.view).text).toBe('Continuação')
  press()
  expect(text()).toBe('Linha\nContinuação\nFilho')
  press()
  expect(editor.state.selection).toBeInstanceOf(AllSelection)
  caret('LinhaContinuação')
  press()
  expect(contextClipboardContent(editor.view).text).toBe('1. Linha')
})

it('seleciona também o número e a caixa de um item sem texto', () => {
  open('<ol start="7"><li data-task-checked="true"><p></p></li><li>Outro</li></ol>')
  caret('')
  press()
  expect(editor.state.selection.empty).toBe(false)
  expect(contextClipboardContent(editor.view).text).toBe('7. [x] ')
  press()
  expect(editor.state.selection).toBeInstanceOf(AllSelection)
})

it('a partir de um título inclui os subtítulos até o próximo título do mesmo nível', () => {
  open('<h1>Primeiro</h1><p>Texto</p><h2>Subseção</h2><p>Detalhes</p><h1>Segundo</h1>')
  caret('Primeiro')
  press()
  expect(text()).toBe('Primeiro')
  press()
  expect(text()).toBe('Primeiro\nTexto\nSubseção\nDetalhes')
  press()
  expect(editor.state.selection).toBeInstanceOf(AllSelection)
})

const grid = '<p>Antes</p><table><tr><th>A</th><th>B</th><th>C</th></tr>' +
  '<tr><td>D</td><td>E</td><td>F</td></tr></table><p>Depois</p>'

it('Ctrl+I mantém o itálico no texto e inverte apenas as células, sem reagir à repetição da tecla', () => {
  open(grid)
  caret('Antes')
  expect(press(false, 'i')).toBe(true)
  expect(editor.isActive('italic')).toBe(true)
  caret('E')
  press(false, 'i')
  expect(editor.isActive('italic')).toBe(true)
  press()
  expect(text()).toBe('E')
  press(false, 'i')
  expect(editor.view.dom.querySelector('td em')?.textContent).toBe('E')
  press(true)
  const doc = editor.state.doc
  const selected = () => [...editor.view.dom.querySelectorAll('.selectedCell')].map(cell => cell.textContent).join('')
  expect(selected()).toBe('E')
  expect(press(false, 'i')).toBe(true)
  expect(selected()).toBe('ABCDF')
  expect(press(false, 'i', true)).toBe(true)
  expect(selected()).toBe('ABCDF')
  press(false, 'i')
  expect(selected()).toBe('E')
  expect(editor.state.doc).toBe(doc)
})

it('a inversão respeita o atalho personalizado e mantém o itálico em Ctrl+I', () => {
  open(grid, { tableInvertSelection: 'Ctrl+j' })
  caret('D')
  press(true)
  expect(press(false, 'i')).toBe(true)
  expect(editor.view.dom.querySelector('td em')?.textContent).toBe('D')
  expect(press(false, 'j')).toBe(true)
  expect([...editor.view.dom.querySelectorAll('.selectedCell')].map(cell => cell.textContent)).toEqual([...'ABCEF'])
})

it('segurar Ctrl+I ao desmarcar a tabela inteira não ativa itálico no cursor', () => {
  open(grid)
  caret('E')
  editor.commands.selectWholeTable()
  expect(press(false, 'i')).toBe(true)
  expect(editor.view.dom.querySelectorAll('.selectedCell')).toHaveLength(0)
  expect(press(false, 'i', true)).toBe(true)
  expect(editor.isActive('italic')).toBe(false)
  expect(undoDepth(editor.state)).toBe(0)
})

it('a nova inversão não substitui o Ctrl+I já personalizado em um perfil anterior', () => {
  const bindings = { bold: 'Ctrl+i', italic: '' }
  open(grid, bindings)
  expect(shortcutLabel('tableInvertSelection', bindings)).toBe('')
  caret('E')
  press(true)
  expect(press(false, 'i')).toBe(true)
  expect(editor.view.dom.querySelector('td strong')?.textContent).toBe('E')
  expect(editor.view.dom.querySelectorAll('.selectedCell')).toHaveLength(1)
})

it('Ctrl+T amplia da continuação ao texto de toda a célula, sem parar em ramos ou na linha vazia', () => {
  open('<p>Antes</p><table><tr><th colspan="2"><p>Topo</p><p></p><ol><li><p>Pai<br>Continuação</p>' +
    '<ol><li>Filho</li></ol></li><li>Irmão</li></ol><p data-indent="2">Final</p></th><th>Vizinha</th></tr></table>')
  caret('PaiContinuação', 6)
  const original = editor.state.selection
  const doc = editor.state.doc
  press()
  const line = editor.state.selection
  expect(text()).toBe('Continuação')
  expect(contextClipboardContent(editor.view).text).toBe('Continuação')
  press()
  const content = editor.state.selection
  expect(content).toBeInstanceOf(TextSelection)
  expect(text()).toBe('Topo\n\nPai\nContinuação\nFilho\nIrmão\nFinal')
  const { html, text: plain } = contextClipboardContent(editor.view)
  expect(html).not.toMatch(/<table|<th|Vizinha/)
  expect(html).toContain('<ol')
  expect(html).toContain('data-indent="2"')
  expect(plain).toContain('1. Pai\nContinuação')
  press()
  expect(editor.state.selection).toBeInstanceOf(CellSelection)
  expect(editor.state.selection.ranges).toHaveLength(1)
  for (const previous of [content, line, original]) {
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.selection.eq(previous)).toBe(true)
  }
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.selection.eq(line)).toBe(true)
  expect(editor.state.doc).toBe(doc)
  expect(undoDepth(editor.state)).toBe(0)
})

it('o comando personalizado respeita a seleção manual e recomeça na linha do novo cursor', () => {
  open('<table><tr><td><p>Primeira</p><p>Segunda</p></td><td>Outra</td></tr></table>', { tableExpandRow: 'Ctrl+j' })
  caret('Segunda', 2)
  const { head } = editor.state.selection
  editor.commands.setTextSelection({ from: head + 2, to: head })
  expect(press(false, 'j')).toBe(true)
  expect(text()).toBe('Segunda')
  press(false, 'j')
  expect(text()).toBe('Primeira\nSegunda')
  expect(contextClipboardContent(editor.view).text).toBe('Primeira\nSegunda')
  caret('Primeira')
  press(false, 'j')
  expect(text()).toBe('Primeira')
  press(true)
  expect(editor.state.selection).toBeInstanceOf(CellSelection)
})

it('a seleção de conteúdo conserva um bloco inicial e o parágrafo vazio final sem copiar a grade', () => {
  open('<table><tr><td><hr><p>Texto</p><p></p></td><td>Outra</td></tr></table>')
  caret('Texto')
  press()
  expect(text()).toBe('Texto')
  press()
  const { html } = contextClipboardContent(editor.view)
  expect(html).toContain('<hr')
  expect(html.match(/<p\b/g)).toHaveLength(2)
  expect(html).not.toMatch(/<table|<td|Outra/)
  press()
  expect(editor.state.selection).toBeInstanceOf(CellSelection)
})

it('uma célula vazia não cria passos de seleção invisíveis', () => {
  open('<table><tr><td></td><td>Outra</td></tr></table>')
  caret('')
  press()
  expect(editor.state.selection).toBeInstanceOf(CellSelection)
  expect(editor.state.selection.ranges).toHaveLength(1)
})

it.each([
  [false, 'D\tE\tF', 'DEF'],
  [true, 'B\nE', 'BE'],
] as const)('na tabela, Ctrl+T com Shift %s amplia pela célula, eixo, tabela e nota', (shift, plain, selected) => {
  open(grid)
  const doc = editor.state.doc
  caret('E')
  if (!shift) {
    expect(press()).toBe(true)
    expect(editor.state.selection).toBeInstanceOf(TextSelection)
    expect(text()).toBe('E')
  }
  expect(press(shift)).toBe(true)
  expect(editor.state.selection).toBeInstanceOf(CellSelection)
  expect(contextClipboardContent(editor.view).text).toBe('E')
  expect(press(shift)).toBe(true)
  expect(editor.state.selection.ranges).toHaveLength(selected.length)
  expect([...editor.view.dom.querySelectorAll('.selectedCell')].map(cell => cell.textContent).join('')).toBe(selected)
  expect(contextClipboardContent(editor.view).text).toBe(plain)
  expect(press(shift)).toBe(true)
  expect(tablePick.getState(editor.state)?.axis).toBe('table')
  expect(contextClipboardContent(editor.view).text).toBe('A\tB\tC\nD\tE\tF')
  expect(press(shift)).toBe(true)
  expect(editor.state.selection).toBeInstanceOf(AllSelection)
  expect(tablePick.getState(editor.state)).toBeNull()
  expect(press(true)).toBe(false)
  expect(editor.state.doc).toBe(doc)
  expect(undoDepth(editor.state)).toBe(0)
  for (const expected of ['A\tB\tC\nD\tE\tF', plain, 'E']) {
    expect(editor.commands.undo()).toBe(true)
    expect(contextClipboardContent(editor.view).text).toBe(expected)
  }
  if (!shift) {
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.selection).toBeInstanceOf(TextSelection)
    expect(text()).toBe('E')
  }
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.selection.empty).toBe(true)
  expect(editor.state.selection.$head.parent.textContent).toBe('E')
  expect(editor.can().undo()).toBe(false)
})

it('pula etapas coincidentes em uma tabela de coluna única e mantém Ctrl+A direto', () => {
  open('<p>Antes</p><table><tr><td>A</td></tr><tr><td>B</td></tr></table>')
  caret('B')
  press()
  expect(contextClipboardContent(editor.view).text).toBe('B')
  press()
  expect(editor.state.selection).toBeInstanceOf(CellSelection)
  press()
  expect(tablePick.getState(editor.state)?.axis).toBe('table')
  press()
  expect(editor.state.selection).toBeInstanceOf(AllSelection)
  caret('B')
  press(false, 'a')
  expect(editor.state.selection).toBeInstanceOf(AllSelection)
})

it('seleciona a linha atravessada por uma mesclagem sem incluir células vizinhas', () => {
  open('<table><tr><td rowspan="2">A</td><td>B</td></tr><tr><td>C</td></tr></table>')
  caret('C')
  press()
  press()
  press()
  expect(pickedTableArea(editor.state)?.rows).toEqual([1])
  expect([...editor.view.dom.querySelectorAll('.selectedCell')].map(cell => cell.textContent)).toEqual(['A', 'C'])
  press()
  expect(tablePick.getState(editor.state)?.axis).toBe('table')
})

it('Ctrl+Shift+T continua disponível para abas fora das tabelas e respeita a personalização', () => {
  open(grid, { expandSelection: 'Ctrl+j' })
  caret('Antes')
  expect(press(true)).toBe(false)
  expect(editor.state.selection.empty).toBe(true)
  press()
  expect(editor.state.selection.empty).toBe(true)
  expect(press(false, 'j')).toBe(true)
  expect(text()).toBe('Antes')
})
