import { Editor } from '@tiptap/core'
import { cellAround, TableMap } from '@tiptap/pm/tables'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { TableGap } from '../src/editor/table-gap'
import { changeIndent, ListEditing } from '../src/editor/lists'
import { lineDepth, MAX_INDENT_LEVEL } from '../src/editor/list-depth'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts } from '../src/editor/shortcuts'
import type { Bindings } from '../src/editor/shortcut-map'
import { leaveTable } from '../src/editor/table-navigation'
import { pickAxis, selectTableObject, type TableRequest } from '../src/editor/table-ranges'
import { TABLE_LIMITS } from '../src/shared/table'

let editor: Editor
afterEach(() => editor?.destroy())

const grid = '<table><tr><th>Nome</th><th>Cor</th></tr><tr><td>Ana</td><td>Azul</td></tr></table>'

function open(content = grid, getBindings?: () => Bindings) {
  editor = new Editor({
    extensions: [...editorExtensions(), ListEditing, EditorShortcuts.configure({ getBindings })],
    editorProps: { handleScrollToSelection: () => true },
    content,
  })
}

function caret(text: string, offset = 0) {
  const p = [...editor.view.dom.querySelectorAll('p')].find(node => node.textContent === text)!
  editor.commands.setTextSelection(editor.view.posAtDOM(p, 0) + offset)
}

function press(key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
  editor.view.dom.dispatchEvent(event)
  return event.defaultPrevented
}

function location() {
  const { $head, empty } = editor.state.selection
  const cell = cellAround($head)!
  const rect = TableMap.get(cell.node(-1)).findCell(cell.pos - cell.start(-1))
  expect(empty).toBe(true)
  return [rect.top, rect.left, $head.parentOffset]
}

function cellLines() {
  const { doc } = editor.state
  const cell = cellAround(editor.state.selection.$head)!
  const lines: [string, number][] = []
  cell.nodeAfter!.descendants((node, pos) => {
    if (node.isTextblock) lines.push([node.textContent, lineDepth(doc.resolve(cell.pos + pos + 1), node)])
  })
  return lines
}

it('Alt+setas separa a continuação na célula, conserva marcas, posição e quebras externas e desfaz em um passo', () => {
  open('<table><tr><td><p>Antes<br>Pai<br><strong>Filho</strong><br>Irmão<br>Depois</p></td>' +
    '<td>Vizinha</td></tr></table><p data-indent="1">Fora</p>')
  caret('AntesPaiFilhoIrmãoDepois', 12)
  const { doc, selection } = editor.state
  expect(press('ArrowRight', { altKey: true })).toBe(true)
  expect(cellLines()).toEqual([['AntesPai', 0], ['Filho', 1], ['IrmãoDepois', 0]])
  expect(location()).toEqual([0, 0, 2])
  expect(editor.view.dom.querySelectorAll('td br')).toHaveLength(2)
  expect(editor.view.dom.querySelector('td p[data-indent="1"] strong')?.textContent).toBe('Filho')
  const after = editor.state.doc
  expect(after.lastChild!.eq(doc.lastChild!)).toBe(true)
  expect(parseDocument(serializeMarkdown(after), editor.schema).eq(after)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.doc.eq(after)).toBe(true)
  expect(press('ArrowLeft', { altKey: true })).toBe(true)
  expect(cellLines()).toEqual([['AntesPai', 0], ['Filho', 0], ['IrmãoDepois', 0]])
})

it('separa a linha vazia antes de digitar e permite reduzir o recuo logo após Shift+Enter', () => {
  open('<table><tr><td>Tema</td><td>Vizinha</td></tr></table>')
  caret('Tema', 4)
  press('Enter', { shiftKey: true })
  press('ArrowRight', { altKey: true })
  expect(cellLines()).toEqual([['Tema', 0], ['', 1]])
  expect(location()).toEqual([0, 0, 0])
  editor.commands.insertContent('Tópico')
  press('Enter', { shiftKey: true })
  press('ArrowLeft', { altKey: true })
  editor.commands.insertContent('Outro')
  expect(cellLines()).toEqual([['Tema', 0], ['Tópico', 1], ['Outro', 0]])
  expect(location()).toEqual([0, 0, 5])
  press('Tab')
  expect(location()).toEqual([0, 1, 0])
})

it.each(['ul', 'ol'])('uma continuação de %s vira subitem local sem renumerar os vizinhos', tag => {
  open('<table><tr><th><' + tag + '><li><p>Pai<br>Filho<br>Outro</p></li><li>Vizinho</li></' + tag +
    '></th><th>Fim</th></tr></table>')
  caret('PaiFilhoOutro', 6)
  const { doc } = editor.state
  press('ArrowRight', { altKey: true })
  expect(cellLines()).toEqual([['Pai', 1], ['Filho', 2], ['Outro', 1], ['Vizinho', 1]])
  expect(location()).toEqual([0, 0, 2])
  expect(editor.view.dom.querySelector('th > ' + tag + ' > li > ' + tag + ' li')?.textContent).toBe('Filho')
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  caret('Outro', 4)
  press('ArrowRight', { altKey: true })
  expect(cellLines()).toEqual([['Pai', 1], ['Filho', 2], ['Outro', 2], ['Vizinho', 1]])
  expect(editor.view.dom.querySelectorAll('th > ' + tag + ' > li > ' + tag + ' > li')).toHaveLength(2)
  expect(parseDocument(serializeMarkdown(editor.state.doc), editor.schema).eq(editor.state.doc)).toBe(true)
})

