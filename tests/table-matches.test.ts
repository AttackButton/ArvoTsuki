import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { editorExtensions } from '../src/editor/schema'
import {
  applyTableChanges, findTableMatches, hasTables, indexTables, planTableChanges,
  type TableChange, type TableChangePlan,
} from '../src/editor/table-matches'

let editor: Editor
function open(content: string) {
  editor = new Editor({ extensions: editorExtensions(), content })
  return indexTables(editor.state.doc)
}
afterEach(() => editor?.destroy())

function plan(action: TableChange, query = 'alvo') {
  const { doc } = editor.state
  return planTableChanges(doc, findTableMatches(indexTables(doc), query), action)
}

function apply(change: TableChangePlan) {
  expect(applyTableChanges(editor.view, change)).toBe(true)
  const { doc, schema } = editor.state
  doc.check()
  const tables = indexTables(doc)
  for (const { map } of tables) expect(map.problems).toBeNull()
  expect(parseDocument(serializeMarkdown(doc), schema).eq(doc)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(change.doc)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  return tables
}

it('busca o texto contínuo entre marcas e separa quebras e blocos sem atravessar células', () => {
  const tables = open('<p>Café</p><table><tr><th>Ca<strong>fe\u0301</strong>&nbsp;com<br>leite</th>' +
    '<th>Café</th></tr><tr><td><p>Primeiro</p><ul><li>Segundo</li></ul></td><td>Último</td></tr></table>')
  expect(hasTables(editor.state.doc)).toBe(true)
  const hits = tables[0].hits
  expect(hits.map(hit => hit.text)).toEqual(['Café com leite', 'Café', 'Primeiro Segundo', 'Último'])
  expect(findTableMatches(tables, 'CAFÉ')[0].hits).toEqual(hits.slice(0, 2))
  expect(findTableMatches(tables, '  CAFE\u0301\t', 'exact')[0].hits).toEqual([hits[1]])
  expect(findTableMatches(tables, 'fé   com\nLEITE')[0].hits).toEqual([hits[0]])
  expect(findTableMatches(tables, 'Primeiro Segundo', 'exact', true)[0].hits).toEqual([hits[2]])
  expect(findTableMatches(tables, 'café', 'contains', true)).toEqual([])
  for (const query of ['', '  \n\t', 'Cafe', 'leite Café', 'SegundoÚltimo'])
    expect(findTableMatches(tables, query)).toEqual([])
})

it('elimina a primeira linha sem trocar a ordem das mesclagens verticais sobreviventes', () => {
  open('<table><tr><td colspan="2" rowspan="2">A</td><td>alvo</td><td rowspan="2">B</td></tr>' +
    '<tr><td>C</td></tr></table>')
  const change = plan('row')
  expect(change.changes[0]).toMatchObject({ indices: new Set([0]), whole: false, other: 0 })
  const [result] = apply(change)
  expect(result.map).toMatchObject({ height: 1, width: 4 })
  expect(result.hits.map(({ text, column }) => [text, column])).toEqual([['A', 0], ['C', 2], ['B', 3]])
  expect(result.hits[0].cell.attrs).toMatchObject({ colspan: 2, rowspan: 1 })
  expect(result.hits[2].cell.attrs.rowspan).toBe(1)
})

it('exclui colunas alcançadas pela mescla uma vez e conta apenas valores que desaparecem', () => {
  const [original] = open('<table data-table-indent="2">' +
    '<tr data-row-height="53"><th data-colwidth="90">A</th><th colspan="2" data-colwidth="110,130">alvo</th>' +
    '<th data-colwidth="150">B</th></tr>' +
    '<tr data-row-height="64"><td colspan="3" data-colwidth="90,110,130" style="background-color:#315b78">' +
    '<strong>Grupo</strong></td><td data-colwidth="150">C</td></tr>' +
    '<tr><td data-colwidth="90">D</td><td colspan="2" data-colwidth="110,130">Perdido</td><td data-colwidth="150">E</td></tr>' +
    '<tr><td data-colwidth="90">F</td><td data-colwidth="110"></td><td data-colwidth="130">Outro</td>' +
    '<td data-colwidth="150">G</td></tr></table>')
  expect(findTableMatches([original], 'alvo')[0].hits).toHaveLength(1)
  const change = plan('column')
  expect(change.changes[0]).toMatchObject({
    indices: new Set([1, 2]), whole: false, other: 2, examples: ['Perdido', 'Outro'],
  })
  const [result] = apply(change)
  expect(result.table.attrs.tableIndent).toBe(2)
  expect(result.table.content.content.map(row => row.attrs.rowHeight)).toEqual([53, 64, null, null])
  expect(result.hits.map(hit => hit.text)).toEqual(['A', 'B', 'Grupo', 'C', 'D', 'E', 'F', 'G'])
  expect(result.hits.map(hit => hit.cell.attrs.colwidth)).toEqual([[90], [150], [90], [150], [90], [150], [90], [150]])
  expect(result.hits[2].cell.attrs).toMatchObject({ colspan: 1, backgroundColor: '#315b78' })
  expect(result.hits[2].cell.content.eq(original.hits[3].cell.content)).toBe(true)
})

it('limpa várias tabelas juntas mantendo células, dimensões, cores e valores vizinhos', () => {
  const before = open('<table><tr data-row-height="48">' +
    '<th colspan="2" data-colwidth="130,180" style="background-color:#315b78"><strong>alvo</strong></th></tr>' +
    '<tr><td data-colwidth="130">A</td><td data-colwidth="180">B</td></tr></table>' +
    '<p>alvo</p><table><tr><td><p>Outro alvo</p><p>continuação</p></td><td>C</td></tr></table>')
  const change = plan('clear')
  expect(change.changes.map(item => item.other)).toEqual([0, 0])
  const after = apply(change)
  expect(after.map(t => t.hits.map(hit => hit.text))).toEqual([['', 'A', 'B'], ['', 'C']])
  expect(after[0].table.firstChild!.attrs.rowHeight).toBe(48)
  for (const [index, { hits }] of after.entries()) {
    expect(hits[0].cell.sameMarkup(before[index].hits[0].cell)).toBe(true)
    expect(hits[0].cell.childCount).toBe(1)
    expect(hits[0].cell.firstChild!.eq(editor.schema.nodes.paragraph.create())).toBe(true)
  }
  expect(editor.state.doc.child(1).textContent).toBe('alvo')
})

it('indexa a tabela interna separadamente e atualiza a externa após a edição da interna', () => {
  const tables = open('<table><tr><td><p>Vizinha</p><table><tr><td>alvo interno</td></tr>' +
    '<tr><td>Fica</td></tr></table></td></tr><tr><td>alvo externo</td></tr></table>')
  expect(tables.map(t => t.number)).toEqual([1, 2])
  expect(findTableMatches(tables, 'interno').map(t => t.number)).toEqual([2])
  expect(findTableMatches(tables, 'Vizinha', 'exact').map(t => t.number)).toEqual([1])
  const change = plan('row')
  expect(change.changes.map(item => item.nested)).toEqual([0, 0])
  const result = apply(change)
  expect(result.map(t => t.hits.map(hit => hit.text))).toEqual([['Vizinha'], ['Fica']])
})

it('avisa sobre tabelas aninhadas que serão apagadas junto com a célula', () => {
  open('<table><tr><td>alvo</td><td><table><tr><td>Interno</td></tr></table></td></tr>' +
    '<tr><td>A</td><td>B</td></tr></table>')
  const change = plan('row')
  expect(change.changes[0]).toMatchObject({ nested: 1, other: 1 })
  const result = apply(change)
  expect(result).toHaveLength(1)
  expect(result[0].table.textContent).toBe('AB')
})

it.each(['doc', 'blockquote', 'tableCell'])('deixa um parágrafo ao excluir a única tabela em %s', parent => {
  const table = '<table><tr><td>alvo</td></tr></table>'
  open(parent === 'doc' ? table : parent === 'blockquote' ? '<blockquote>' + table + '</blockquote>' :
    '<table><tr><td>' + table + '</td></tr></table>')
  const change = plan('column')
  expect(change.changes).toHaveLength(1)
  expect(change.changes[0].whole).toBe(true)
  const remaining = apply(change)
  const { doc, schema } = editor.state
  expect(hasTables(doc)).toBe(parent === 'tableCell')
  const container = parent === 'doc' ? doc : parent === 'blockquote' ? doc.firstChild! : remaining[0].hits[0].cell
  expect(container.childCount).toBe(1)
  expect(container.firstChild!.eq(schema.nodes.paragraph.create())).toBe(true)
})

it('recusa um plano de outra revisão, a edição desativada e uma busca sem resultados', () => {
  open('<table><tr><td>alvo</td></tr></table>')
  const change = plan('row')
  expect(applyTableChanges(editor.view, plan('clear', '   '))).toBe(false)
  editor.setEditable(false)
  expect(applyTableChanges(editor.view, change)).toBe(false)
  editor.setEditable(true)
  editor.commands.insertContent('Novo')
  const current = editor.state.doc
  expect(current).not.toBe(change.doc)
  expect(applyTableChanges(editor.view, change)).toBe(false)
  expect(editor.state.doc).toBe(current)
})
