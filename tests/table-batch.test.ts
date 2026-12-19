import { Editor } from '@tiptap/core'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { plainTable } from '../src/editor/copy-table'
import { editorExtensions } from '../src/editor/schema'
import { bookmarkPageCursor, restorePageCursor } from '../src/editor/selection-history'
import {
  copiedGrid, copyRows, copyTableRange, deleteIndices, insertionReference, insertGridCopy,
  markTableCells, projectTableArea, replaceTableCells, sizeAxes, sortGrid, tableDeletion,
} from '../src/editor/table-batch'
import { clickedCell, invertTableSelection, pickAxis, pickAxisRange, selectedAxis, selectTableObject, tableArea, tablePick } from '../src/editor/table-ranges'
import { tableReference } from '../src/editor/table-structure'
import { tableSizeActions } from '../src/editor/table-size-actions'
import { DEFAULT_TABLE_PALETTE as palette } from '../src/shared/table-colors'

const rows = ['ABC', 'DEF', 'GHI', 'JKL'].map(row =>
  '<tr>' + [...row].map(text => '<td>' + text + '</td>').join('') + '</tr>').join('')
const merged = '<tr data-row-height="36"><th data-colwidth="90">A</th><th data-colwidth="120">B</th>' +
  '<th data-colwidth="160">C</th><th data-colwidth="70">D</th></tr>' +
  '<tr data-row-height="46"><td colspan="3" rowspan="3" data-colwidth="90,120,160" ' +
  'style="background-color:#315b78"><strong>Grupo</strong></td><td data-colwidth="70">Um</td></tr>' +
  '<tr data-row-height="56"><td data-colwidth="70">Dois</td></tr>' +
  '<tr data-row-height="66"><td data-colwidth="70">Três</td></tr>'

let editor: Editor
function open(content = rows) {
  editor = new Editor({ extensions: editorExtensions(), content: '<table>' + content + '</table><p>Fim</p>' })
  return editor.view
}
afterEach(() => editor?.destroy())
const table = () => editor.state.doc.firstChild!
const ref = (row = 0, column = 0) => ({ tablePos: 0, row, column })
const area = () => tableArea(editor.state, ref())
const cells = () => table().content.content.flatMap(row => row.content.content)
function toggle(axis: 'row' | 'column', index: number) {
  pickAxisRange(editor.view, { ...ref(), [axis]: index }, axis, index, new MouseEvent('click', { ctrlKey: true }))
}
function selectCells(anchor: number, head = anchor) {
  const { map } = TableMap.get(table())
  const { tr, doc } = editor.state
  const selection = CellSelection.create(doc, 1 + map[anchor], 1 + map[head])
  editor.view.dispatch(tr.setSelection(selection))
  return selection
}
function key(key: string) {
  const event = new KeyboardEvent('keydown', { key })
  return editor.view.someProp('handleKeyDown', handle => handle(editor.view, event))
}
function roundTrip() {
  const { doc, schema } = editor.state
  doc.check()
  doc.descendants(node => {
    if (node.type.name === 'table') expect(TableMap.get(node).problems).toBeNull()
  })
  expect(parseDocument(serializeMarkdown(doc), schema).eq(doc)).toBe(true)
}

it('iguala só os eixos explícitos de uma seleção mista e mantém células mescladas e medidas nos intervalos', () => {
  const view = open(merged)
  pickAxis(view, ref(), 'row', [0, 3], [1, 3])
  const outside = tableSizeActions(view, ref(1, 3))!
  expect(outside.row).toBeUndefined()
  const actions = tableSizeActions(view, ref(3, 3))!
  expect(actions.column).toMatchObject({ index: 3, partial: true, value: 70 })
  expect(actions.row).toMatchObject({ index: 3, partial: true, value: 66 })
  actions.column!.apply()
  expect(cells()[4].attrs.colwidth).toEqual([90, 70, 160])
  expect(cells()[4].attrs).toMatchObject({ colspan: 3, rowspan: 3, backgroundColor: '#315b78' })
  expect(area().axes).toMatchObject({ column: [1, 3], row: [0, 3] })
  tableSizeActions(view, ref(3, 3))!.row!.apply()
  expect(table().content.content.map(row => row.attrs.rowHeight)).toEqual([66, 46, 56, 66])
  roundTrip()
})

