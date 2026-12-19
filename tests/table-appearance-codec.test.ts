import { DOMParser, DOMSerializer, type Node as PMNode } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { sanitizeClipboardHTML } from '../src/editor/schema'

const id = 'efeae4da-87df-4bb1-bb33-04ed4b42fbb9'
const group = 'h-' + id

function roundTrip(doc: PMNode) {
  const saved = serializeMarkdown(doc)
  expect(parseDocument(saved, doc.type.schema).eq(doc)).toBe(true)
  return saved
}

function paste(source: string) {
  const template = document.createElement('template')
  template.innerHTML = sanitizeClipboardHTML(source)
  const schema = parseDocument('').type.schema
  return DOMParser.fromSchema(schema).parse(template.content)
}

it('combina alinhamento de bloco e de célula com fundo, bordas, rotação e grupo na gravação e na cópia', () => {
  const doc = parseDocument('<table data-table-id="' + id + '" data-hidden-dividers="columns"><tr>' +
    '<th align="right" data-visual-group="' + group + '" data-hidden-borders="13" data-cell-rotation="90" ' +
    'style="vertical-align:middle;background-color:#aabbcc"><p>Matéria</p><p style="text-align:center">Título</p></th>' +
    '<th data-visual-group="' + group + '"></th></tr>' +
    '<tr><td valign="BOTTOM" data-cell-rotation="270">A</td><td data-hidden-borders="15">B</td></tr></table>')
  const table = doc.firstChild!
  expect(table.attrs.tableId).toBe(id)
  expect(table.attrs.hiddenDividers).toBe('columns')
  expect(table.firstChild!.firstChild!.attrs).toMatchObject({
    verticalAlign: 'middle', align: 'right', visualGroup: group, hiddenBorders: 13, rotation: 90, backgroundColor: '#aabbcc',
  })
  expect(table.lastChild!.firstChild!.attrs).toMatchObject({ verticalAlign: 'bottom', rotation: 270 })
  expect(table.lastChild!.lastChild!.attrs).toMatchObject({ verticalAlign: null, hiddenBorders: 15 })
  const saved = roundTrip(doc)
  expect(saved).toContain('data-valign="middle"')
  expect(saved).toContain('style="background-color:#aabbcc;vertical-align:middle"')
  const dom = DOMSerializer.fromSchema(doc.type.schema).serializeNode(table) as HTMLTableElement
  const header = dom.rows[0].cells[0]
  expect(header.style.verticalAlign).toBe('middle')
  expect(header.style.backgroundColor).not.toBe('')
  expect(paste(dom.outerHTML).eq(doc)).toBe(true)
})

it('cada atributo de apresentação e a âncora preservam o HTML até serem retirados', () => {
  const simple = '| A | B |\n| --- | --- |\n| C | D |'
  for (const [attr, value, reset] of [
    ['tableId', id, null], ['hiddenDividers', 'rows', null], ['hiddenDividers', 'columns', null],
    ['hiddenDividers', 'both', null], ['verticalAlign', 'bottom', null], ['rotation', 90, null], ['hiddenBorders', 3, 0],
    ['visualGroup', group, null],
  ] as const) {
    const tr = EditorState.create({ doc: parseDocument(simple) }).tr
    const pos = attr === 'tableId' || attr === 'hiddenDividers' ? 0 : 2
    expect(roundTrip(tr.setNodeAttribute(pos, attr, value).doc)).toMatch(/^<table/)
    expect(roundTrip(tr.setNodeAttribute(pos, attr, reset).doc)).toMatch(/^\|/)
  }
})

it('importa alinhamentos de classe, seção, linha e célula sem espalhá-los para tabelas internas', () => {
  const doc = paste('<style>td.final{vertical-align:bottom}</style><table><tbody valign="middle"><tr>' +
    '<td class="final"><p>A</p><table><tr><td colspan="2">Interna</td></tr><tr><td>B</td><td>C</td></tr></table></td>' +
    '<td>D</td></tr><tr style="vertical-align:bottom"><td valign="top">E</td><td>F</td></tr></tbody></table>')
  const table = doc.firstChild!
  const vertical = table.content.content.flatMap(row => row.content.content.map(cell => cell.attrs.verticalAlign))
  expect(vertical).toEqual(['bottom', 'middle', null, 'bottom'])
  const inner = table.firstChild!.firstChild!.lastChild!
  expect(inner.type.name).toBe('table')
  expect(inner.firstChild!.firstChild!.attrs).toMatchObject({ colspan: 2, verticalAlign: null })
  expect(roundTrip(doc).match(/<table/g)).toHaveLength(2)
})

it('preserva fontes incompatíveis e elimina valores impróprios ao colar', () => {
  for (const [name, value] of [
    ['data-table-id', 'abc'], ['data-hidden-dividers', 'all'], ['data-visual-group', 'x-' + id], ['data-visual-group', 'h-000'],
    ['data-cell-rotation', '180'], ['data-hidden-borders', '16'], ['data-hidden-borders', '-1'],
    ['data-hidden-borders', '0.1'], ['data-valign', 'left'], ['valign', 'incorrect'], ['style', 'vertical-align:var(--valor)'],
  ]) {
    const invalid = ' ' + name + '="' + value + '"'
    const source = name === 'data-table-id' || name === 'data-hidden-dividers' ? '<table' + invalid + '><tr><td>A</td></tr></table>' :
      '<table><tr><td' + invalid + '>A</td></tr></table>'
    const original = parseDocument(source)
    expect(original.firstChild!.type.name).toBe('rawMarkdown')
    expect(roundTrip(original).trimEnd()).toBe(source)
    expect(sanitizeClipboardHTML(source)).not.toContain(invalid)
    expect(paste(source).eq(parseDocument('<table><tr><td>A</td></tr></table>'))).toBe(true)
  }
})
