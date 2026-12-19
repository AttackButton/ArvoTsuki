import { Editor } from '@tiptap/core'
import { Fragment, Slice } from '@tiptap/pm/model'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { afterEach, expect, it } from 'vitest'
import { isVisualGroup } from '../src/shared/table-appearance'
import { appearanceArea, commonCellValue, formatCells, groupCells, groupingOptions, toggleTableDividers } from '../src/editor/cell-appearance'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { editorExtensions } from '../src/editor/schema'
import { setEditorAlignment } from '../src/editor/table-alignment'
import { invertTableSelection, pickAxis } from '../src/editor/table-ranges'
import { duplicateAxis } from '../src/editor/table-structure'

const grid = '<tr><th></th><th><strong>Título</strong></th><th></th></tr>' +
  '<tr><td></td><td></td><td>Área</td></tr><tr><td></td><td></td><td></td></tr>'
const all = { top: true, right: true, bottom: true, left: true, horizontal: true, vertical: true }
const outer = { ...all, horizontal: false, vertical: false }
let editor: Editor
function open(rows = grid) {
  editor = new Editor({
    extensions: editorExtensions(), content: '<table>' + rows + '</table><p>Fim</p>',
    editorProps: { handleScrollToSelection: () => true },
  })
  return editor.view
}
afterEach(() => editor?.destroy())

const table = () => editor.state.doc.firstChild!
const cells = () => table().content.content.flatMap(row => row.content.content)
const values = (attr: string) => cells().map(cell => cell.attrs[attr])
const area = () => appearanceArea(editor.state)!
const pos = (slot: number) => 1 + TableMap.get(table()).map[slot]
function select(anchor: number, head = anchor) {
  const { doc, tr } = editor.state
  editor.view.dispatch(tr.setSelection(CellSelection.create(doc, pos(anchor), pos(head))))
  return area()
}
function roundTrip() {
  const { doc, schema } = editor.state
  doc.check()
  const saved = serializeMarkdown(doc)
  expect(parseDocument(saved, schema).eq(doc)).toBe(true)
  return saved
}

it('alterna as divisórias sem substituir bordas de células, mesclas ou seleção e permite desfazer', () => {
  const view = open('<tr><td rowspan="2" data-hidden-borders="1">A</td><td>B</td></tr><tr><td>C</td></tr>')
  const first = select(1, 3)
  const before = editor.state
  expect(toggleTableDividers(view, first, 'rows')).toBe(true)
  expect(table().attrs.hiddenDividers).toBe('rows')
  expect(toggleTableDividers(view, first, 'columns')).toBe(false)
  expect(toggleTableDividers(view, area(), 'columns')).toBe(true)
  expect(roundTrip()).toContain('data-hidden-dividers="both"')
  expect(table().content.eq(first.table.content)).toBe(true)
  expect(editor.state.selection.eq(before.selection)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(table().attrs.hiddenDividers).toBe('rows')
  expect(editor.commands.redo()).toBe(true)
  expect(toggleTableDividers(view, area(), 'rows')).toBe(true)
  expect(table().attrs.hiddenDividers).toBe('columns')
  expect(toggleTableDividers(view, area(), 'columns')).toBe(true)
  expect(editor.state.doc.eq(before.doc)).toBe(true)
  expect(roundTrip()).not.toContain('data-hidden-dividers')
})

it.each([
  { direction: 'h', slots: [0, 1, 2], title: 'Título', edges: ['r', 'lr', 'l'] },
  { direction: 'v', slots: [2, 5, 8], title: 'Área', edges: ['b', 'tb', 't'] },
])('agrupa visualmente na direção $direction sem mover o conteúdo e desagrupa por qualquer membro', ({ direction, slots, title, edges }) => {
  const view = open()
  const original = editor.state.doc
  const target = select(slots[2], slots[0])
  expect(groupingOptions(target)).toMatchObject({ horizontal: direction === 'h', reason: '' })
  expect(groupCells(view, target)).toBe(true)
  const grouped = editor.state.doc
  const id = cells()[slots[0]].attrs.visualGroup
  expect(isVisualGroup(id)).toBe(true)
  expect(id[0]).toBe(direction)
  expect(values('visualGroup')).toEqual(Array.from({ length: 9 }, (_, i) => slots.includes(i) ? id : null))
  expect(TableMap.get(table())).toMatchObject({ height: 3, width: 3, problems: null })
  expect(roundTrip()).not.toMatch(/rowspan|colspan|data-group-title|data-group-edges/)
  expect(view.dom.querySelector('[data-group-title]')?.textContent).toBe(title)
  expect([...view.dom.querySelectorAll('[data-group-edges]')].map(el => el.getAttribute('data-group-edges'))).toEqual(edges)
  expect(groupCells(view, area())).toBe(false)
  editor.commands.setTextSelection(pos(slots[0]) + 2)
  expect(view.dom.querySelectorAll('[data-editing-group]')).toHaveLength(3)
  expect(view.dom.querySelector('[data-group-title]')).toBeNull()
  expect(groupCells(view, area(), true)).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(grouped)).toBe(true)
})