it('conserva a largura medida das colunas fora da seleção ao substituir uma largura total importada', () => {
  const view = open()
  view.dispatch(editor.state.tr.setNodeAttribute(0, 'tableWidth', 420).setMeta('addToHistory', false))
  const before = table()
  const grid = view.dom.querySelector('table')!
  Object.defineProperty(grid, 'currentCSSZoom', { value: 1.25 })
  grid.querySelectorAll('col').forEach((col, i) => {
    col.getBoundingClientRect = () => new DOMRect(0, 0, [100, 130, 190][i] * 1.25, 80)
  })
  pickAxis(view, ref(), 'column', [0, 2])
  const resize = tableSizeActions(view, ref(0, 2))!.column!
  expect(resize.value).toBe(190)
  resize.apply()
  expect(table().attrs.tableWidth).toBeNull()
  for (const row of table().content.content)
    expect(row.content.content.map(cell => cell.attrs.colwidth)).toEqual([[190], [130], [190]])
  roundTrip()
  expect(editor.commands.undo()).toBe(true)
  expect(table().eq(before)).toBe(true)
})

it('restaura uma célula única sem alterar mesclagens, cores ou formatação e sem duplicar o histórico', () => {
  const view = open('<tr data-row-height="60"><td data-colwidth="180" style="background-color:#315b78"><strong>Texto</strong></td></tr>')
  const before = table()
  const actions = tableSizeActions(view, ref())!
  expect(actions.row).toBeUndefined()
  expect(actions.column).toBeUndefined()
  actions.reset()
  expect(table().firstChild!.attrs.rowHeight).toBeNull()
  expect(cells()[0].attrs).toMatchObject({ colwidth: null, backgroundColor: '#315b78' })
  expect(cells()[0].content.eq(before.firstChild!.firstChild!.content)).toBe(true)
  roundTrip()
  tableSizeActions(view, ref())!.reset()
  editor.commands.undo()
  expect(table().eq(before)).toBe(true)
  expect(editor.can().undo()).toBe(false)
})

it('ordena e deduplica a seleção alternada, permite ajustá-la por clique e remove as marcas visuais com Esc', () => {
  const view = open()
  pickAxis(view, ref(1, 2), 'row', [3, 1, 3])
  expect(area().rows).toEqual([1, 3])
  expect(area().cells.size).toBe(6)
  expect(deleteIndices(editor.state, ref(1), 'row')).toEqual([1, 3])
  expect(deleteIndices(editor.state, ref(2), 'row')).toEqual([2])
  expect(deleteIndices(editor.state, ref(1, 1), 'column')).toEqual([1])
  const target = view.dom.querySelectorAll('td p')[7]
  expect(clickedCell(view, target)).toEqual(ref(2, 1))
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ctrlKey: true, cancelable: true }))
  expect(area().rows).toEqual([1, 2, 3])
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ctrlKey: true, cancelable: true }))
  expect(area().rows).toEqual([1, 3])
  expect(key('Escape')).toBe(true)
  expect(tablePick.getState(editor.state)).toBeNull()
  expect(view.dom.querySelectorAll('.selectedCell')).toHaveLength(0)
  expect(table().textContent).toBe('ABCDEFGHIJKL')
})

it('retirar uma linha ou coluna preserva cada cruzamento que ainda pertence ao outro eixo', () => {
  const view = open()
  const picked = () => [...view.dom.querySelectorAll('.selectedCell')].map(cell => cell.textContent).join('')
  pickAxis(view, ref(), 'row', [1, 3])
  toggle('column', 1)
  expect(picked()).toBe('BDEFHJKL')
  expect(area().cells.size).toBe(8)
  expect(selectedAxis(editor.state, 0, 'row')).toEqual([1, 3])
  expect(selectedAxis(editor.state, 0, 'column')).toEqual([1])
  expect(deleteIndices(editor.state, ref(3, 1), 'row')).toEqual([1, 3])
  expect(deleteIndices(editor.state, ref(3, 1), 'column')).toEqual([1])
  toggle('row', 1)
  expect(picked()).toBe('BEHJKL')
  toggle('column', 2)
  expect(picked()).toBe('BCEFHIJKL')
  toggle('column', 1)
  expect(picked()).toBe('CFIJKL')
  toggle('row', 3)
  expect(picked()).toBe('CFIL')
  expect(tablePick.getState(editor.state)?.axis).toBe('column')
  expect(selectedAxis(editor.state, 0, 'row')).toBeUndefined()
  toggle('column', 2)
  expect(tablePick.getState(editor.state)).toBeNull()
  expect(picked()).toBe('')
  expect(table().textContent).toBe('ABCDEFGHIJKL')
})

