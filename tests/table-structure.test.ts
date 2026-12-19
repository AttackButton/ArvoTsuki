import { Editor } from '@tiptap/core'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'
import { pickAxis } from '../src/editor/table-ranges'
import { canDuplicateAxis, duplicateAxis, insertAxis, tableReference } from '../src/editor/table-structure'
import { convertToRegularGrid, mergedCellCount, regularGrid, splitTable, subdivideTable } from '../src/editor/table-split'

const sample = '<tr data-row-height="61"><th data-colwidth="101">A</th><th>B</th><th data-colwidth="150">C</th></tr>' +
  '<tr><td data-colwidth="101"><strong>D</strong></td><td style="background-color:#abcdef">E</td><td data-colwidth="150">F</td></tr>' +
  '<tr data-row-height="82"><td data-colwidth="101">G</td><td>H</td><td data-colwidth="150">I</td></tr>'
let editor: Editor
function open(rows = sample) {
  editor = new Editor({ extensions: [...editorExtensions(), EditorShortcuts], content: '<table data-table-indent="2">' + rows + '</table><p>Fim</p>' })
  return editor.view
}
afterEach(() => editor?.destroy())
const table = () => editor.state.doc.firstChild!
const ref = (row: number, column: number) => ({ tablePos: 0, row, column })
function position(row: number, column: number) {
  const map = TableMap.get(table())
  return 1 + map.map[row * map.width + column]
}
function caret(row: number, column: number) {
  editor.commands.setTextSelection(position(row, column) + 2)
}
function select(a: number, b: number) {
  const { state } = editor
  editor.view.dispatch(state.tr.setSelection(CellSelection.create(state.doc, a, b)))
}
function roundTrip() {
  const doc = editor.state.doc
  doc.check()
  doc.descendants(node => {
    if (node.type.name === 'table') expect(TableMap.get(node).problems).toBeNull()
  })
  expect(parseDocument(serializeMarkdown(doc), editor.schema).eq(doc)).toBe(true)
}
const heights = () => table().content.content.map(row => row.attrs.rowHeight)
const widths = () => table().content.content.map(row => row.content.content.flatMap(cell =>
  cell.attrs.colwidth ?? Array(cell.attrs.colspan).fill(0)))

it('insere um lote de linhas vazias com a altura mínima de origem e mantém a coluna do cursor', () => {
  const view = open()
  caret(0, 1)
  const before = editor.state
  expect(insertAxis(view, 'row', 'after', 3)).toBe(true)
  expect(heights()).toEqual([61, 61, 61, 61, null, 82])
  expect(tableReference(editor.state)).toEqual(ref(1, 1))
  expect(widths()).toEqual(Array(6).fill([101, 0, 150]))
  for (const row of table().content.content.slice(1, 4)) {
    expect(row.textContent).toBe('')
    expect(row.content.content.every(cell => cell.type.name === 'tableCell')).toBe(true)
  }
  expect(table().child(4).eq(before.doc.firstChild!.child(1))).toBe(true)
  roundTrip()
  const inserted = editor.state.doc
  editor.commands.insertContent('Novo')
  runEditorAction(editor, 'undo')
  expect(editor.state.doc.eq(inserted)).toBe(true)
  runEditorAction(editor, 'undo')
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(editor.state.selection.eq(before.selection)).toBe(true)
  runEditorAction(editor, 'redo')
  expect(editor.state.doc.eq(inserted)).toBe(true)
  expect(tableReference(editor.state)).toEqual(ref(1, 1))
})

it('distingue a linha vizinha automática da última linha e respeita a opção de usar medidas padrão', () => {
  const view = open()
  caret(1, 2)
  expect(insertAxis(view, 'row', 'before', 2)).toBe(true)
  expect(heights()).toEqual([61, null, null, null, 82])
  expect(tableReference(editor.state)).toEqual(ref(1, 2))
  expect(insertAxis(view, 'row', 'end', 2, true, undefined, true)).toBe(true)
  expect(heights().slice(-2)).toEqual([82, 82])
  expect(tableReference(editor.state)).toEqual(ref(5, 0))
  expect(insertAxis(view, 'row', 'end', 2, false)).toBe(true)
  expect(heights().slice(-2)).toEqual([null, null])
  roundTrip()
})

