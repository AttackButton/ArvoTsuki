import type { Node as PMNode } from '@tiptap/pm/model'
import { EditorState, Selection, TextSelection } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'
import { expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { plainTable } from '../src/editor/copy-table'
import { mergeTables, mergedTableSize, mergeTableTransaction, type MergeDirection } from '../src/editor/merge-tables'
import { selectedTablePositions, TableGroupSelection } from '../src/editor/table-group-selection'

function table(rows: string, attrs = '') {
  return parseDocument('<table' + attrs + '>' + rows + '</table>').firstChild!
}

function merge(tables: PMNode[], direction: MergeDirection) {
  const originals = tables.map(node => node.toJSON())
  const result = mergeTables(tables, direction)!
  expect(result).not.toBeNull()
  const map = TableMap.get(result)
  expect(map.problems).toBeNull()
  expect(mergedTableSize(tables, direction)).toEqual({ rows: map.height, columns: map.width })
  const doc = result.type.schema.node('doc', null, result)
  expect(parseDocument(serializeMarkdown(doc)).eq(doc)).toBe(true)
  expect(tables.map(node => node.toJSON())).toEqual(originals)
  return result
}

it('empilha na ordem escolhida, mantendo títulos repetidos e preenchendo à direita', () => {
  const narrow = table('<tr><th data-colwidth="120">Nome</th></tr>' +
    '<tr data-row-height="65"><td align="right" style="background-color:#abcdef"><strong>Ana</strong></td></tr>',
    ' data-table-indent="2"')
  const wide = table('<tr><th data-colwidth="91">Nome</th><th data-colwidth="85">Cor</th></tr>' +
    '<tr><td>Rui</td><td>Verde</td></tr>', ' data-table-indent="1"')
  const end = table('<tr><td>Sol</td></tr>')
  const merged = merge([narrow, wide, end], 'vertical')
  expect(plainTable(merged)).toBe('Nome\t\nAna\t\nNome\tCor\nRui\tVerde\nSol\t')
  expect(merged.attrs.tableIndent).toBe(2)
  expect(merged.child(1).attrs.rowHeight).toBe(65)
  expect(merged.child(1).child(0).attrs).toMatchObject({ align: 'right', backgroundColor: '#abcdef' })
  expect(merged.child(1).child(0).content.eq(narrow.child(1).child(0).content)).toBe(true)
  merged.forEach((row, _, r) => {
    expect(row.child(0).attrs.colwidth).toEqual([120])
    expect(row.child(1).attrs.colwidth).toEqual([85])
    row.forEach(cell => expect(cell.type.name).toBe(r === 0 || r === 2 ? 'tableHeader' : 'tableCell'))
  })
})

it('alinha ao topo, completa embaixo e usa a maior altura explícita em cada linha', () => {
  const short = table('<tr data-row-height="65"><td data-colwidth="105">B</td></tr>')
  const tall = table('<tr data-row-height="40"><th>A</th><th>C</th></tr>' +
    '<tr data-row-height="88"><td>D</td><td>E</td></tr>')
  const last = table('<tr><th>F</th></tr>')
  const merged = merge([short, tall, last], 'horizontal')
  expect(plainTable(merged)).toBe('B\tA\tC\tF\n\tD\tE\t')
  expect(merged.child(0).attrs.rowHeight).toBe(65)
  expect(merged.child(1).attrs.rowHeight).toBe(88)
  expect(merged.child(0).child(0).type.name).toBe('tableCell')
  expect(merged.child(0).child(1).type.name).toBe('tableHeader')
  expect(merged.child(1).child(0).attrs.colwidth).toEqual([105])
  expect(merged.child(1).child(1).attrs.colwidth).toBeNull()
  expect(plainTable(merge([last, tall, short], 'horizontal'))).toBe('F\tA\tC\tB\n\tD\tE\t')
})

it('preserva células mescladas em ambos os eixos sem repetir nem deslocar o conteúdo', () => {
  const spans = table('<tr><td colspan="2" rowspan="2" data-colwidth="110,0">A</td><td>B</td></tr>' +
    '<tr><td>C</td></tr>')
  const other = table('<tr><td data-colwidth="140">D</td><td data-colwidth="80">E</td></tr>')
  const vertical = merge([spans, other], 'vertical')
  expect(plainTable(vertical)).toBe('A\t\tB\n\t\tC\nD\tE\t')
  expect(vertical.child(0).child(0).attrs).toMatchObject({ rowspan: 2, colspan: 2, colwidth: [140, 80] })
  const horizontal = merge([other, spans], 'horizontal')
  expect(plainTable(horizontal)).toBe('D\tE\tA\t\tB\n\t\t\t\tC')
  expect(horizontal.child(0).child(2).eq(spans.child(0).child(0))).toBe(true)
})

it('mantém a largura total quando todas as partes horizontais têm largura definida', () => {
  const a = table('<tr><td>A</td></tr>', ' data-table-width="240"')
  const b = table('<tr><td>B</td></tr>', ' data-table-width="320"')
  const auto = table('<tr><td>C</td></tr>')
  expect(merge([a, b], 'vertical').attrs.tableWidth).toBe(320)
  expect(merge([a, b], 'horizontal').attrs.tableWidth).toBe(560)
  expect(merge([a, auto], 'horizontal').attrs.tableWidth).toBeNull()
})

it('recusa entradas incompletas, tabelas defeituosas e uniões acima dos limites da grade', () => {
  const a = table('<tr><td>A</td></tr>')
  const tall = table('<tr><td>A</td></tr>'.repeat(200))
  const wide = table('<tr><td colspan="50">B</td></tr>')
  const broken = a.type.create(null, [wide.child(0), a.child(0)])
  expect(mergeTables([], 'vertical')).toBeNull()
  expect(mergeTables([a], 'horizontal')).toBeNull()
  expect(mergeTables([a, a.child(0)], 'vertical')).toBeNull()
  expect(mergeTables([a, broken], 'horizontal')).toBeNull()
  expect(mergedTableSize([a, tall], 'vertical')).toEqual({ rows: 201, columns: 1 })
  expect(mergeTables([a, tall], 'vertical')).toBeNull()
  expect(mergeTables([a, wide], 'horizontal')).toBeNull()
  const half = table('<tr><td colspan="25">C</td></tr>')
  expect(mergedTableSize([half, tall], 'horizontal')).toEqual({ rows: 200, columns: 26 })
  expect(mergeTables([half, tall], 'horizontal')).toBeNull()
})

it('percorre uma seleção contínua no sentido do gesto, sem levar texto ou tabelas parcialmente selecionadas', () => {
  const first = table('<tr><td>Parcial</td></tr>')
  const a = table('<tr><td>A</td></tr>')
  const b = table('<tr><td>B</td></tr>')
  const text = parseDocument('Texto').firstChild!
  const doc = a.type.schema.node('doc', null, [first, a, text, b, text])
  const selection = TextSelection.create(doc, doc.content.size - 1, 5)
  expect(selectedTablePositions(selection)).toEqual([first.nodeSize + a.nodeSize + text.nodeSize, first.nodeSize])
  const edit = mergeTableTransaction(EditorState.create({ doc, selection }), 'horizontal')!
  expect(edit.tr.doc.content.content.map(node => node.textContent)).toEqual(['Parcial', 'Texto', 'BA', 'Texto'])
  expect(plainTable(edit.tr.doc.child(2))).toBe('B\tA')
  expect(edit.tr.selection.$from.parent.textContent).toBe('B')
})

it('mantém a ordem após edições anteriores e não inclui uma tabela vizinha quando uma escolhida desaparece', () => {
  const [a, b, c] = ['A', 'B', 'C'].map(s => table('<tr><td>' + s + '</td></tr>'))
  const doc = a.type.schema.node('doc', null, [a, b, c])
  const selection = TableGroupSelection.create(doc, [a.nodeSize + b.nodeSize, 0])!
  expect(Selection.fromJSON(doc, selection.toJSON()).eq(selection)).toBe(true)
  expect(TableGroupSelection.create(doc, [0, 0])).toBeUndefined()
  const state = EditorState.create({ doc, selection })
  const shifted = state.apply(state.tr.insert(0, parseDocument('Antes').firstChild!))
  expect(shifted.selection.content().content.textBetween(0, a.nodeSize + c.nodeSize)).toBe('CA')
  expect(state.apply(state.tr.delete(0, a.nodeSize)).selection).not.toBeInstanceOf(TableGroupSelection)
})

it('preserva o bloco de citação ao mover a única tabela dele para outra parte da nota', () => {
  const a = table('<tr><td>A</td></tr>')
  const b = table('<tr><td>B</td></tr>')
  const schema = a.type.schema
  const quote = schema.node('blockquote', null, a)
  const doc = schema.node('doc', null, [quote, b])
  const selection = TableGroupSelection.create(doc, [quote.nodeSize, 1])!
  const result = mergeTableTransaction(EditorState.create({ doc, selection }), 'vertical')!.tr.doc
  result.check()
  expect(result.firstChild!.firstChild!.type.name).toBe('paragraph')
  expect(plainTable(result.lastChild!)).toBe('B\nA')
})