it('rejeita retângulos, células isoladas ou mescladas e grupos com mais de um valor', () => {
  const view = open('<tr><td>A</td><td></td><td>B</td></tr><tr><td>C</td><td></td><td></td></tr>' +
    '<tr><td colspan="2"></td><td></td></tr>')
  const before = editor.state.doc
  for (const [first, last] of [[0, 2], [0, 3], [1, 5], [1, 1], [6, 8]]) {
    const target = select(first, last)
    expect(groupingOptions(target).reason).not.toBe('')
    expect(groupCells(view, target)).toBe(false)
  }
  expect(editor.state.doc).toBe(before)
})

it('não une células não adjacentes nem trata uma tabela interna como espaço vazio', () => {
  const view = open('<tr><td><table><tr><td></td></tr></table></td><td>A</td><td></td></tr>')
  expect(groupCells(view, select(0, 1))).toBe(false)
  pickAxis(view, { tablePos: 0, row: 0, column: 0 }, 'column', [0, 2])
  expect(groupingOptions(area()).reason).not.toBe('')
  expect(groupCells(view, area())).toBe(false)
  expect(view.dom.querySelectorAll('table')).toHaveLength(2)
})

it('não desloca uma tabela interna para o meio de um grupo de títulos', () => {
  const view = open('<tr><td><table><tr><td>Dados</td></tr></table></td><td></td></tr>')
  expect(groupCells(view, select(0, 1))).toBe(false)
  expect(view.dom.querySelectorAll('table')).toHaveLength(2)
})

it.each(['row', 'column'] as const)('mantém grupos independentes ao duplicar o eixo %s', axis => {
  const view = open()
  expect(groupCells(view, axis === 'row' ? select(0, 2) : select(2, 8))).toBe(true)
  const original = editor.state.doc
  expect(duplicateAxis(view, axis, { tablePos: 0, row: 0, column: 2 })).toBe(true)
  const ids = values('visualGroup').filter(Boolean)
  expect(ids).toHaveLength(6)
  expect(new Set(ids).size).toBe(2)
  roundTrip()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
})

it('a primeira entrada vira título e a segunda desfaz o grupo sem perder texto, com um único desfazer', () => {
  const view = open()
  expect(groupCells(view, select(6, 8))).toBe(true)
  editor.commands.setTextSelection(pos(8) + 2)
  view.dispatch(editor.state.tr.insertText('Primeiro'))
  const first = editor.state.doc
  expect(new Set(values('visualGroup').slice(6)).size).toBe(1)
  expect(values('visualGroup')[8]).toBeTruthy()
  editor.commands.setTextSelection(pos(6) + 2)
  view.dispatch(editor.state.tr.insertText('Segundo'))
  expect(values('visualGroup')).toEqual(Array(9).fill(null))
  expect(cells().slice(6).map(c => c.textContent)).toEqual(['Segundo', '', 'Primeiro'])
  const both = editor.state.doc
  roundTrip()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(first)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.doc.eq(both)).toBe(true)
})

it('cola uma cópia independente na mesma grade e retira o agrupamento de cópias incompletas', () => {
  const view = open('<tr><td>Texto</td><td></td></tr><tr><td></td><td></td></tr><tr><td></td><td></td></tr>')
  expect(groupCells(view, select(0, 1))).toBe(true)
  const sourceId = values('visualGroup')[0]
  const row = table().type.create(null, table().firstChild!)
  const html = view.serializeForClipboard(new Slice(Fragment.from(row), 0, 0)).dom.innerHTML
  const paste = () => view.pasteHTML(html, new Event('paste') as ClipboardEvent)
  editor.commands.setTextSelection(pos(2) + 2)
  expect(paste()).toBe(true)
  const copyId = values('visualGroup')[2]
  expect(isVisualGroup(copyId)).toBe(true)
  expect(copyId).not.toBe(sourceId)
  expect(values('visualGroup')).toEqual([sourceId, sourceId, copyId, copyId, null, null])
  select(4)
  expect(paste()).toBe(true)
  expect(cells()[4].textContent).toBe('Texto')
  expect(values('visualGroup')).toEqual([sourceId, sourceId, copyId, copyId, null, null])
  expect(groupCells(view, select(2), true)).toBe(true)
  expect(values('visualGroup')).toEqual([sourceId, sourceId, null, null, null, null])
  roundTrip()
})