it.each([
  ['before', 0, true, [101, 101, 101, 0, 150], 0],
  ['after', 1, true, [101, 0, 0, 0, 150], 2],
  ['end', 0, true, [101, 0, 150, 150, 150], 3],
  ['after', 2, false, [101, 0, 150, 0, 0], 3],
] as const)('cria colunas em %s a partir da coluna %i sem redistribuição', (where, column, keep, expected, target) => {
  const view = open()
  caret(1, column)
  const previous = editor.state.doc
  expect(insertAxis(view, 'column', where, 2, keep)).toBe(true)
  expect(tableReference(editor.state)).toEqual(ref(1, target))
  expect(widths()).toEqual(Array(3).fill(expected))
  expect(heights()).toEqual([61, null, 82])
  expect(table().attrs.tableIndent).toBe(2)
  expect(table().textContent).toBe('ABCDEFGHI')
  expect(table().firstChild!.content.content.every(cell => cell.type.name === 'tableHeader')).toBe(true)
  roundTrip()
  editor.commands.undo()
  expect(editor.state.doc.eq(previous)).toBe(true)
})

it('preserva o alinhamento e o modo automático do Markdown simples pelos quatro comandos da barra', () => {
  open('<tr><th align="right">A</th></tr><tr><td align="right">B</td></tr>')
  editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'tableIndent', 0))
  caret(1, 0)
  for (const command of ['addColumnBefore', 'addColumnAfter', 'addRowBefore', 'addRowAfter'] as const) {
    const before = editor.state.doc
    expect(editor.can()[command]()).toBe(true)
    expect(editor.state.doc).toBe(before)
    expect(editor.commands[command]()).toBe(true)
    expect(serializeMarkdown(editor.state.doc)).not.toContain('<table')
    roundTrip()
    editor.commands.undo()
    expect(editor.state.doc.eq(before)).toBe(true)
  }
})

it('insere linhas após o título usando os alinhamentos do corpo por coluna lógica', () => {
  const view = open('<tr><th rowspan="2" align="center">A</th><th colspan="2" data-colwidth="101,150" align="center">B</th></tr>' +
    '<tr><td data-colwidth="101">C</td><td align="right" data-colwidth="150">D</td></tr>' +
    '<tr><td>E</td><td align="right" data-colwidth="101">F</td><td data-colwidth="150">G</td></tr>')
  caret(0, 1)
  expect(insertAxis(view, 'row', 'after', 2)).toBe(true)
  expect(table().firstChild!.firstChild!.attrs.rowspan).toBe(4)
  for (const row of table().content.content.slice(1, 3)) {
    expect(row.content.content.map(cell => cell.attrs.align)).toEqual([null, 'right'])
    expect(row.content.content.map(cell => cell.attrs.colwidth)).toEqual([[101], [150]])
  }
  roundTrip()
})

it('mantém o alinhamento em cabeçalhos duplicados e usa o padrão na primeira linha de dados', () => {
  const view = open('<tr><th align="center">A</th><th align="right">B</th></tr>')
  caret(0, 0)
  const title = table().firstChild!
  expect(duplicateAxis(view, 'row')).toBe(true)
  expect(table().child(1).eq(title)).toBe(true)
  expect(insertAxis(view, 'row', 'after')).toBe(true)
  expect(table().child(2).content.content.map(cell => cell.attrs.align)).toEqual([null, null])
  roundTrip()
})

it('preserva a sintaxe Markdown ao inserir sob um cabeçalho com alinhamento igual ao dos dados', () => {
  open('<tr><th align="right">A</th></tr><tr><td align="right">B</td></tr>')
  editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'tableIndent', 0))
  caret(0, 0)
  expect(editor.commands.addRowAfter()).toBe(true)
  expect(table().child(1).firstChild!.attrs.align).toBe('right')
  expect(serializeMarkdown(editor.state.doc)).not.toContain('<table')
  roundTrip()
})

it('respeita a borda do retângulo e a linha da célula ativa mesmo com seleção invertida', () => {
  const view = open()
  select(position(2, 2), position(1, 1))
  expect(tableReference(editor.state)).toEqual(ref(1, 1))
  expect(insertAxis(view, 'column', 'after')).toBe(true)
  expect(tableReference(editor.state)).toEqual(ref(1, 3))
  expect(widths()[0]).toEqual([101, 0, 150, 150])
  roundTrip()
})