it('uma seleção de texto na célula recua só suas linhas e mantém o sentido da seleção', () => {
  open('<table><tr><td><p>Um<br>Dois<br>Três<br>Fim</p></td><td>Vizinha</td></tr></table>')
  caret('UmDoisTrêsFim')
  const start = editor.state.selection.head
  editor.commands.setTextSelection({ from: start + 11, to: start + 3 })
  press('ArrowRight', { altKey: true })
  expect(cellLines()).toEqual([['Um', 0], ['Dois', 1], ['Três', 1], ['Fim', 0]])
  expect(editor.state.selection.anchor).toBeGreaterThan(editor.state.selection.head)
  expect(editor.state.selection.$head.parent.textContent).toBe('Dois')
})

it('a continuação selecionada com Ctrl+T recebe recuo próprio e uma nova caixa desmarcada', () => {
  open('<table><tr><td><ul><li data-task-checked="true"><p>Feita<br>Revisar</p></li></ul></td></tr></table>')
  caret('FeitaRevisar', 9)
  press('t', { ctrlKey: true })
  press('ArrowRight', { altKey: true })
  const { selection, doc } = editor.state
  expect(doc.textBetween(selection.from, selection.to)).toBe('Revisar')
  expect(cellLines()).toEqual([['Feita', 1], ['Revisar', 2]])
  expect(selection.$from.node(-1).attrs.taskChecked).toBe(false)
  expect(selection.$from.node(-3).attrs.taskChecked).toBe(true)
  expect(parseDocument(serializeMarkdown(doc), editor.schema).eq(doc)).toBe(true)
})

it('Alt+← na continuação de uma lista aproveita o recuo herdado sem remover o marcador do pai', () => {
  open('<table><tr><td><ul><li><p>Pai<br>Continuação</p></li></ul></td><td>Vizinha</td></tr></table>')
  caret('PaiContinuação', 6)
  press('ArrowLeft', { altKey: true })
  expect(cellLines()).toEqual([['Pai', 1], ['Continuação', 0]])
  expect(location()).toEqual([0, 0, 2])
  expect(parseDocument(serializeMarkdown(editor.state.doc), editor.schema).eq(editor.state.doc)).toBe(true)
})

it('o recuo com subitens permanece restrito à célula, mesmo que as linhas seguintes tenham mais recuo', () => {
  open('<table><tr><td><p>Pai</p><p data-indent="1">Filho</p></td>' +
    '<td><p data-indent="2">Vizinha</p></td></tr></table><p data-indent="2">Fora</p>')
  caret('Pai')
  const { doc } = editor.state
  expect(changeIndent(editor, 1, true)).toBe(true)
  expect(cellLines()).toEqual([['Pai', 1], ['Filho', 2]])
  expect(editor.state.doc.firstChild!.firstChild!.lastChild!.eq(doc.firstChild!.firstChild!.lastChild!)).toBe(true)
  expect(editor.state.doc.lastChild!.eq(doc.lastChild!)).toBe(true)
})

it('não separa a linha se o recuo for impossível ou exceder o limite', () => {
  open('<table><tr><td><p>A<br>B</p><p data-indent="' + MAX_INDENT_LEVEL + '">C<br>D</p></td></tr></table>')
  const { doc } = editor.state
  caret('AB', 2)
  expect(changeIndent(editor, -1)).toBe(false)
  expect(editor.state.doc).toBe(doc)
  caret('CD', 2)
  let warnings = 0
  expect(changeIndent(editor, 1, true, () => warnings++)).toBe(false)
  expect(warnings).toBe(1)
  expect(editor.state.doc).toBe(doc)
})

it('os atalhos da tabela mudam na nota já aberta e liberam a tecla anterior para outro comando', () => {
  let bindings: Bindings = {}
  open(grid, () => bindings)
  caret('Nome')
  press('Tab')
  expect(location()).toEqual([0, 1, 0])
  const { doc } = editor.state
  bindings = { tableNextCell: 'Alt+q', tableInsertRow: 'Alt+w', tableBreak: '', tableLeave: 'Ctrl+Enter' }
  press('Tab')
  press('Enter', { shiftKey: true })
  expect(editor.state.doc).toBe(doc)
  expect(location()).toEqual([0, 1, 0])
  press('q', { altKey: true })
  expect(location()).toEqual([1, 0, 0])
  press('w', { altKey: true })
  expect(location()).toEqual([2, 0, 0])
  press('Enter', { ctrlKey: true })
  expect(editor.state.doc.firstChild!.childCount).toBe(3)
  expect(editor.state.selection.$head.parent).toBe(editor.state.doc.lastChild)
})