it('respeita o furo da seleção invertida ao ocultar bordas internas e combinar alinhamentos', () => {
  const view = open()
  select(4)
  expect(invertTableSelection(view)).toBe(true)
  const before = editor.state.doc
  expect(formatCells(view, area(), { borders: outer, vertical: 'bottom', rotation: 270 })).toBe(true)
  expect(values('hiddenBorders')).toEqual([6, 10, 12, 5, 0, 5, 3, 10, 9])
  expect(commonCellValue(area(), 'verticalAlign')).toBe('bottom')
  expect(commonCellValue(area(), 'rotation')).toBe(270)
  expect(setEditorAlignment(editor, 'right')).toBe(true)
  for (const [i, cell] of cells().entries()) expect(cell.attrs).toMatchObject(i === 4 ?
    { align: null, verticalAlign: null, rotation: null } : { align: 'right', verticalAlign: 'bottom', rotation: 270 })
  roundTrip()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('restaura as bordas pelo outro lado da divisória e informa valores mistos', () => {
  const view = open()
  expect(formatCells(view, select(0, 1), { borders: outer, vertical: 'middle', rotation: 90 })).toBe(true)
  expect(values('hiddenBorders').slice(0, 3)).toEqual([2, 8, 0])
  const mixed = select(1, 2)
  expect(commonCellValue(mixed, 'rotation')).toBe('mixed')
  expect(commonCellValue(mixed, 'verticalAlign')).toBe('mixed')
  expect(formatCells(view, select(1), { borders: all, rotation: 0, vertical: 'top' })).toBe(true)
  expect(values('hiddenBorders')).toEqual(Array(9).fill(0))
  expect(values('rotation').slice(0, 3)).toEqual([90, null, null])
  expect(values('verticalAlign').slice(0, 3)).toEqual(['middle', null, null])
  roundTrip()
})

it('alinha blocos da célula interna sem alterar o alinhamento nem o conteúdo da externa', () => {
  const view = open('<tr><td align="right" valign="bottom"><p>Fora</p><table><tr>' +
    '<td><p>Um</p><p><em>Dois</em></p></td><td>Vizinha</td></tr></table></td></tr>')
  const outside = () => cells()[0]
  const inside = () => outside().lastChild!.firstChild!
  const previous = inside().firstChild!.content
  const node = view.dom.querySelector('td td em')!
  editor.commands.setTextSelection(view.posAtDOM(node, 0))
  expect(area().table).toBe(outside().lastChild)
  expect(setEditorAlignment(editor, 'center')).toBe(true)
  expect(formatCells(view, area(), { vertical: 'middle', rotation: 90 })).toBe(true)
  expect(outside().attrs).toMatchObject({ align: 'right', verticalAlign: 'bottom', rotation: null })
  expect(inside().firstChild!.attrs).toMatchObject({ align: 'center', verticalAlign: 'middle', rotation: 90 })
  expect(inside().firstChild!.content.eq(previous)).toBe(true)
  expect(inside().lastChild!.attrs).toMatchObject({ align: null, verticalAlign: null, rotation: null })
  roundTrip()
})

it('recusa agrupar e alterar bordas em uma seleção desatualizada ou somente leitura', () => {
  const view = open()
  const target = select(0, 2)
  editor.setEditable(false)
  expect(formatCells(view, target, { borders: outer })).toBe(false)
  expect(groupCells(view, target)).toBe(false)
  editor.setEditable(true)
  editor.commands.setTextSelection(pos(0) + 2)
  view.dispatch(editor.state.tr.insertText('Novo'))
  const changed = editor.state.doc
  expect(formatCells(view, target, { borders: outer })).toBe(false)
  expect(groupCells(view, target)).toBe(false)
  expect(editor.state.doc).toBe(changed)
})