it('a célula avulsa entra na cópia e na edição sem incluir sua linha inteira no redimensionamento', () => {
  const view = open(rows.replace('<tr><td>A</td><td>B</td><td>C</td>', '<tr><th>A</th><th>B</th><th>C</th>'))
  selectCells(4)
  toggle('row', 3)
  expect(area().rows).toEqual([1, 3])
  expect(area().cells.size).toBe(4)
  expect(selectedAxis(editor.state, 0, 'row')).toEqual([3])
  expect(selectedAxis(editor.state, 0, 'column')).toBeUndefined()
  expect(plainTable(copiedGrid(area(), false, false, 2, 3)!)).toBe('\tE\t\nJ\tK\tL')
  expect(plainTable(copiedGrid(area(), false, true, 3, 3)!)).toBe('A\tB\tC\n\tE\t\nJ\tK\tL')
  sizeAxes(view, area(), 'row', 55)
  expect(table().content.content.map(row => row.attrs.rowHeight)).toEqual([null, null, null, 55])
  editor.commands.colorTable('cells', palette)
  expect(cells().filter(cell => cell.attrs.backgroundColor).map(cell => cell.textContent).join('')).toBe('EJKL')
  toggle('row', 0)
  replaceTableCells(view, area(), 'Novo texto')
  toggle('row', 3)
  toggle('row', 0)
  expect(tablePick.getState(editor.state)).toBeNull()
  expect(tableReference(editor.state)).toEqual(ref(1, 1))
  expect(area().cells.size).toBe(1)
  roundTrip()
})

it('restaura o retângulo original na mesma direção ao retirar a última coluna, inclusive após trocar de aba', () => {
  const view = open()
  const original = selectCells(7, 3)
  toggle('column', 2)
  expect(plainTable(copiedGrid(area(), true, false, 4, 3)!)).toBe('\t\tC\nD\tE\tF\nG\tH\tI\n\t\tL')
  const cursor = bookmarkPageCursor(editor.state)
  selectTableObject(view, 0)
  view.dispatch(restorePageCursor(editor.state.tr, cursor))
  expect(area().cells.size).toBe(8)
  toggle('column', 2)
  expect(editor.state.selection.eq(original)).toBe(true)
  expect(tablePick.getState(editor.state)).toBeNull()
  expect(editor.commands.undo()).toBe(true)
  expect(area().cells.size).toBe(8)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.selection.eq(original)).toBe(true)
})

it('conta uma célula mesclada apenas uma vez e a conserva ao retirar linhas e colunas sobrepostas', () => {
  open(merged)
  const original = selectCells(4)
  toggle('row', 2)
  toggle('column', 1)
  expect(area().cells.size).toBe(3)
  const grid = copiedGrid(area(), true, false, 4, 4)!
  expect(TableMap.get(grid).problems).toBeNull()
  expect(plainTable(grid)).toBe('\tB\t\t\nGrupo\t\t\t\n\t\t\tDois\n\t\t\t')
  toggle('column', 1)
  toggle('row', 2)
  expect(editor.state.selection.eq(original)).toBe(true)
})

it('Ctrl na seta de outra tabela inicia uma nova seleção', () => {
  const view = open()
  const pos = table().nodeSize
  view.dispatch(editor.state.tr.insert(pos, table()))
  selectCells(4)
  const next = { ...ref(2), tablePos: pos }
  pickAxisRange(view, next, 'row', 2, new MouseEvent('click', { ctrlKey: true }))
  expect(tableArea(editor.state, next).cells.size).toBe(3)
  expect([...view.dom.querySelectorAll('.selectedCell')].map(cell => cell.textContent)).toEqual([...'GHI'])
})

it('a seleção cruzada copia espaços vazios, edita a união e dimensiona somente as faixas escolhidas', () => {
  const view = open()
  pickAxis(view, ref(), 'column', [1])
  toggle('row', 1)
  const grid = copiedGrid(area(), true, false, 4, 3)!
  expect(plainTable(grid)).toBe('\tB\t\nD\tE\tF\n\tH\t\n\tK\t')
  expect(TableMap.get(grid).problems).toBeNull()
  sizeAxes(view, area(), 'column', 90)
  sizeAxes(view, area(), 'row', 55)
  expect(table().content.content.map(row => row.attrs.rowHeight)).toEqual([null, 55, null, null])
  expect(cells().map(cell => cell.attrs.colwidth)).toEqual(Array(4).fill([null, [90], null]).flat())
  const colored = () => cells().filter(cell => cell.attrs.backgroundColor).map(cell => cell.textContent).join('')
  editor.commands.colorTable('rows', palette)
  expect(colored()).toBe('DEF')
  editor.commands.colorTable('rows', null)
  editor.commands.colorTable('columns', palette)
  expect(colored()).toBe('BEHK')
  editor.commands.colorTable('cells', palette)
  expect(colored()).toBe('BDEFHK')
  const before = table()
  expect(key('Delete')).toBe(true)
  expect(table().textContent).toBe('ACGIJL')
  editor.commands.undo()
  expect(table().eq(before)).toBe(true)
  roundTrip()
})