it('Shift+Tab reatribuído funciona até na primeira célula da nota', () => {
  open(grid, () => ({ tablePreviousCell: '', tableNextRow: 'Shift+Tab' }))
  caret('Nome')
  expect(press('Tab', { shiftKey: true })).toBe(true)
  expect(location()).toEqual([1, 0, 0])
})

it('Ctrl+Enter removido não quebra o parágrafo nem intercepta o novo atalho de edição', () => {
  let bindings: Bindings = { tableInsertRow: '' }
  open(grid, () => bindings)
  caret('Nome', 1)
  const { doc } = editor.state
  press('Enter', { ctrlKey: true })
  expect(editor.state.doc).toBe(doc)
  bindings = { tableInsertRow: '', bold: 'Ctrl+Enter' }
  press('Enter', { ctrlKey: true })
  expect(editor.isActive('bold')).toBe(true)
  expect(editor.state.doc).toBe(doc)
})

function tableRequests() {
  const requests: TableRequest[] = []
  editor.view.dom.addEventListener('table-operation', event => requests.push((event as CustomEvent<TableRequest>).detail))
  return requests
}

it('os atalhos com Alt pedem a mesma exclusão do menu e segurar Delete não afeta a célula seguinte', () => {
  open(grid + '<p>Fora</p>')
  const requests = tableRequests()
  const { doc } = editor.state
  const reference = { tablePos: 0, row: 1, column: 1 }
  caret('Azul', 1)
  for (const shiftKey of [false, true]) {
    expect(press('Delete', { altKey: true, shiftKey })).toBe(true)
    expect(press('Delete', { altKey: true, shiftKey, repeat: true })).toBe(true)
    expect(press('Delete', { repeat: true })).toBe(true)
  }
  expect(editor.state.doc).toBe(doc)
  press('Delete', { altKey: true, isComposing: true })
  press('Delete', { altKey: true, ctrlKey: true })
  press('Delete', { shiftKey: true })
  press('Delete', { ctrlKey: true })
  press('Delete')
  caret('Fora')
  press('Delete', { altKey: true })
  press('Delete', { altKey: true, shiftKey: true })
  expect(requests).toEqual([{ tool: 'delete', axis: 'row', reference }, { tool: 'delete', axis: 'column', reference }])
})

it('uma seleção de linhas não exclui uma coluna arbitrária e a tabela inteira fica protegida', () => {
  open()
  const requests = tableRequests()
  const ref = { tablePos: 0, row: 0, column: 0 }
  pickAxis(editor.view, ref, 'row', [1], [], undefined, { row: [], column: [], slots: [0] })
  press('Delete', { altKey: true, shiftKey: true })
  press('Delete', { altKey: true })
  expect(requests).toEqual([{ tool: 'delete', axis: 'row', reference: { ...ref, row: 1 } }])
  selectTableObject(editor.view, 0)
  press('Delete', { altKey: true })
  press('Delete', { altKey: true, shiftKey: true })
  expect(press('Delete', { repeat: true })).toBe(true)
  expect(requests).toHaveLength(1)
})

it('permite trocar ou desativar os atalhos de exclusão da célula atual', () => {
  open(grid, () => ({ tableDeleteCurrentRow: 'F7', tableDeleteCurrentColumn: '' }))
  const requests = tableRequests()
  caret('Azul')
  press('Delete', { altKey: true })
  press('Delete', { altKey: true, shiftKey: true })
  expect(requests).toHaveLength(0)
  expect(press('F7')).toBe(true)
  expect(requests).toEqual([{ tool: 'delete', axis: 'row', reference: { tablePos: 0, row: 1, column: 1 } }])
})

it('a remoção personalizada da faixa vazia continua exigindo dois toques e não elimina texto', () => {
  open('<table><tr><td></td><td>A</td></tr><tr><td></td><td>B</td></tr></table>',
    () => ({ tableDeleteColumn: 'Alt+Shift+d' }))
  caret('A')
  for (let i = 0; i < 2; i++) press('D', { altKey: true, shiftKey: true })
  expect(editor.state.doc.textContent).toBe('AB')
  caret('')
  for (let i = 0; i < 2; i++) press('Delete', { ctrlKey: true })
  expect(editor.view.dom.querySelectorAll('td')).toHaveLength(4)
  press('D', { altKey: true, shiftKey: true })
  expect(editor.view.dom.querySelectorAll('td')).toHaveLength(4)
  press('Alt', { altKey: true })
  press('Shift', { altKey: true, shiftKey: true })
  press('D', { altKey: true, shiftKey: true })
  expect(editor.view.dom.querySelectorAll('td')).toHaveLength(2)
  expect(editor.state.doc.textContent).toBe('AB')
})