it('preserva as mesclagens atravessadas e expande as larguras da célula mesclada ao inserir colunas', () => {
  const view = open('<tr><td rowspan="2" data-colwidth="101">A</td><td colspan="2" data-colwidth="130,180">B</td></tr>' +
    '<tr><td data-colwidth="130">C</td><td data-colwidth="180">D</td></tr>')
  caret(1, 1)
  expect(insertAxis(view, 'column', 'after', 2)).toBe(true)
  expect(table().child(0).child(1).attrs).toMatchObject({ colspan: 4, colwidth: [130, 130, 130, 180] })
  expect(tableReference(editor.state)).toEqual(ref(1, 2))
  expect(insertAxis(view, 'row', 'before', 2)).toBe(true)
  expect(table().child(0).child(0).attrs.rowspan).toBe(4)
  expect(tableReference(editor.state)).toEqual(ref(1, 2))
  expect(table().textContent).toBe('ABCD')
  roundTrip()
})

it('duplica linhas com conteúdo, cores, formatação e dimensões sem atingir o original', () => {
  const view = open()
  caret(1, 0)
  const original = table().child(1)
  expect(duplicateAxis(view, 'row')).toBe(true)
  expect(table().child(2).eq(original)).toBe(true)
  expect(tableReference(editor.state)).toEqual(ref(2, 0))
  expect(duplicateAxis(view, 'column')).toBe(true)
  expect(widths()[0]).toEqual([101, 101, 0, 150])
  expect(table().child(2).child(1).eq(original.firstChild!)).toBe(true)
  expect(tableReference(editor.state)).toEqual(ref(2, 1))
  roundTrip()
})

it('só duplica mesclagens inteiramente contidas no eixo escolhido', () => {
  const view = open('<tr><td rowspan="2">A</td><td colspan="2">B</td></tr><tr><td>C</td><td>D</td></tr>')
  const before = editor.state.doc
  expect(canDuplicateAxis(editor.state, 'row', ref(0, 1))).toBe(false)
  expect(duplicateAxis(view, 'row', ref(0, 1))).toBe(false)
  expect(duplicateAxis(view, 'column', ref(0, 1))).toBe(false)
  expect(editor.state.doc).toBe(before)
  expect(duplicateAxis(view, 'column', ref(0, 0))).toBe(true)
  expect(table().child(0).child(1).attrs.rowspan).toBe(2)
  expect(table().child(1).childCount).toBe(2)
  roundTrip()
})

it('valida referências, contagens, limite combinado e autorização de escrita antes de alterar a tabela', () => {
  const view = open('<tr>' + '<td>A</td>'.repeat(40) + '</tr>')
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  const original = editor.state.doc
  expect(tableReference(editor.state)).toBeUndefined()
  expect(insertAxis(view, 'row', 'end')).toBe(false)
  for (const n of [0, -1, 1.5, 100, Infinity]) expect(insertAxis(view, 'row', 'end', n, true, ref(0, 0))).toBe(false)
  for (const invalid of [ref(1, 0), ref(0, -1), { ...ref(0, 0), tablePos: 100000 }])
    expect(insertAxis(view, 'row', 'before', 1, true, invalid)).toBe(false)
  expect(insertAxis(view, 'column', 'after', 11, true, ref(0, 0))).toBe(false)
  editor.setEditable(false)
  expect(insertAxis(view, 'column', 'after', 1, true, ref(0, 0))).toBe(false)
  expect(editor.state.doc.eq(original)).toBe(true)
})

it('subdivide a célula atual, preservando dimensões, vizinhos e conteúdo formatado no canto superior esquerdo', () => {
  const view = open()
  caret(1, 0)
  const previous = editor.state.doc
  expect(subdivideTable(view, ref(1, 0), 2, 2, false)).toBe(true)
  expect(tableReference(editor.state)).toEqual(ref(1, 0))
  expect(table().textContent).toBe('ABCDEFGHI')
  expect(heights()).toEqual([61, null, null, 82])
  expect(mergedCellCount(table())).toBe(0)
  expect(widths()).toEqual(Array(4).fill([51, 50, 0, 150]))
  expect(table().child(0).content.content.map(cell => cell.textContent)).toEqual(['A', '', 'B', 'C'])
  expect(table().child(0).child(1).type.name).toBe('tableHeader')
  expect(table().child(1).child(0).content.eq(previous.firstChild!.child(1).child(0).content)).toBe(true)
  expect(table().child(1).child(1).textContent).toBe('')
  expect(table().child(1).child(2).attrs).toMatchObject({ rowspan: 1, backgroundColor: '#abcdef' })
  expect(table().child(2).child(2).attrs.backgroundColor).toBe('#abcdef')
  expect(table().child(2).childCount).toBe(4)
  expect(table().child(2).textContent).toBe('')
  roundTrip()
  const split = editor.state.doc
  runEditorAction(editor, 'undo')
  expect(editor.state.doc.eq(previous)).toBe(true)
  runEditorAction(editor, 'redo')
  expect(editor.state.doc.eq(split)).toBe(true)
})