it('a seleção mista conta uma mesclagem uma única vez, mesmo quando sai uma das faixas', () => {
  const view = open(merged)
  pickAxis(view, ref(), 'row', [2])
  toggle('column', 1)
  expect(area().cells.size).toBe(3)
  const grid = copiedGrid(area(), true, false, 4, 4)!
  expect(TableMap.get(grid).problems).toBeNull()
  expect(grid.textContent).toBe('BGrupoDois')
  expect(grid.child(1).firstChild!.attrs).toMatchObject({ rowspan: 3, colspan: 3 })
  toggle('column', 1)
  expect(area().cells.size).toBe(2)
  expect(tablePick.getState(editor.state)?.axis).toBe('row')
  expect([...view.dom.querySelectorAll('.selectedCell')].map(cell => cell.textContent)).toEqual(['Grupo', 'Dois'])
})

it('copiar e apagar respeitam o destaque quando uma mesclagem começa acima do retângulo', () => {
  const view = open('<tr><td>A</td><td rowspan="2">B</td><td>C</td></tr>' +
    '<tr><td>D</td><td>F</td></tr><tr><td>G</td><td>H</td><td>I</td></tr>')
  selectCells(3, 5)
  expect([...view.dom.querySelectorAll('.selectedCell')].map(cell => cell.textContent)).toEqual(['D', 'F'])
  const selection = area()
  expect(plainTable(copiedGrid(selection, true, false, 1, 3)!)).toBe('D\t\tF')
  invertTableSelection(view)
  const other = projectTableArea(area(), 'packed')
  expect(plainTable(copiedGrid(other, true, false, other.rows.length, other.columns.length)!)).toBe('A\tB\tC\nG\tH\tI')
  invertTableSelection(view)
  const original = table()
  expect(key('Delete')).toBe(true)
  expect(table().textContent).toBe('ABCGHI')
  expect(table().child(0).child(1).attrs.rowspan).toBe(2)
  editor.commands.undo()
  expect(table().eq(original)).toBe(true)
  roundTrip()
})

it('respeita um retângulo invertido e só considera as colunas quando a seleção cobre toda a altura', () => {
  const view = open()
  const { map } = TableMap.get(table())
  const select = (from: number, to: number) => view.dispatch(view.state.tr.setSelection(
    CellSelection.create(view.state.doc, 1 + map[from], 1 + map[to])))
  select(11, 4)
  expect(area().rows).toEqual([1, 2, 3])
  expect(area().columns).toEqual([1, 2])
  expect(selectedAxis(editor.state, 0, 'column')).toBeUndefined()
  select(11, 1)
  expect(selectedAxis(editor.state, 0, 'column')).toEqual([1, 2])
  expect(selectedAxis(editor.state, 0, 'row')).toBeUndefined()
})

it('aplica marcas, fundo e conteúdo sem alterar a coluna intermediária e desfaz cada operação separadamente', () => {
  const view = open()
  pickAxis(view, ref(), 'column', [0, 2])
  const marked = () => cells().map(cell => !!cell.firstChild?.firstChild?.marks.some(mark => mark.type.name === 'bold'))
  markTableCells(view, area(), 'bold', false)
  expect(marked()).toEqual(Array(4).fill([true, false, true]).flat())
  editor.commands.colorTable('cells', palette)
  const colored = table()
  expect(cells().map(cell => cell.attrs.backgroundColor)).toEqual(Array(4).fill([palette.primary, null, palette.primary]).flat())
  markTableCells(view, area(), 'bold', true)
  expect(marked()).toEqual(Array(12).fill(false))
  editor.commands.undo()
  expect(table().eq(colored)).toBe(true)
  replaceTableCells(view, area(), 'Escolha')
  expect(plainTable(table())).toBe(['B', 'E', 'H', 'K'].map(text => 'Escolha\t' + text + '\tEscolha').join('\n'))
  expect(key('Delete')).toBe(true)
  expect(plainTable(table())).toBe('\tB\t\n\tE\t\n\tH\t\n\tK\t')
  editor.commands.undo()
  editor.commands.undo()
  expect(table().eq(colored)).toBe(true)
  roundTrip()
})

it('a seleção invertida preserva o sentido após trocar de aba e aceita faixas adicionais', () => {
  const view = open()
  const native = selectCells(7, 3)
  invertTableSelection(view)
  const saved = bookmarkPageCursor(editor.state)
  selectTableObject(view, 0)
  view.dispatch(restorePageCursor(editor.state.tr, saved))
  invertTableSelection(view)
  expect(editor.state.selection.eq(native)).toBe(true)
  pickAxis(view, ref(), 'column', [1], [1])
  invertTableSelection(view)
  const visible = () => [...view.dom.querySelectorAll('.selectedCell')].map(node => node.textContent).join('')
  expect(visible()).toBe('ACGIJL')
  expect(area().rows).toEqual([0, 2, 3])
  expect(area().columns).toEqual([0, 2])
  toggle('row', 1)
  expect(visible()).toBe('ACDEFGIJL')
  invertTableSelection(view)
  expect(visible()).toBe('BHK')
  invertTableSelection(view)
  toggle('row', 1)
  expect(visible()).toBe('ACGIJL')
  replaceTableCells(view, area(), 'Novo texto')
  invertTableSelection(view)
  expect(visible()).toBe('BDEFHK')
})

