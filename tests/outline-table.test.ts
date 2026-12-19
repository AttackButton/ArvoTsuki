import { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { AllSelection } from '@tiptap/pm/state'
import { cellAround, TableMap } from '@tiptap/pm/tables'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { pickedLinePositions, setPickedLines } from '../src/editor/line-selection'
import { lineDepth } from '../src/editor/list-depth'
import { ListEditing } from '../src/editor/lists'
import {
  applyOutlineTable, defaultOutlineTableOptions as defaults, prepareOutlineTable, previewOutlineTable,
} from '../src/editor/outline-table'
import { editorExtensions } from '../src/editor/schema'
import { TABLE_LIMITS } from '../src/shared/table'

let editor: Editor
afterEach(() => editor?.destroy())

function open(content: string) {
  editor = new Editor({
    extensions: [...editorExtensions(), ListEditing],
    content,
    editorProps: { handleScrollToSelection: () => true },
  })
  editor.view.dispatch(editor.state.tr.setSelection(new AllSelection(editor.state.doc)))
}

function position(text: string) {
  let result = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === text) result = pos + 1
  })
  expect(result, text).toBeGreaterThan(0)
  return result
}

function prepare() {
  const { source, error } = prepareOutlineTable(editor)
  expect(source, error).toBeDefined()
  return source!
}

function pickTitles(...titles: string[]) {
  editor.commands.setTextSelection(position(titles[0]))
  editor.view.dispatch(setPickedLines(editor.state.tr, titles.map(title => position(title) - 1)))
}

function grid(table: PMNode) {
  expect(TableMap.get(table).problems).toBeNull()
  return table.content.content.map(row => row.content.content.map(cell => cell.textContent))
}

function roundTrip() {
  const { doc, schema } = editor.state
  doc.check()
  expect(parseDocument(serializeMarkdown(doc), schema).eq(doc)).toBe(true)
}

it('usa o recuo da linha sob o cursor e preserva o restante da nota e o cursor ao desfazer', () => {
  open('<p>Raiz</p><p data-indent="1">Direito</p><p data-indent="2">Civil</p>' +
    '<p data-indent="3">Contratos</p><p></p><p data-indent="2">Penal</p>' +
    '<p data-indent="1">Economia</p><p data-indent="2">Mercado</p>')
  editor.commands.setTextSelection(position('Direito') + 3)
  const before = editor.state
  const source = prepare()
  expect(source).toMatchObject({ flat: false, blockCount: 1, itemCount: 2 })
  const options = { ...defaults, orientation: 'rows', distribution: 'items' } as const
  expect(grid(previewOutlineTable(source, options).table!)).toEqual([['Direito', 'CivilContratos', 'Penal']])
  expect(editor.state).toBe(before)
  expect(applyOutlineTable(editor, source, defaults, false)).toBe(true)
  const { doc } = editor.state
  expect(doc.content.content.map(node => node.textContent)).toEqual(['Raiz', 'DireitoCivilContratosPenal', 'Economia', 'Mercado'])
  expect(grid(doc.child(1))).toEqual([['Direito'], ['CivilContratosPenal']])
  expect(doc.child(1).attrs.tableIndent).toBe(1)
  roundTrip()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(editor.state.selection.eq(before.selection)).toBe(true)
})

it('para antes de uma linha alinhada ao texto do marcador mesmo se a próxima linha tiver filhos', () => {
  open('<ol start="5"><li><p>Curso</p><ul><li>Teoria</li></ul></li></ol>' +
    '<p data-indent="1">Provas</p><p data-indent="2">Simulados</p>')
  editor.commands.setTextSelection(position('Curso'))
  const before = editor.state.doc
  expect(applyOutlineTable(editor, prepare(), { ...defaults, titleMarkers: true }, true)).toBe(true)
  const { doc } = editor.state
  expect(doc.firstChild!.eq(before.firstChild!)).toBe(true)
  expect(grid(doc.child(1))).toEqual([['Curso'], ['Teoria']])
  expect(doc.child(1).firstChild!.firstChild!.firstChild!.attrs.start).toBe(5)
  expect(doc.child(2).textContent).toBe('Provas')
  roundTrip()
})