it('subdivide um retângulo selecionado na ordem inversa e preenche o restante sem mesclas', () => {
  const view = open()
  select(position(2, 2), position(1, 1))
  expect(subdivideTable(view, ref(1, 1), 2, 2, false)).toBe(true)
  expect(TableMap.get(table())).toMatchObject({ width: 5, height: 5 })
  expect(tableReference(editor.state)).toEqual(ref(1, 1))
  expect(mergedCellCount(table())).toBe(0)
  expect(table().child(0).content.content.map(cell => cell.textContent)).toEqual(['A', 'B', '', 'C', ''])
  expect(table().content.content.map(row => row.firstChild!.textContent)).toEqual(['A', 'D', '', 'G', ''])
  expect(table().content.content.every(row => row.childCount === 5)).toBe(true)
  expect(table().child(3).child(3).textContent).toBe('I')
  expect(table().child(4).textContent).toBe('')
  roundTrip()
})

it('pode aplicar a subdivisão à tabela inteira e mantém dimensões automáticas', () => {
  const view = open()
  caret(2, 1)
  expect(subdivideTable(view, ref(2, 1), 2, 2, true)).toBe(true)
  expect(heights()).toEqual([31, 30, null, null, 41, 41])
  expect(widths()).toEqual(Array(6).fill([51, 50, 0, 0, 75, 75]))
  expect(table().textContent).toBe('ABCDEFGHI')
  expect(tableReference(editor.state)).toEqual(ref(0, 0))
  roundTrip()
})

it('rejeita dimensões inválidas, seleções descontínuas e interseção parcial de mesclagem', () => {
  const view = open('<tr><td>A</td><td>B</td><td>C</td></tr><tr><td colspan="2">D</td><td>E</td></tr>' +
    '<tr><td>F</td><td>G</td><td>H</td></tr>')
  const before = editor.state.doc
  for (const [r, c] of [[0, 1], [1, 1], [1, 1.5], [100, 1], [1, 20], [30, 16]])
    expect(subdivideTable(view, ref(1, 0), r, c, true)).toBe(false)
  select(position(0, 1), position(2, 2))
  expect(subdivideTable(view, ref(2, 2), 2, 2, false)).toBe(false)
  pickAxis(view, ref(0, 0), 'row', [0, 2])
  expect(subdivideTable(view, ref(0, 0), 2, 2, false)).toBe(false)
  expect(editor.state.doc.eq(before)).toBe(true)
  caret(1, 0)
  expect(subdivideTable(view, ref(1, 0), 2, 2, false)).toBe(true)
  expect(mergedCellCount(table())).toBe(0)
  expect(table().child(1).content.content.map(cell => cell.textContent)).toEqual(['D', '', '', '', 'E'])
  expect(table().textContent).toBe('ABCDEFGH')
  roundTrip()
})

it('converte mesclas nos dois eixos em células independentes sem tocar nas tabelas internas', () => {
  const view = open('<tr data-row-height="56">' +
    '<th colspan="2" rowspan="2" data-colwidth="123,157" align="center" data-valign="bottom" ' +
    'data-cell-rotation="90" style="background-color:#315b78">' +
    '<p><strong>A</strong></p><table><tr><td colspan="2">Interna</td></tr></table></th>' +
    '<th data-colwidth="101">B</th></tr><tr><td data-colwidth="101">C</td></tr>' +
    '<tr><td data-colwidth="123">D</td><td colspan="2" data-colwidth="157,101">E</td></tr>')
  const source = table()
  const before = editor.state.doc
  expect(mergedCellCount(source)).toBe(2)
  const preview = regularGrid(source)!
  expect(editor.state.doc).toBe(before)
  expect(mergedCellCount(preview)).toBe(0)
  expect(convertToRegularGrid(view, ref(1, 2), source)).toBe(true)
  expect(table().eq(preview)).toBe(true)
  expect(tableReference(editor.state)).toEqual(ref(1, 2))
  expect(table().attrs).toEqual(source.attrs)
  expect(heights()).toEqual([56, null, null])
  expect(widths()).toEqual(Array(3).fill([123, 157, 101]))
  expect(table().content.content.map(row => row.content.content.map(cell => cell.textContent))).toEqual([
    ['AInterna', '', 'B'], ['', '', 'C'], ['D', 'E', ''],
  ])
  const anchor = table().firstChild!.firstChild!
  expect(anchor.content.eq(source.firstChild!.firstChild!.content)).toBe(true)
  expect(mergedCellCount(anchor.lastChild!)).toBe(1)
  const filler = table().child(1).child(1)
  expect(filler.type.name).toBe('tableHeader')
  expect(filler.attrs).toMatchObject({ align: 'center', verticalAlign: 'bottom', rotation: 90, backgroundColor: '#315b78' })
  roundTrip()
  runEditorAction(editor, 'undo')
  expect(editor.state.doc.eq(before)).toBe(true)
  runEditorAction(editor, 'redo')
  expect(table().eq(preview)).toBe(true)
})