it('inverte linhas alternadas incluindo o cabeçalho e respeita os limites da tabela atual', () => {
  const view = open('<tr><th>Top</th><th>Item</th></tr><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr>')
  const pos = table().nodeSize
  view.dispatch(editor.state.tr.insert(pos, table()))
  const reference = { ...ref(), tablePos: pos }
  pickAxis(view, reference, 'row', [1])
  invertTableSelection(view)
  expect(selectedAxis(editor.state, pos, 'row')).toEqual([0, 2])
  expect(deleteIndices(editor.state, reference, 'row')).toEqual([0, 2])
  expect(key('Delete')).toBe(true)
  expect(table().textContent).toBe('TopItemABCD')
  expect(editor.state.doc.nodeAt(pos)!.textContent).toBe('AB')
})

it('compacta o complemento à esquerda por linha e mantém o alinhamento na cópia da seleção', () => {
  open()
  selectCells(4)
  toggle('row', 3)
  const original = editor.state.doc
  const selection = area()
  const copy = (layout: 'compact' | 'packed' | 'full') => {
    const target = projectTableArea(area(), layout)
    const grid = copiedGrid(target, true, false, target.rows.length, target.columns.length)!
    expect(TableMap.get(grid).problems).toBeNull()
    return plainTable(grid)
  }
  expect(copy('full')).toBe('\t\t\n\tE\t\n\t\t\nJ\tK\tL')
  expect(copy('compact')).toBe('\tE\t\nJ\tK\tL')
  expect(copy('packed')).toBe('E\t\t\nJ\tK\tL')
  invertTableSelection(editor.view)
  expect(copy('full')).toBe('A\tB\tC\nD\t\tF\nG\tH\tI\n\t\t')
  expect(copy('packed')).toBe('A\tB\tC\nD\tF\t\nG\tH\tI')
  expect(selection.cells.size).toBe(4)
  expect(editor.state.doc).toBe(original)
})

it('deixa a mesclagem vazia na grade inteira e avança as células no complemento adaptado', () => {
  const view = open(merged)
  view.dispatch(editor.state.tr.setNodeAttribute(0, 'tableWidth', 440).setMeta('addToHistory', false))
  pickAxis(view, ref(), 'row', [2], [1])
  const original = editor.state.doc
  invertTableSelection(view)
  const full = copiedGrid(projectTableArea(area(), 'full'), true, false, 4, 4)!
  expect(TableMap.get(full).problems).toBeNull()
  expect(full.attrs.tableWidth).toBe(440)
  expect(full.child(1).firstChild!.attrs).toMatchObject({ rowspan: 3, colspan: 3, colwidth: [90, 120, 160] })
  expect(plainTable(full)).toBe('A\t\tC\tD\n\t\t\tUm\n\t\t\t\n\t\t\tTrês')
  const compact = projectTableArea(area(), 'packed')
  expect(compact.rows).toEqual([0, 1, 3])
  expect(compact.columns).toEqual([0, 2, 3])
  const copy = copiedGrid(compact, true, false, 3, 3)!
  expect(copy.attrs.tableWidth).toBeNull()
  expect(plainTable(copy)).toBe('A\tC\tD\nUm\t\t\nTrês\t\t')
  expect(copy.content.content.map(row => row.attrs.rowHeight)).toEqual([36, 46, 66])
  expect(copy.child(1).content.content.map(cell => cell.attrs.colwidth)).toEqual([[90], [160], [70]])
  insertGridCopy(view, area(), copy)
  roundTrip()
  editor.commands.undo()
  expect(editor.state.doc.eq(original)).toBe(true)
})

it('mantém mesclagens verticais alinhadas e usa a maior largura quando as colunas passam a coincidir', () => {
  const view = open('<tr><td data-colwidth="80">A</td><td colspan="2" rowspan="2" data-colwidth="120,140">B</td>' +
    '<td data-colwidth="180">C</td></tr><tr><td data-colwidth="80">D</td><td data-colwidth="180">E</td></tr>' +
    '<tr><td data-colwidth="80">F</td><td data-colwidth="120">G</td><td data-colwidth="140">H</td><td data-colwidth="180">I</td></tr>')
  view.dispatch(editor.state.tr.setNodeAttribute(0, 'tableWidth', 520).setMeta('addToHistory', false))
  selectCells(0, 4)
  invertTableSelection(view)
  const compact = projectTableArea(area(), 'packed')
  expect(compact.cells.size).toBe(7)
  const copy = copiedGrid(compact, true, false, 3, 4)!
  expect(TableMap.get(copy).problems).toBeNull()
  expect(copy.attrs.tableWidth).toBeNull()
  expect(plainTable(copy)).toBe('B\t\tC\t\n\t\tE\t\nF\tG\tH\tI')
  expect(copy.firstChild!.firstChild!.attrs).toMatchObject({ rowspan: 2, colspan: 2, colwidth: [120, 140] })
  expect(copy.lastChild!.content.content.map(cell => cell.attrs.colwidth)).toEqual([[120], [140], [180], [180]])
  insertGridCopy(view, area(), copy)
  roundTrip()
})