it('ignora os dois ancestrais e encerra o ramo ao voltar diretamente a um nível superior', () => {
  open('<ul><li><p>Caderno</p><ol start="4"><li><p>Direito</p><ul><li><p>Contratos</p>' +
    '<ol><li>Compra e venda</li><li>Locação</li></ol></li></ul></li>' +
    '<li><p>Economia</p><ul><li>Mercado</li></ul></li></ol></li></ul>')
  editor.commands.setTextSelection(position('Contratos') + 2)
  const before = editor.state.doc
  const source = prepare()
  expect(source).toMatchObject({ currentBranch: true, blockCount: 1, lineCount: 3 })
  expect(grid(previewOutlineTable(source, defaults).table!)).toEqual([['Contratos'], ['Compra e vendaLocação']])
  expect(applyOutlineTable(editor, source, defaults, false)).toBe(true)
  const root = editor.state.doc.firstChild!.firstChild!
  expect(root.firstChild!.textContent).toBe('Caderno')
  const topics = root.child(1)
  expect(topics.attrs.start).toBe(4)
  expect(topics.firstChild!.firstChild!.textContent).toBe('Direito')
  expect(topics.firstChild!.child(1).type.name).toBe('table')
  expect(topics.firstChild!.child(1).attrs.tableIndent).toBe(0)
  expect(topics.child(1).eq(before.firstChild!.firstChild!.child(1).child(1))).toBe(true)
  roundTrip()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('só a última linha simples antes dos subitens serve de título e as quebras dos filhos viram itens', () => {
  open('<p>Antes<br>Tema</p><p data-indent="1">Um<br>Dois</p><p>Depois</p>')
  editor.commands.setTextSelection(position('AntesTema'))
  expect(prepareOutlineTable(editor).source).toBeUndefined()
  editor.commands.setTextSelection(position('AntesTema') + 8)
  const before = editor.state
  const source = prepare()
  expect(source.itemCount).toBe(2)
  expect(applyOutlineTable(editor, source, { ...defaults, distribution: 'items' }, false)).toBe(true)
  const { doc } = editor.state
  expect(grid(doc.child(1))).toEqual([['Tema'], ['Um'], ['Dois']])
  expect(doc.firstChild!.textContent).toBe('Antes')
  expect(doc.lastChild!.textContent).toBe('Depois')
  roundTrip()
  editor.commands.undo()
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(editor.state.selection.eq(before.selection)).toBe(true)
})

it('não assume uma linha vazia, uma folha ou um ramo dentro de uma célula como origem', () => {
  open('<p></p><p data-indent="1">Avulsa</p><p>Outra</p>' +
    '<table><tr><td><p>Tema</p><ul><li>Detalhe</li></ul></td></tr></table>')
  for (const text of ['', 'Avulsa', 'Outra', 'Tema']) {
    editor.commands.setTextSelection(position(text))
    expect(prepareOutlineTable(editor).source, text).toBeUndefined()
  }
  expect(editor.can().undo()).toBe(false)
})

it('recusa uma tabela dentro de uma citação recuada sob a linha atual', () => {
  open('<p>Tema</p><div data-notarium="unmarked-item" data-item-indent="1"><p></p>' +
    '<blockquote><table><tr><td>Exemplo</td></tr></table></blockquote></div>')
  editor.commands.setTextSelection(position('Tema'))
  expect(prepareOutlineTable(editor).error).toMatch(/fora de tabelas/)
})

it('não converte só o início do ramo se já houver uma tabela recuada entre os subitens', () => {
  open('<p>Tema</p><p data-indent="1">Um</p><table data-table-indent="1"><tr><td>Dois</td></tr></table>' +
    '<p data-indent="1">Três</p>')
  editor.commands.setTextSelection(position('Tema'))
  expect(prepareOutlineTable(editor).error).toMatch(/fora de tabelas/)
})

it('gera por padrão título e corpo por coluna, conserva os recuos internos e desfaz em um passo', () => {
  open('<p>Antes</p><p>Direito</p><p data-indent="1"><strong>Civil</strong></p>' +
    '<p data-indent="2"><a href="https://exemplo.org/">Contratos</a></p><p data-indent="1">Penal</p>' +
    '<p>Economia</p><ul><li>Mercado</li></ul><p>Depois</p>')
  editor.commands.setTextSelection({ from: position('Direito') + 1, to: position('Depois') })
  const before = editor.state
  const source = prepare()
  expect(source).toMatchObject({ blockCount: 2, lineCount: 6, flat: false })
  const { table, rows, columns } = previewOutlineTable(source, defaults)
  expect(editor.state.doc).toBe(before.doc)
  expect([rows, columns]).toEqual([2, 2])
  expect(grid(table!)).toEqual([['Direito', 'Economia'], ['CivilContratosPenal', 'Mercado']])
  expect(table!.child(0).child(0).type.name).toBe('tableHeader')
  const body = table!.child(1).child(0)
  expect(body.type.name).toBe('tableCell')
  expect(body.content.content.map(node => node.attrs.indent)).toEqual([0, 1, 0])
  expect(body.child(0).content.eq(before.doc.child(2).content)).toBe(true)
  expect(body.child(1).content.eq(before.doc.child(3).content)).toBe(true)
  expect(applyOutlineTable(editor, source, defaults, false)).toBe(true)
  const after = editor.state
  expect(after.doc.childCount).toBe(3)
  expect(after.doc.child(0).eq(before.doc.child(0))).toBe(true)
  expect(after.doc.child(1).eq(table!)).toBe(true)
  expect(after.doc.child(2).eq(before.doc.lastChild!)).toBe(true)
  expect(cellAround(after.selection.$head)?.nodeAfter?.textContent).toBe('Direito')
  roundTrip()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(editor.state.selection.eq(before.selection)).toBe(true)
  expect(editor.can().undo()).toBe(false)
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.doc.eq(after.doc)).toBe(true)
})

it('transpõe por item, conserva netos, numeração e tarefas e completa blocos menores ou sem filhos', () => {
  open('<ol start="7"><li><p>Curso</p><ol start="3"><li><p>Teoria</p><ul>' +
    '<li data-task-checked="true" data-marker-style="square"><p>Revisar</p></li></ul></li>' +
    '<li><p>Prática</p></li></ol></li><li><p>Provas</p><ul><li>Simulados</li></ul></li><li>Notas</li></ol>')
  const markers = () => [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')]
    .map(item => item.dataset.listMarker)
  const original = markers()
  const source = prepare()
  const options = { ...defaults, titleMarkers: true, orientation: 'rows', distribution: 'items' } as const
  expect(applyOutlineTable(editor, source, options, false)).toBe(true)
  const table = editor.state.doc.firstChild!
  expect(grid(table)).toEqual([['Curso', 'TeoriaRevisar', 'Prática'], ['Provas', 'Simulados', ''], ['Notas', '', '']])
  table.forEach(row => row.forEach((cell, _, index) => {
    expect(cell.type.name).toBe(index ? 'tableCell' : 'tableHeader')
  }))
  expect(markers()).toEqual(original)
  expect(editor.view.dom.querySelector('td ol ul li[data-task-checked="true"]')?.textContent).toBe('Revisar')
  roundTrip()
})

it('mantém os marcadores dos itens por padrão e permite inverter a escolha sem alterar a fonte', () => {
  open('<ol start="4"><li><p><strong>Título</strong></p><ul><li><p>Item</p>' +
    '<ol start="9"><li>Detalhe</li></ol></li></ul></li></ol>')
  const before = editor.state.doc
  const source = prepare()
  const standard = previewOutlineTable(source, defaults).table!
  const title = standard.firstChild!.firstChild!
  const body = standard.lastChild!.firstChild!
  expect(title.firstChild!.type.name).toBe('paragraph')
  expect(title.firstChild!.firstChild!.marks[0].type.name).toBe('bold')
  expect(body.firstChild!.type.name).toBe('bulletList')
  expect(body.firstChild!.firstChild!.lastChild!.attrs.start).toBe(9)
  const reversed = { ...defaults, header: false, titleMarkers: true, markers: false }
  const result = previewOutlineTable(source, reversed).table!
  expect(result.firstChild!.firstChild!.type.name).toBe('tableCell')
  expect(result.firstChild!.firstChild!.firstChild!.attrs.start).toBe(4)
  expect(result.lastChild!.firstChild!.content.content.map(n => n.type.name)).toEqual(['paragraph', 'paragraph'])
  expect(previewOutlineTable(source, defaults).table!.eq(standard)).toBe(true)
  expect(editor.state.doc).toBe(before)
})

it('preserva a tarefa e o estado do título mesmo ao remover sua numeração', () => {
  open('<ol><li data-task-checked="true"><p>Título</p><ul><li>Item</li></ul></li></ol>')
  expect(applyOutlineTable(editor, prepare(), defaults, false)).toBe(true)
  expect(editor.view.dom.querySelector('th ol')).toBeNull()
  expect(editor.view.dom.querySelector('th li[data-checked="true"] p')?.textContent).toBe('Título')
  expect(editor.view.dom.querySelector('td li[data-list-marker]')?.textContent).toBe('Item')
  roundTrip()
})

it('permite desligar cabeçalhos, hierarquia e marcadores separadamente e mantém as caixas de tarefa', () => {
  open('<ul><li><p>Assunto</p><ul><li><p>Item</p><ul><li>Detalhe</li></ul></li>' +
    '<li data-task-checked="true">Concluído</li></ul></li></ul>')
  const source = prepare()
  const flat = previewOutlineTable(source, { ...defaults, hierarchy: false, header: false }).table!
  expect(flat.firstChild!.firstChild!.type.name).toBe('tableCell')
  const plain = previewOutlineTable(source, { ...defaults, markers: false }).table!
  for (const [table, extraIndent] of [[flat, 0], [plain, 1]] as const) {
    const depths: number[] = []
    table.descendants((node, pos) => {
      if (node.isTextblock && ['Item', 'Detalhe'].includes(node.textContent))
        depths.push(lineDepth(table.resolve(pos), node))
    })
    expect(depths[1] - depths[0]).toBe(extraIndent)
  }
  expect(applyOutlineTable(editor, source, { ...defaults, markers: false }, false)).toBe(true)
  expect(grid(editor.state.doc.firstChild!)).toEqual([['Assunto'], ['ItemDetalheConcluído']])
  expect(editor.view.dom.querySelector('table ul:not([data-type="taskList"])')).toBeNull()
  expect(editor.view.dom.querySelector('table li[data-checked="true"] p')?.textContent).toBe('Concluído')
  roundTrip()
})

it('copia abaixo de um trecho plano sem partir a fonte, duplicar a âncora do título ou incluir a linha seguinte', () => {
  const id = '01999999-0000-4000-8000-000000000011'
  open('<h2 data-heading-id="' + id + '">Plano</h2><p>Um<br><em>Dois</em></p><p>Fora</p>')
  editor.commands.setTextSelection({ from: position('Plano'), to: position('Fora') })
  const before = editor.state.doc
  const source = prepare()
  expect(source.flat).toBe(true)
  const options = { ...defaults, header: false }
  expect(grid(previewOutlineTable(source, { ...options, orientation: 'rows' }).table!)).toEqual([['Plano', 'Um', 'Dois']])
  expect(applyOutlineTable(editor, source, options, true)).toBe(true)
  const { doc } = editor.state
  const table = doc.child(2)
  expect(grid(table)).toEqual([['Plano'], ['Um'], ['Dois']])
  expect(table.child(0).child(0).type.name).toBe('tableCell')
  expect(table.child(0).child(0).firstChild!.attrs.headingId).not.toBe(id)
  expect(table.child(2).child(0).firstChild!.firstChild!.marks[0].type.name).toBe('italic')
  expect(doc.child(0).eq(before.child(0))).toBe(true)
  expect(doc.child(1).eq(before.child(1))).toBe(true)
  expect(doc.child(3).eq(before.child(2))).toBe(true)
  roundTrip()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('separa uma faixa numerada sem perder o início da lista seguinte', () => {
  open('<ol start="7"><li>Antes</li><li>Um</li><li>Dois</li><li>Depois</li></ol>')
  editor.commands.setTextSelection({ from: position('Um'), to: position('Dois') + 4 })
  expect(applyOutlineTable(editor, prepare(), { ...defaults, header: false }, false)).toBe(true)
  const { doc } = editor.state
  expect(doc.child(0).attrs.start).toBe(7)
  expect(grid(doc.child(1))).toEqual([['Um'], ['Dois']])
  expect(doc.child(2).attrs.start).toBe(10)
  expect([...editor.view.dom.querySelectorAll<HTMLElement>('li')].map(item => item.dataset.listMarker))
    .toEqual(['7.', '8.', '9.', '10.'])
  roundTrip()
})

it('converte um ramo dentro da lista sem absorver irmãos ou mover a tabela para fora do pai', () => {
  open('<ul><li><p>Pai</p><ul><li>Antes</li><li><p>Bloco</p><ul><li>Filho</li></ul></li>' +
    '<li>Depois</li></ul></li><li>Outra raiz</li></ul>')
  editor.commands.setTextSelection({ from: position('Bloco'), to: position('Filho') + 5 })
  const before = editor.state.doc
  expect(applyOutlineTable(editor, prepare(), defaults, false)).toBe(true)
  const list = editor.state.doc.firstChild!
  const parent = list.firstChild!
  expect(parent.content.content.map(child => child.textContent)).toEqual(['Pai', 'Antes', 'BlocoFilho', 'Depois'])
  expect(grid(parent.child(2))).toEqual([['Bloco'], ['Filho']])
  expect(list.lastChild!.eq(before.firstChild!.lastChild!)).toBe(true)
  expect(cellAround(editor.state.selection.$head)?.nodeAfter?.textContent).toBe('Bloco')
  roundTrip()
})

it('limita a substituição às linhas selecionadas entre quebras simples do mesmo parágrafo', () => {
  open('<p>Antes<br>Um<br>Dois<br>Depois</p>')
  const before = editor.state.doc
  const from = position('AntesUmDoisDepois') + 'Antes\n'.length
  editor.commands.setTextSelection({ from, to: from + 'Um\nDois'.length })
  expect(applyOutlineTable(editor, prepare(), { ...defaults, header: false }, false)).toBe(true)
  const { doc } = editor.state
  expect(doc.content.content.map(node => node.textContent)).toEqual(['Antes', 'UmDois', 'Depois'])
  expect(grid(doc.child(1))).toEqual([['Um'], ['Dois']])
  roundTrip()
  editor.commands.undo()
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('inclui os ramos ao escolher títulos pelos marcadores e restaura a escolha com Desfazer', () => {
  open('<ul><li><p>A</p><ul><li>a</li></ul></li><li>Fora</li><li><p>B</p><ul><li>b</li></ul></li></ul>')
  editor.commands.setTextSelection(position('A'))
  const picks = [position('A') - 1, position('B') - 1]
  editor.view.dispatch(setPickedLines(editor.state.tr, picks, true))
  const before = editor.state.doc
  expect(applyOutlineTable(editor, prepare(), defaults, false)).toBe(true)
  expect(grid(editor.state.doc.child(0))).toEqual([['A', 'B'], ['a', 'b']])
  expect(editor.state.doc.child(1).textContent).toBe('Fora')
  roundTrip()
  editor.commands.undo()
  expect(editor.state.doc.eq(before)).toBe(true)
  expect(pickedLinePositions(editor.state)).toEqual(picks)
})

it('reconhece três listas numeradas separadas por espaços e pelo recuo de um marcador removido', () => {
  const branch = (n: number) => `<ol start="${n}"><li><p>Tema ${n}</p></li></ol>` +
    `<ul><li data-item-indent="1"><p>Parte ${n}</p></li></ul>` +
    `<ol><li data-item-indent="3" data-line-indent="-1"><p>Detalhe ${n}</p></li></ol>`
  open(branch(1) + '<p>&nbsp; <br></p>' + branch(2) +
    '<div data-notarium="unmarked-item" data-item-indent="5" data-line-indent="-5"><p></p></div>' +
    branch(3) + '<p data-indent="1"></p>')
  const before = editor.state.doc
  const source = prepare()
  expect(source.blockCount).toBe(3)
  expect(applyOutlineTable(editor, source, { ...defaults, titleMarkers: true }, false)).toBe(true)
  const table = editor.state.doc.firstChild!
  expect(grid(table)).toEqual([
    ['Tema 1', 'Tema 2', 'Tema 3'],
    ['Parte 1Detalhe 1', 'Parte 2Detalhe 2', 'Parte 3Detalhe 3'],
  ])
  expect(table.firstChild!.content.content.map(cell => cell.firstChild!.attrs.start)).toEqual([1, 2, 3])
  roundTrip()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('distingue um marcador vazio de um parágrafo sem marcador que só contém espaços', () => {
  open('<p>A</p><ul><li><p></p></li></ul>' +
    '<div data-notarium="unmarked-item" data-item-indent="2"><p>&nbsp;</p></div>' +
    '<p>B</p><p data-indent="1">Item</p>')
  const table = previewOutlineTable(prepare(), defaults).table!
  expect(grid(table)).toEqual([['A', 'B'], ['', 'Item']])
  expect(table.child(1).firstChild!.firstChild!.type.name).toBe('bulletList')
})

it('usa o recuo de cada título, aceita escolha inversa e separa quebras de subitens sem criar títulos', () => {
  open('<p>Primeiro</p><p data-indent="1">Um<br>Dois</p><p>Intervalo</p>' +
    '<table><tr><td>Preservada</td></tr></table><p>Pai</p>' +
    '<p data-indent="2">Segundo</p><p data-indent="4">Três<br>Quatro</p>' +
    '<p data-indent="1">Parada</p><p>Último</p><p data-indent="1">Cinco</p><p>Fim</p>')
  pickTitles('Último', 'Segundo', 'Primeiro')
  const before = editor.state
  const source = prepare()
  expect(source).toMatchObject({ pickedBranches: true, blockCount: 3, itemCount: 5 })
  const options = { ...defaults, orientation: 'rows', distribution: 'items' } as const
  expect(grid(previewOutlineTable(source, options).table!)).toEqual([
    ['Primeiro', 'Um', 'Dois'], ['Segundo', 'Três', 'Quatro'], ['Último', 'Cinco', ''],
  ])
  expect(applyOutlineTable(editor, source, defaults, false)).toBe(true)
  const { doc } = editor.state
  expect(grid(doc.firstChild!)).toEqual([['Primeiro', 'Segundo', 'Último'], ['UmDois', 'TrêsQuatro', 'Cinco']])
  expect(doc.content.content.slice(1).map(n => n.textContent)).toEqual(['Intervalo', 'Preservada', 'Pai', 'Parada', 'Fim'])
  roundTrip()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(pickedLinePositions(editor.state)).toEqual(pickedLinePositions(before))
})

it('interrompe o ramo antes do próximo título escolhido e não duplica linhas ou trechos sobrepostos', () => {
  open('<p>Título longo</p><p data-indent="1">A</p><p data-indent="1">Outro</p>' +
    '<p data-indent="2">B</p><p data-indent="1">Irmão</p><p>Sem filhos</p><p>Final</p>')
  const { doc, tr } = editor.state
  const first = position('Título longo')
  const spans = [first, first + 7, position('Outro'), position('Sem filhos')].map(from => ({ from, to: from + 2 }))
  const selection = DisjointTextSelection.create(doc, spans, first, false)
  editor.view.dispatch(tr.setSelection(selection))
  expect(applyOutlineTable(editor, prepare(), defaults, false)).toBe(true)
  expect(grid(editor.state.doc.firstChild!)).toEqual([['Título longo', 'Outro', 'Sem filhos'], ['A', 'B', '']])
  expect(editor.state.doc.content.content.slice(1).map(n => n.textContent)).toEqual(['Irmão', 'Final'])
  roundTrip()
  editor.commands.undo()
  expect(editor.state.selection.eq(selection)).toBe(true)
})

it('mantém o limite explícito quando o arraste inclui mais de uma linha', () => {
  open('<p>A</p><p data-indent="1">Um</p><p data-indent="1">Dois</p><p>B</p><p data-indent="1">Três</p>')
  const { doc, tr } = editor.state
  const spans = [{ from: position('A'), to: position('Um') + 1 }, { from: position('B'), to: position('B') + 1 }]
  editor.view.dispatch(tr.setSelection(DisjointTextSelection.create(doc, spans, spans[0].from, false)))
  expect(grid(previewOutlineTable(prepare(), defaults).table!)).toEqual([['A', 'B'], ['Um', '']])
})

it('impede incluir uma tabela recuada sob um dos títulos escolhidos', () => {
  open('<p>A</p><p data-indent="1">Um</p><p>B</p><p data-indent="1">Dois</p>' +
    '<table data-table-indent="1"><tr><td>Três</td></tr></table>')
  pickTitles('A', 'B')
  expect(prepareOutlineTable(editor).error).toMatch(/fora de tabelas/)
  expect(editor.can().undo()).toBe(false)
})

it('deixa os descendentes fora do trecho de texto na nota mesmo quando o título vira cabeçalho', () => {
  open('<ul><li><p>Título</p><ol><li>Primeiro</li><li>Restante</li></ol></li><li>Vizinho</li></ul>')
  editor.commands.setTextSelection({ from: position('Título'), to: position('Restante') })
  const marker = () => editor.view.dom.querySelector<HTMLElement>(':scope > ol > li:last-child')?.dataset.listMarker
  expect(applyOutlineTable(editor, prepare(), defaults, false)).toBe(true)
  const { doc } = editor.state
  expect(grid(doc.child(0))).toEqual([['Título'], ['Primeiro']])
  expect(doc.child(1).textContent).toBe('Restante')
  expect(marker()).toBe('b.')
  expect(doc.child(2).textContent).toBe('Vizinho')
  roundTrip()
})

it('usa as linhas tocadas pelos trechos intercalados e mantém as intermediárias na nota', () => {
  open('<p>Alfa</p><p>Preservada</p><p>Beta</p>')
  const { doc, tr } = editor.state
  const spans = ['Alfa', 'Beta'].map(text => ({ from: position(text), to: position(text) + 2 }))
  const selection = DisjointTextSelection.create(doc, spans, spans[0].from, false)
  editor.view.dispatch(tr.setSelection(selection))
  expect(applyOutlineTable(editor, prepare(), { ...defaults, header: false }, false)).toBe(true)
  expect(grid(editor.state.doc.firstChild!)).toEqual([['Alfa'], ['Beta']])
  expect(editor.state.doc.lastChild!.eq(doc.child(1))).toBe(true)
  editor.commands.undo()
  expect(editor.state.selection.eq(selection)).toBe(true)
})

it('recusa a seleção dentro de uma célula ou contendo uma tabela sem criar histórico', () => {
  open('<p>Antes</p><table><tr><td><p>Um</p><p>Dois</p></td></tr></table><p>Depois</p>')
  const { doc } = editor.state
  expect(prepareOutlineTable(editor).error).toBeTruthy()
  editor.commands.setTextSelection({ from: position('Um'), to: position('Dois') + 4 })
  expect(prepareOutlineTable(editor).source).toBeUndefined()
  expect(editor.can().undo()).toBe(false)
  editor.commands.selectWholeTable()
  const selected = editor.state
  expect(prepareOutlineTable(editor).source).toBeUndefined()
  expect(editor.state).toBe(selected)
  expect(editor.state.doc).toBe(doc)
})

it('recusa uma prévia desatualizada sem sobrescrever novas edições', () => {
  open('<p>Tema</p><p data-indent="1">Detalhe</p>')
  const source = prepare()
  editor.commands.insertContent('Atualizado')
  for (const copy of [true, false]) expect(applyOutlineTable(editor, source, defaults, copy)).toBe(false)
  expect(editor.state.doc.textContent).toBe('Atualizado')
})

it('detecta uma tabela dentro de uma citação selecionada como um único bloco', () => {
  open('<blockquote><p>Introdução</p><table><tr><td>Texto</td></tr></table></blockquote>')
  editor.commands.setNodeSelection(0)
  expect(prepareOutlineTable(editor).error).toMatch(/tabela/)
  expect(editor.can().undo()).toBe(false)
})

it('mantém o espaço externo e separa os blocos mesmo com parágrafos vazios', () => {
  open('<p></p><p>A</p><p></p><p data-indent="1">Um</p><p></p><p data-indent="2">Dois</p>' +
    '<p></p><p>B</p><p data-indent="1">Três</p><p></p>')
  expect(applyOutlineTable(editor, prepare(), defaults, false)).toBe(true)
  const { doc } = editor.state
  expect(doc.content.content.map(node => node.type.name)).toEqual(['paragraph', 'table', 'paragraph'])
  expect(grid(doc.child(1))).toEqual([['A', 'B'], ['UmDois', 'Três']])
  expect(doc.child(1).child(1).child(0).content.content.map(line => line.attrs.indent)).toEqual([0, 0, 1])
  roundTrip()
})

it('verifica o limite na orientação escolhida antes de editar a nota', () => {
  open('<p>Tema</p><p data-indent="1">Item</p>'.repeat(TABLE_LIMITS.columns + 1))
  const source = prepare()
  const original = editor.state.doc
  expect(previewOutlineTable(source, defaults).error).toBeTruthy()
  expect(applyOutlineTable(editor, source, defaults, false)).toBe(false)
  expect(editor.state.doc).toBe(original)
  const rotated = previewOutlineTable(source, { ...defaults, orientation: 'rows' })
  expect(rotated.table!.childCount).toBe(TABLE_LIMITS.columns + 1)
})

it('conta as células vazias ao verificar o limite e permite agrupar o conteúdo que caberia em duas linhas', () => {
  const { columns, cells } = TABLE_LIMITS
  open('<p>Tema</p>' + '<p data-indent="1">Item</p>'.repeat(Math.floor(cells / columns)) +
    '<p>Outro</p>'.repeat(columns - 1))
  const source = prepare()
  const items = previewOutlineTable(source, { ...defaults, distribution: 'items' })
  expect(items.rows * items.columns).toBeGreaterThan(cells)
  expect(items.error).toBeTruthy()
  expect(items.table).toBeUndefined()
  const grouped = previewOutlineTable(source, defaults)
  expect(TableMap.get(grouped.table!)).toMatchObject({ width: columns, height: 2, problems: null })
})