it('completa larguras importadas e mantém o link na tabela original ao converter, subdividir e dividir', () => {
  const view = open('<tr><th colspan="2" data-colwidth="120,150">Título</th></tr><tr><td>A</td><td>B</td></tr>')
  const id = 'd21678ac-f135-4473-8154-677dffdc2d17'
  view.dispatch(editor.state.tr.setNodeAttribute(0, 'tableId', id))
  expect(convertToRegularGrid(view, ref(0, 0), table())).toBe(true)
  expect(table().attrs.tableId).toBe(id)
  expect(widths()).toEqual([[120, 150], [120, 150]])
  expect(subdivideTable(view, ref(1, 1), 2, 1, false)).toBe(true)
  expect(table().attrs.tableId).toBe(id)
  expect(splitTable(view, ref(2, 0), true)).toBe(true)
  expect(table().attrs.tableId).toBe(id)
  expect(editor.state.doc.child(1).attrs.tableId).toBeNull()
  roundTrip()
})

it('recusa conversão sem mescla, com edição desativada ou quando a prévia ficou desatualizada', () => {
  const view = open('<tr><td colspan="2">A</td></tr>')
  const source = table()
  editor.setEditable(false)
  expect(convertToRegularGrid(view, ref(0, 0), source)).toBe(false)
  editor.setEditable(true)
  editor.commands.insertContent('B')
  expect(convertToRegularGrid(view, ref(0, 0), source)).toBe(false)
  expect(convertToRegularGrid(view, ref(0, 0), table())).toBe(true)
  expect(convertToRegularGrid(view, ref(0, 0), table())).toBe(false)
})

it.each([true, false])('separa a tabela antes da linha atual, repetir cabeçalho = %s', repeat => {
  const view = open()
  caret(2, 1)
  const before = editor.state.doc
  expect(splitTable(view, ref(2, 1), repeat)).toBe(true)
  const after = editor.state.doc
  const second = after.child(1)
  expect(table().textContent).toBe('ABCDEF')
  expect(second.textContent).toBe(repeat ? 'ABCGHI' : 'GHI')
  expect(after.child(2).textContent).toBe('Fim')
  expect(second.attrs.tableIndent).toBe(2)
  expect(second.lastChild!.eq(before.firstChild!.lastChild!)).toBe(true)
  expect(tableReference(editor.state)).toEqual({ tablePos: table().nodeSize, row: Number(repeat), column: 1 })
  roundTrip()
  runEditorAction(editor, 'undo')
  expect(editor.state.doc.eq(before)).toBe(true)
  runEditorAction(editor, 'redo')
  expect(editor.state.doc.eq(after)).toBe(true)
})

it('bloqueia cortes na primeira linha e em mesclagens verticais, mas não inventa um cabeçalho', () => {
  const view = open('<tr><td rowspan="2">A</td><td>B</td></tr><tr><td>C</td></tr><tr><td>D</td><td>E</td></tr>')
  const before = editor.state.doc
  expect(splitTable(view, ref(0, 0), false)).toBe(false)
  expect(splitTable(view, ref(1, 1), false)).toBe(false)
  expect(editor.state.doc.eq(before)).toBe(true)
  expect(splitTable(view, ref(2, 0), true)).toBe(true)
  expect(editor.state.doc.child(1).textContent).toBe('DE')
  roundTrip()
})