it.each([0, 4])('encerra a mesclagem vertical quando a remoção na posição %i desalinha as linhas', index => {
  const view = open('<tr><td>A</td><td colspan="2" rowspan="3"><strong>B</strong></td><td>C</td></tr>' +
    '<tr><td>D</td><td>E</td></tr><tr><td>F</td><td>G</td></tr>')
  selectCells(index)
  invertTableSelection(view)
  const compact = projectTableArea(area(), 'packed')
  expect(compact.cells.size).toBe(6)
  const copy = copiedGrid(compact, true, false, 3, compact.columns.length)!
  expect(TableMap.get(copy).problems).toBeNull()
  expect(plainTable(copy)).toBe(index === 0 ? 'B\t\tC\nD\tE\t\nF\tG\t' : 'A\tB\t\tC\nE\t\t\t\nF\tG\t\t')
  const group = copy.firstChild!.child(index === 0 ? 0 : 1)
  expect(group.attrs).toMatchObject({ rowspan: 1, colspan: 2 })
  expect(group.content.eq(table().firstChild!.child(1).content)).toBe(true)
  insertGridCopy(view, area(), copy)
  roundTrip()
})

it('conserva uma linha coberta apenas pela mesclagem de cima e rejeita a repetição de cabeçalho excluído', () => {
  const view = open('<tr><th>A</th><th>B</th></tr><tr><td rowspan="2">C</td><td>D</td></tr>' +
    '<tr data-row-height="40"><td>E</td></tr>')
  pickAxis(view, ref(), 'row', [0], [1])
  invertTableSelection(view)
  const compact = projectTableArea(area(), 'packed')
  expect(compact.cells.size).toBe(1)
  expect(copyRows(compact, true)).toEqual([1, 2])
  const copy = copiedGrid(compact, true, true, 2, 1)!
  expect(TableMap.get(copy).problems).toBeNull()
  expect(copy.firstChild!.firstChild!.attrs.rowspan).toBe(2)
  expect(copy.lastChild!.attrs.rowHeight).toBe(40)
  expect(copy.textContent).toBe('C')
  insertGridCopy(view, area(), copy)
  roundTrip()
})

it('preserva eixos de células vazias e não vaza imagens ou tarefas para as lacunas', () => {
  open('<tr><th><img src="https://example.org/figura.png"></th><th>Título</th></tr>' +
    '<tr><td><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p></p></li></ul></td><td></td></tr>')
  selectCells(3)
  const selected = projectTableArea(area(), 'full')
  const masked = copiedGrid(selected, true, false, 2, 2)!
  for (const row of masked.content.content)
    for (const cell of row.content.content)
      expect(cell.content.eq(cell.type.createAndFill()!.content)).toBe(true)
  invertTableSelection(editor.view)
  const complement = projectTableArea(area(), 'packed')
  expect(copiedGrid(complement, true, false, 2, 2)!.eq(table())).toBe(true)
  pickAxis(editor.view, ref(), 'row', [0], [0])
  invertTableSelection(editor.view)
  const blank = projectTableArea(area(), 'packed')
  expect(blank.rows).toEqual([1])
  expect(blank.columns).toEqual([1])
  expect(copiedGrid(blank, true, false, 1, 1)!.firstChild!.firstChild!.eq(table().lastChild!.lastChild!)).toBe(true)
})

it('inverter a tabela inteira limpa a seleção sem alteração da nota', () => {
  const view = open()
  const original = editor.state.doc
  selectTableObject(view, 0)
  expect(invertTableSelection(view)).toBe(true)
  expect(view.dom.querySelectorAll('.selectedCell')).toHaveLength(0)
  expect(invertTableSelection(view)).toBe(false)
  expect(editor.commands.undo()).toBe(true)
  expect(tablePick.getState(editor.state)?.axis).toBe('table')
  expect(editor.state.doc).toBe(original)
})