it('dois Delete removem só a linha vazia e deixam o cursor na mesma coluna, com desfazer e refazer', () => {
  open('<table><tr><td>A</td><td>B</td></tr><tr data-row-height="50"><td></td><td></td></tr>' +
    '<tr><td>C</td><td>D</td></tr></table>')
  caret('A')
  press('Enter')
  const before = serializeMarkdown(editor.state.doc)
  expect(press('Delete')).toBe(true)
  expect(editor.can().undo()).toBe(false)
  expect(press('Delete')).toBe(true)
  expect(press('Delete', { repeat: true })).toBe(true)
  expect(location()).toEqual([1, 0, 0])
  expect(editor.view.dom.querySelectorAll('tr')).toHaveLength(2)
  expect(editor.state.doc.textContent).toBe('ABCD')
  press('z', { ctrlKey: true })
  expect(serializeMarkdown(editor.state.doc)).toBe(before)
  expect(location()).toEqual([1, 0, 0])
  expect(editor.can().undo()).toBe(false)
  press('y', { ctrlKey: true })
  expect(editor.view.dom.querySelectorAll('tr')).toHaveLength(2)
  expect(location()).toEqual([1, 0, 0])
})

it('Ctrl+Delete aceita soltar Ctrl entre os toques e preserva a linha ao apagar a última coluna vazia', () => {
  open('<table><tr><th>A</th><th data-colwidth="96"></th></tr><tr><td>B</td><td data-colwidth="96"></td></tr></table>')
  caret('A')
  press('Tab')
  const before = serializeMarkdown(editor.state.doc)
  expect(press('Delete', { ctrlKey: true })).toBe(true)
  expect(editor.can().undo()).toBe(false)
  press('Control', { ctrlKey: true })
  expect(press('Delete', { ctrlKey: true })).toBe(true)
  expect(press('Delete', { ctrlKey: true, repeat: true })).toBe(true)
  expect(location()).toEqual([0, 0, 0])
  expect(editor.view.dom.querySelectorAll('td, th')).toHaveLength(2)
  expect(editor.state.doc.textContent).toBe('AB')
  press('z', { ctrlKey: true })
  expect(serializeMarkdown(editor.state.doc)).toBe(before)
  expect(location()).toEqual([0, 1, 0])
  expect(editor.can().undo()).toBe(false)
})

it('Delete e Ctrl+Delete não completam a sequência um do outro', () => {
  open('<table><tr><td></td><td></td></tr><tr><td></td><td>B</td></tr></table>')
  caret('')
  const { doc } = editor.state
  press('Delete')
  press('Delete', { ctrlKey: true })
  press('Delete')
  expect(editor.state.doc).toBe(doc)
  press('Delete')
  expect(editor.view.dom.querySelectorAll('tr')).toHaveLength(1)
  expect(editor.view.dom.querySelectorAll('td')).toHaveLength(2)
})

it('só a primeira célula da linha ou coluna permite a exclusão com dois toques', () => {
  open('<table><tr><td></td><td></td></tr><tr><td></td><td></td></tr></table>')
  caret('')
  const { doc } = editor.state
  press('Tab')
  expect(location()).toEqual([0, 1, 0])
  press('Delete')
  press('Delete')
  press('Tab')
  expect(location()).toEqual([1, 0, 0])
  press('Delete', { ctrlKey: true })
  press('Delete', { ctrlKey: true })
  expect(editor.state.doc).toBe(doc)
})

it('interrompe a sequência de Delete ao repetir a tecla, navegar, clicar, perder foco ou compor texto', () => {
  open('<table><tr><td>A</td><td>B</td></tr><tr><td></td><td></td></tr></table>')
  caret('')
  const { doc } = editor.state
  for (const interrupt of [
    () => press('Delete', { repeat: true }),
    () => { press('ArrowRight'); press('ArrowLeft') },
    () => press('Delete', { isComposing: true }),
    () => editor.view.dom.dispatchEvent(new Event('pointerdown')),
    () => editor.view.dom.dispatchEvent(new Event('blur')),
  ]) {
    press('Delete')
    interrupt()
    expect(editor.state.doc).toBe(doc)
  }
  press('Delete')
  expect(editor.state.doc).toBe(doc)
  press('Delete')
  expect(editor.view.dom.querySelectorAll('tr')).toHaveLength(1)
  expect(location()).toEqual([0, 0, 0])
})