it('projeta uma mesclagem nas colunas retidas, copia apenas uma ocorrência e conserva marcas e dimensões', () => {
  const view = open(merged)
  pickAxis(view, ref(), 'column', [0, 2, 3])
  const selected = area()
  const copy = copiedGrid(selected, true, true, 4, 3)!
  expect(TableMap.get(copy).problems).toBeNull()
  expect(plainTable(copy)).toBe('A\tC\tD\nGrupo\t\tUm\n\t\tDois\n\t\tTrês')
  const group = copy.child(1).firstChild!
  expect(group.attrs).toMatchObject({ rowspan: 3, colspan: 2, colwidth: [90, 160], backgroundColor: '#315b78' })
  expect(group.content.eq(table().child(1).firstChild!.content)).toBe(true)
  const formats = new Map<string, string>()
  copyTableRange(view, selected, { setData(type: string, value: string) { formats.set(type, value) } } as DataTransfer)
  expect(formats.get('text/plain')).toBe(plainTable(copy))
  expect(formats.get('text/html')).toContain('data-colwidth="90,160"')
  expect(formats.get('text/html')).toContain('<strong>Grupo</strong>')
  expect(insertionReference(selected.map, ref(1), 'row', 'after')).toEqual(ref(3))
  expect(insertionReference(selected.map, ref(1), 'column', 'after')).toEqual(ref(1, 2))
  expect(insertionReference(selected.map, ref(1), 'column', 'before')).toEqual(ref(1))
  const before = editor.state.doc
  insertGridCopy(view, selected, copy)
  expect(editor.state.doc.child(0).eq(selected.table)).toBe(true)
  expect(editor.state.doc.child(1).type.name).toBe('paragraph')
  expect(editor.state.doc.child(2).eq(copy)).toBe(true)
  expect(tableReference(editor.state)).toEqual({ tablePos: selected.table.nodeSize + 2, row: 0, column: 0 })
  roundTrip()
  editor.commands.undo()
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('recorta a parte superior de uma mesclagem e permite repetir o cabeçalho ou voltar aos tamanhos automáticos', () => {
  const view = open(merged)
  pickAxis(view, ref(2, 3), 'row', [2, 3])
  expect(copyRows(area(), true)).toEqual([0, 2, 3])
  expect(copiedGrid(area(), true, true, 2, 4)).toBeUndefined()
  expect(copiedGrid(area(), true, true, 3, 3)).toBeUndefined()
  const copy = copiedGrid(area(), true, true, 4, 5)!
  expect(copy.content.content.map(row => row.attrs.rowHeight)).toEqual([36, 56, 66, null])
  expect(copy.firstChild!.lastChild!.type.name).toBe('tableHeader')
  expect(copy.child(1).firstChild!.attrs).toMatchObject({ rowspan: 2, colspan: 3 })
  expect(copy.textContent).toBe('ABCDGrupoDoisTrês')
  expect(copy.lastChild!.textContent).toBe('')
  expect(TableMap.get(copy).problems).toBeNull()
  const automatic = copiedGrid(area(), false, false, 2, 4)!
  expect(automatic.textContent).toBe('GrupoDoisTrês')
  expect(automatic.firstChild!.firstChild!.attrs.backgroundColor).toBe('#315b78')
  expect(automatic.content.content.every(row => row.attrs.rowHeight === null &&
    row.content.content.every(cell => cell.attrs.colwidth === null))).toBe(true)
  expect(TableMap.get(automatic).problems).toBeNull()
})

it('redimensiona posições alternadas de uma mesclagem sem atingir os intervalos', () => {
  const view = open(merged)
  pickAxis(view, ref(), 'column', [0, 2])
  sizeAxes(view, area(), 'column', 85)
  expect(table().child(1).firstChild!.attrs.colwidth).toEqual([85, 120, 85])
  expect(table().firstChild!.lastChild!.attrs.colwidth).toEqual([70])
  sizeAxes(view, area(), 'column', null)
  expect(table().child(1).firstChild!.attrs.colwidth).toEqual([0, 120, 0])
  pickAxis(view, ref(1, 3), 'row', [1, 3])
  sizeAxes(view, area(), 'row', 78)
  expect(table().content.content.map(row => row.attrs.rowHeight)).toEqual([36, 78, 56, 78])
  roundTrip()
})

it('ordena por texto, número brasileiro e data, mantendo cabeçalho, empates e formatação das linhas', () => {
  const values = [
    ['Grupo 10', '4', '01/05/2025'], ['Grupo 2', '1.200,50', '24/02/2025'],
    ['Grupo 2', '2', '01/05/2025'], ['Grupo 2', '1.200,50', '01/03/2025'],
    ['Grupo 2', '1.200,50', ''], ['Grupo 2', '1.200,50', '01/03/2025'], ['Grupo 2', '', '01/05/2025'],
  ]
  const view = open('<tr><th>Grupo</th><th>Preço</th><th>Data</th></tr>' + values.map(([group, price, date], i) =>
    '<tr data-row-height="' + (40 + i) + '"><td><em>' + group + '</em></td><td>' + price + '</td><td>' + date + '</td></tr>').join(''))
  const previous = table()
  expect(sortGrid(view, area(), [
    { column: 0, kind: 'text', descending: false }, { column: 1, kind: 'number', descending: true },
    { column: 2, kind: 'date', descending: true },
  ], true)).toBe(true)
  const order = [0, 4, 6, 2, 5, 3, 7, 1]
  expect(table().childCount).toBe(order.length)
  order.forEach((origin, i) => expect(table().child(i).eq(previous.child(origin))).toBe(true))
  expect(tableReference(editor.state)).toEqual(ref(1))
  roundTrip()
  editor.commands.undo()
  expect(table().eq(previous)).toBe(true)
})

it('recusa ordenar linhas unidas verticalmente sem alterar o documento', () => {
  const view = open(merged)
  const before = editor.state.doc
  expect(sortGrid(view, area(), [{ column: 3, kind: 'text', descending: true }], true)).toBe(false)
  expect(editor.state.doc).toBe(before)
})

it('considera imagens e tarefas sem texto na confirmação e dispensa espaços e quebras vazias', () => {
  open('<tr><td><p></p></td><td><p> <br> </p></td></tr>' +
    '<tr><td><img src="https://example.org/figura.png"></td>' +
    '<td><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p></p></li></ul></td></tr>' +
    '<tr><td><ol><li data-task-checked="true"><p></p></li></ol></td>' +
    '<td><ul><li data-task-checked="false"><p></p></li></ul></td></tr>')
  expect(table().textContent.trim()).toBe('')
  expect(tableDeletion(editor.state, ref(), 'row').filled).toBe(0)
  expect(tableDeletion(editor.state, ref(1), 'row').filled).toBe(2)
  expect(tableDeletion(editor.state, ref(2), 'row').filled).toBe(2)
  expect(tableDeletion(editor.state, ref(), 'column').filled).toBe(2)
  expect(tableDeletion(editor.state, ref()).filled).toBe(4)
})

it('preserva as outras células mescladas depois de excluir uma linha com mescla em dois eixos', () => {
  const view = open('<tr><td colspan="2" rowspan="2">A</td><td>alvo</td><td rowspan="2">B</td></tr><tr><td>C</td></tr>')
  tableDeletion(editor.state, ref(0, 2), 'row').run(view)
  expect(plainTable(table())).toBe('A\t\tC\tB')
  roundTrip()
})

it('remove as linhas alternadas em uma transação, preserva mesclagens e protege o último eixo', () => {
  const view = open(merged)
  const original = table()
  pickAxis(view, ref(1, 3), 'row', [1, 3])
  const deletion = tableDeletion(editor.state, ref(1, 3), 'row')
  expect(deletion).toMatchObject({ title: 'Excluir 2 linhas', filled: 3, disabled: false })
  deletion.run(view)
  expect(plainTable(table())).toBe('A\tB\tC\tD\nGrupo\t\t\tDois')
  expect(table().child(1).firstChild!.attrs.rowspan).toBe(1)
  expect(tablePick.getState(editor.state)).toBeNull()
  roundTrip()
  editor.commands.undo()
  expect(table().eq(original)).toBe(true)
  pickAxis(view, ref(), 'column', [0, 2])
  tableDeletion(editor.state, ref(), 'column').run(view)
  expect(plainTable(table())).toBe('B\tD\nGrupo\tUm\n\tDois\n\tTrês')
  expect(table().child(1).firstChild!.attrs.colwidth).toEqual([120])
  pickAxis(view, ref(), 'column', [0, 1])
  const all = tableDeletion(editor.state, ref(), 'column')
  expect(all.disabled).toBe(true)
  const before = editor.state.doc
  all.run(view)
  expect(editor.state.doc).toBe(before)
  selectTableObject(view, 0)
  expect(deleteIndices(editor.state, ref(2), 'row')).toEqual([2])
})

it('protege a célula única, solicita a exclusão da tabela inteira e ignora uma confirmação desatualizada', () => {
  const view = open('<tr><td>Única</td></tr>')
  for (const axis of ['row', 'column'] as const) {
    const action = tableDeletion(editor.state, ref(), axis)
    expect(action.disabled).toBe(true)
    action.run(view)
    expect(table().textContent).toBe('Única')
  }
  selectTableObject(view, 0)
  const requests: unknown[] = []
  view.dom.addEventListener('table-operation', event => requests.push((event as CustomEvent).detail))
  expect(key('Delete')).toBe(true)
  expect(requests).toEqual([{ tool: 'delete', reference: ref() }])
  expect(table().textContent).toBe('Única')
  const pending = tableDeletion(editor.state, ref())
  replaceTableCells(view, area(), 'Editada')
  pending.run(view)
  expect(table().textContent).toBe('Editada')
})