it.each([
  [false, '<tr><td></td><td></td></tr>'],
  [false, '<tr><td>B</td><td rowspan="2">A</td></tr><tr><td></td></tr>'],
  [true, '<tr><td></td></tr><tr><td></td></tr>'],
  [true, '<tr><td>B</td><td></td></tr><tr><td colspan="2">A</td></tr>'],
] as const)('protege o último eixo e as mesclagens com conteúdo (Ctrl=%s, %s)', (ctrlKey, rows) => {
  open('<table>' + rows + '</table>')
  caret('')
  const { doc } = editor.state
  press('Delete', { ctrlKey })
  press('Delete', { ctrlKey })
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it.each([
  '<td style="background-color:#315b78"></td>', '<td align="center"></td>',
  '<td data-valign="middle"></td>', '<td data-cell-rotation="90"></td>', '<td data-hidden-borders="12"></td>',
  '<td><p data-indent="2"></p></td>', '<td><p style="text-align:right"></p></td>',
  '<td>&nbsp;</td>', '<td><p><br></p></td>', '<td><p></p><p></p></td>',
  '<td><ul><li></li></ul></td>', '<td><hr></td>', '<td>Texto</td>',
])('preserva linhas e colunas com conteúdo ou formatação em outra célula (%s)', cell => {
  open('<table><tr><td></td>' + cell + '</tr><tr>' + cell + '<td>D</td></tr></table>')
  caret('')
  const { doc } = editor.state
  for (const ctrlKey of [false, true]) {
    press('Delete', { ctrlKey })
    press('Delete', { ctrlKey })
    expect(editor.state.doc).toBe(doc)
    expect(editor.can().undo()).toBe(false)
  }
})

it('um espaço comum já protege tanto a linha quanto a coluna', () => {
  open('<table><tr><td></td><td></td></tr><tr><td></td><td></td></tr></table>')
  caret('')
  press('Tab')
  press('Tab')
  press('Tab')
  editor.commands.insertContent(' ')
  const { doc } = editor.state
  expect(doc.textContent).toBe(' ')
  press('Tab', { shiftKey: true })
  press('Delete')
  press('Delete')
  press('Tab', { shiftKey: true })
  press('Delete', { ctrlKey: true })
  press('Delete', { ctrlKey: true })
  expect(editor.state.doc).toBe(doc)
})

it('Tab e Shift+Tab seguem a ordem de leitura, sem selecionar ou substituir o texto de destino', () => {
  open('<p>Antes</p>' + grid + '<p>Depois</p>')
  const doc = editor.state.doc
  caret('Cor', 2)
  expect(press('Tab')).toBe(true)
  expect(location()).toEqual([1, 0, 0])
  expect(press('Tab', { shiftKey: true })).toBe(true)
  expect(location()).toEqual([0, 1, 0])
  press('Tab', { shiftKey: true })
  press('Tab', { shiftKey: true })
  expect(editor.state.selection.$head.parent.textContent).toBe('Antes')
  expect(editor.state.selection.$head.parentOffset).toBe(5)
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
  caret('Nome')
  press('Tab')
  editor.commands.insertContent('Nova ')
  expect(editor.view.dom.querySelectorAll('th')[1].textContent).toBe('Nova Cor')
})

it('Shift+Tab antes da primeira célula da nota deixa o navegador escolher o foco e preserva a tabela', () => {
  open('<table><tr><td><p data-indent="3">Única</p></td></tr></table>')
  caret('Única')
  const doc = editor.state.doc
  expect(press('Tab', { shiftKey: true })).toBe(false)
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it('Ctrl+Home e Ctrl+End vão à extremidade da tabela e só outro toque alcança a da nota', () => {
  open('<p>Antes</p>' + grid + '<p>Depois</p>')
  const doc = editor.state.doc
  for (const key of ['Home', 'End']) {
    caret('Cor', 1)
    const end = key === 'End'
    expect(press(key, { ctrlKey: true })).toBe(true)
    expect(location()).toEqual(end ? [1, 1, 4] : [0, 0, 0])
    expect(press(key, { ctrlKey: true, repeat: true })).toBe(true)
    expect(location()).toEqual(end ? [1, 1, 4] : [0, 0, 0])
    expect(press(key, { ctrlKey: true })).toBe(true)
    expect(editor.state.selection.$head.parent).toBe(end ? doc.lastChild : doc.firstChild)
    expect(editor.state.selection.$head.parentOffset).toBe(end ? 6 : 0)
  }
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it('Ctrl+End de fora da tabela final chega à mesma célula mesclada que o atalho interno', () => {
  open('<p>Antes</p><table><tr><td>A</td><td rowspan="2">Fim</td></tr><tr><td>B</td></tr></table>')
  document.body.append(editor.view.dom)
  editor.view.focus()
  caret('Antes', 0)
  const doc = editor.state.doc
  for (let i = 0; i < 2; i++) {
    expect(press('End', { ctrlKey: true })).toBe(true)
    expect(location()).toEqual([0, 1, 3])
  }
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it('Alt+Home e Alt+End percorrem a linha, inclusive quando as bordas estão mescladas', () => {
  open('<table><tr><td rowspan="2">A</td><td>B</td><td>C</td><td rowspan="2"><p>D</p><p>Fim</p></td></tr>' +
    '<tr><td colspan="2">E</td></tr></table>')
  caret('E')
  expect(press('Home', { altKey: true })).toBe(true)
  expect(location()).toEqual([0, 0, 0])
  caret('E')
  expect(press('End', { altKey: true })).toBe(true)
  expect(location()).toEqual([0, 3, 3])
  expect(editor.state.selection.$head.parent.textContent).toBe('Fim')
  caret('B')
  press('End', { ctrlKey: true })
  expect(location()).toEqual([0, 3, 3])
  expect(editor.can().undo()).toBe(false)
})

it('preserva os atalhos de seleção e a composição de texto com Home e End', () => {
  open()
  caret('Cor', 1)
  const { selection } = editor.state
  for (const key of ['Home', 'End']) {
    for (const modifiers of [{ shiftKey: true }, { altKey: true }, { isComposing: true }, { keyCode: 229 }]) {
      expect(press(key, { ctrlKey: true, ...modifiers })).toBe(false)
      expect(editor.state.selection.eq(selection)).toBe(true)
    }
  }
})

it('Enter salta à linha inferior da mesma coluna e Shift+Enter edita apenas a célula', () => {
  open()
  caret('Cor', 2)
  const doc = editor.state.doc
  expect(press('Enter')).toBe(true)
  expect(location()).toEqual([1, 1, 0])
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
  caret('Azul', 1)
  expect(press('Enter', { shiftKey: true })).toBe(true)
  expect(location()).toEqual([1, 1, 2])
  expect(editor.state.selection.$head.parent.child(1).type.name).toBe('hardBreak')
  expect(editor.state.doc.firstChild?.childCount).toBe(2)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
})

it.each([
  ['Enter', {}, 'Azul', 3, 2, 2, 1],
  ['Tab', {}, 'Azul', 3, 2, 2, 0],
  ['Enter', { ctrlKey: true }, 'Cor', 3, 2, 1, 1],
  ['Enter', { metaKey: true }, 'Nome', 3, 2, 1, 0],
  ['ArrowLeft', { altKey: true, shiftKey: true }, 'Azul', 2, 3, 1, 1],
  ['ArrowRight', { altKey: true, shiftKey: true }, 'Ana', 2, 3, 1, 1],
] as const)('%s com %j em %s insere um único eixo e conserva a tabela no histórico',
  (key, modifiers, text, rows, columns, row, column) => {
    open()
    caret(text, 1)
    const before = serializeMarkdown(editor.state.doc)
    expect(press(key, { ...modifiers, repeat: true })).toBe(true)
    expect(serializeMarkdown(editor.state.doc)).toBe(before)
    expect(press(key, modifiers)).toBe(true)
    expect(location()).toEqual([row, column, 0])
    const table = editor.state.doc.firstChild!
    expect(table.childCount).toBe(rows)
    expect(table.firstChild?.childCount).toBe(columns)
    expect(table.textContent).toBe('NomeCorAnaAzul')
    expect(editor.state.selection.$head.parent.content.size).toBe(0)
    expect(press('z', { ctrlKey: true })).toBe(true)
    expect(serializeMarkdown(editor.state.doc)).toBe(before)
    expect(editor.can().undo()).toBe(false)
    expect(press('y', { ctrlKey: true })).toBe(true)
    expect(location()).toEqual([row, column, 0])
  })

it('mesclagens participam uma única vez da ordem de Tab e a coluna de origem sobrevive ao colspan', () => {
  open('<table><tr><td rowspan="2">A</td><td>B</td><td>C</td></tr>' +
    '<tr><td colspan="2">D</td></tr><tr><td>E</td><td>F</td><td>G</td></tr></table>')
  caret('C')
  press('Tab')
  expect(location()).toEqual([1, 1, 0])
  press('Tab')
  expect(location()).toEqual([2, 0, 0])
  caret('A')
  press('Enter')
  expect(location()).toEqual([2, 0, 0])
  caret('C')
  press('ArrowDown')
  expect(location()).toEqual([1, 1, 0])
  press('ArrowDown')
  expect(location()).toEqual([2, 2, 0])
})

it('em células vazias, as setas horizontais atravessam a mudança de linha e entram pela borda mais próxima', () => {
  open('<table><tr><th>Antes</th><th></th></tr><tr><td></td><td>Depois</td></tr></table>')
  const { doc } = editor.state
  caret('')
  expect(press('ArrowRight')).toBe(true)
  expect(location()).toEqual([1, 0, 0])
  expect(press('ArrowLeft')).toBe(true)
  expect(location()).toEqual([0, 1, 0])
  press('ArrowLeft')
  expect(location()).toEqual([0, 0, 5])
  press('Tab')
  press('ArrowRight')
  press('ArrowRight')
  expect(location()).toEqual([1, 1, 0])
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it('passa por cada célula mesclada uma vez e sai para o texto antes ou depois da tabela', () => {
  open('<p>Antes</p><table><tr><td rowspan="2"></td><td colspan="2"></td></tr>' +
    '<tr><td></td><td></td></tr></table><p>Depois</p>')
  const { doc } = editor.state
  caret('')
  for (const point of [[0, 1], [1, 1], [1, 2]]) {
    press('ArrowRight')
    expect(location()).toEqual([...point, 0])
  }
  press('ArrowRight')
  expect(editor.state.selection.$head.parent).toBe(doc.lastChild)
  expect(editor.state.selection.$head.parentOffset).toBe(0)
  caret('')
  press('ArrowLeft')
  expect(editor.state.selection.$head.parent).toBe(doc.firstChild)
  expect(editor.state.selection.$head.parentOffset).toBe(5)
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it.each(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])('%s sai da única célula sem editar e só Enter cria o parágrafo', key => {
  open('<table><tr><td></td></tr></table>')
  const { doc } = editor.state
  caret('')
  const before = key === 'ArrowLeft' || key === 'ArrowUp'
  expect(press(key)).toBe(true)
  expect(editor.state.selection).toBeInstanceOf(TableGap)
  expect(editor.state.selection.head).toBe(before ? 0 : doc.content.size)
  for (const again of [key, 'Backspace', 'Delete']) expect(press(again)).toBe(true)
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
  press('Escape')
  expect(location()).toEqual([0, 0, 0])
  expect(press(key)).toBe(true)
  expect(press('Enter')).toBe(true)
  const after = editor.state.doc
  expect(after.childCount).toBe(2)
  expect(after.child(before ? 1 : 0).eq(doc.firstChild!)).toBe(true)
  expect(editor.state.selection.$head.parent).toBe(before ? after.firstChild : after.lastChild)
  expect(editor.state.selection.$head.parentOffset).toBe(0)
  expect(parseDocument(serializeMarkdown(after), editor.schema).eq(after)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(location()).toEqual([0, 0, 0])
  expect(editor.can().undo()).toBe(false)
})

it('um parágrafo vazio dentro de uma célula com outros blocos mantém a edição local', () => {
  open('<table><tr><td>A</td><td><p></p><p>B</p></td><td>C</td></tr></table>')
  caret('')
  expect(press('ArrowLeft')).toBe(true)
  expect(location()).toEqual([0, 1, 0])
})

it('em células com texto, ↑ e ↓ saem de qualquer coluna, ← e → apenas nos extremos da tabela', () => {
  open('<p>Antes</p>' + grid + '<p>Depois</p>')
  const doc = editor.state.doc
  caret('Cor')
  expect(press('ArrowLeft')).toBe(true)
  expect(location()).toEqual([0, 1, 0])
  expect(press('ArrowUp')).toBe(true)
  expect(editor.state.selection.$head.parent).toBe(doc.firstChild)
  caret('Ana', 3)
  expect(press('ArrowRight')).toBe(true)
  expect(location()).toEqual([1, 0, 3])
  expect(press('ArrowDown')).toBe(true)
  expect(editor.state.selection.$head.parent).toBe(doc.lastChild)
  caret('Nome')
  press('ArrowLeft')
  expect(editor.state.selection.$head.parent).toBe(doc.firstChild)
  expect(editor.state.selection.$head.parentOffset).toBe(5)
  caret('Azul', 4)
  press('ArrowRight')
  expect(editor.state.selection.$head.parent).toBe(doc.lastChild)
  expect(editor.state.selection.$head.parentOffset).toBe(0)
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it.each([[';', 'orderedList'], ['.', 'bulletList'], ['l', 'taskList']])('Ctrl+%s abre uma lista acima da tabela em um só passo', (key, list) => {
  open()
  caret('Cor', 2)
  const { doc } = editor.state
  press('ArrowUp')
  expect(editor.state.selection).toBeInstanceOf(TableGap)
  expect(press(key, { ctrlKey: true })).toBe(true)
  const result = editor.state.doc
  expect(result.firstChild!.type.name).toBe(list)
  expect(result.lastChild!.eq(doc.firstChild!)).toBe(true)
  expect(result.childCount).toBe(2)
  expect(editor.state.selection.$head.parent.type.name).toBe('paragraph')
  expect(parseDocument(serializeMarkdown(result), editor.schema).eq(result)).toBe(true)
  press('z', { ctrlKey: true })
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(location()).toEqual([0, 1, 2])
  expect(editor.can().undo()).toBe(false)
  press('y', { ctrlKey: true })
  expect(editor.state.doc.eq(result)).toBe(true)
})

it('o cursor provisório obedece aos atalhos personalizados e mantém o texto na tabela', () => {
  open(grid, () => ({ bulletList: 'Alt+q' }))
  caret('Azul', 4)
  press('ArrowRight')
  const { doc } = editor.state
  press('.', { ctrlKey: true })
  expect(editor.state.doc).toBe(doc)
  expect(press('q', { altKey: true })).toBe(true)
  expect(editor.state.doc.lastChild!.type.name).toBe('bulletList')
  expect(editor.state.doc.firstChild!.eq(doc.firstChild!)).toBe(true)
})

it('as setas entram em tabelas adjacentes sem deixar parágrafos entre elas', () => {
  open(grid + '<table><tr><td>X</td><td>Y</td></tr></table>')
  const { doc } = editor.state
  for (const [text, offset, key, target, pos] of [
    ['X', 0, 'ArrowLeft', 'Azul', 4], ['Y', 1, 'ArrowUp', 'Azul', 4],
    ['Ana', 2, 'ArrowDown', 'X', 0], ['Azul', 4, 'ArrowRight', 'X', 0],
  ] as const) {
    caret(text, offset)
    press(key)
    expect(editor.state.selection.$head.parent.textContent).toBe(target)
    expect(editor.state.selection.$head.parentOffset).toBe(pos)
  }
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it('os objetos acima e abaixo recebem o cursor à esquerda sem seleção nem exclusão', () => {
  const object = '<figure data-video-id="dQw4w9WgXcQ"></figure>'
  open('<p>Antes</p>' + object + grid + object + '<p>Depois</p>')
  const { doc } = editor.state
  for (const [text, key, reverse] of [['Cor', 'ArrowUp', 'ArrowDown'], ['Ana', 'ArrowDown', 'ArrowUp']]) {
    caret(text, 2)
    const { selection } = editor.state
    press(key)
    expect(editor.state.selection.empty).toBe(true)
    expect(editor.state.selection.$head.nodeAfter?.type.name).toBe('youtubeCard')
    press('Delete')
    press(reverse)
    expect(editor.state.selection.eq(selection)).toBe(true)
    press(key)
    press(key)
    expect(editor.state.selection.$head.parent.textContent).toBe(text === 'Cor' ? 'Antes' : 'Depois')
  }
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it.each([
  ['uma linha vazia', '<p></p>'],
  ['uma imagem', '<p><img src="../assets/11111111-1111-1111-1111-111111111111.png" alt="Foto"></p>'],
])('a navegação reutiliza o início do parágrafo quando há %s junto à tabela', (name, content) => {
  open(content + grid + content)
  const { doc } = editor.state
  for (const [text, key, offset, target] of [
    ['Nome', 'ArrowLeft', 0, doc.firstChild], ['Cor', 'ArrowUp', 1, doc.firstChild],
    ['Azul', 'ArrowRight', 4, doc.lastChild], ['Ana', 'ArrowDown', 1, doc.lastChild],
  ] as const) {
    caret(text, offset)
    press(key)
    const { selection } = editor.state
    expect(selection.empty).toBe(true)
    expect(selection.$head.parent).toBe(target)
    expect(selection.$head.parentOffset).toBe(0)
    if (name === 'uma imagem') expect(selection.$head.nodeAfter?.type.name).toBe('image')
  }
  expect(editor.state.doc).toBe(doc)
  expect(editor.can().undo()).toBe(false)
})

it('as setas horizontais recolhem a seleção de texto na borda sem alcançar outra célula', () => {
  open()
  caret('Cor')
  const start = editor.state.selection.head
  editor.commands.setTextSelection({ from: start + 2, to: start })
  press('ArrowLeft')
  expect(location()).toEqual([0, 1, 0])
  editor.commands.setTextSelection({ from: start, to: start + 3 })
  press('ArrowRight')
  expect(location()).toEqual([0, 1, 3])
})

it('Alt+Enter e o menu criam um novo parágrafo mesmo se já houver texto depois da tabela', () => {
  open(grid + '<p>Depois</p>' + grid)
  caret('Nome')
  const doc = editor.state.doc
  expect(press('Enter', { altKey: true })).toBe(true)
  expect(editor.state.doc.childCount).toBe(4)
  expect(editor.state.doc.child(2).textContent).toBe('Depois')
  expect(editor.state.selection.$head.parent).toBe(editor.state.doc.child(1))
  expect(editor.state.selection.$head.parent.textContent).toBe('')
  expect(editor.state.selection.$head.parentOffset).toBe(0)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(leaveTable(editor.view, 1, doc.content.size - doc.lastChild!.nodeSize)).toBe(true)
  expect(editor.state.doc.childCount).toBe(4)
  expect(editor.state.selection.$head.parent).toBe(editor.state.doc.lastChild)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
})

it('a composição do teclado não navega, recua, insere nem substitui o texto', () => {
  open()
  caret('Azul', 1)
  const { doc, selection } = editor.state
  for (const key of ['Tab', 'Enter', 'ArrowDown', 'ArrowRight']) {
    expect(press(key, { isComposing: true })).toBe(false)
    expect(press(key, { keyCode: 229 })).toBe(false)
  }
  expect(editor.state.doc).toBe(doc)
  expect(editor.state.selection.eq(selection)).toBe(true)
})

it('ao atingir o limite da tabela, os atalhos são consumidos sem editar o documento', () => {
  open('<table>' + '<tr><td>Uma</td></tr>'.repeat(TABLE_LIMITS.rows - 1) + '<tr><td>Fim</td></tr></table>')
  caret('Fim')
  const { doc, selection } = editor.state
  expect(press('Tab')).toBe(true)
  expect(press('Enter')).toBe(true)
  expect(press('Enter', { ctrlKey: true })).toBe(true)
  expect(editor.state.doc).toBe(doc)
  expect(editor.state.selection.eq(selection)).toBe(true)
})
