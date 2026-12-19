import { Editor } from '@tiptap/core'
import { TableMap } from '@tiptap/pm/tables'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { plainTable } from '../src/editor/copy-table'
import { ListEditing } from '../src/editor/lists'
import { MarkerTextSelection } from '../src/editor/marker-text-selection'
import { editorExtensions } from '../src/editor/schema'
import { clipboardTable } from '../src/editor/table-clipboard'
import { copyTableMatches, matchDimensions, pasteTableAxis, type MatchFormat } from '../src/editor/table-match-clipboard'
import { findTableMatches, indexTables } from '../src/editor/table-matches'

const source = '<p>Fora</p><table>' +
  '<tr><th colspan="2" rowspan="2" data-colwidth="90,110" style="background-color:#315b78"><strong>Busca A</strong></th>' +
  '<td>Fora</td><td><em>Busca B</em></td></tr>' +
  '<tr><td>Fora</td><td><p data-indent="2">Busca C</p></td></tr></table>' +
  '<p>Fora</p><table><tr><td>Busca D</td><td>Fora</td></tr></table>'

const editors: Editor[] = []
function open(content = source) {
  const editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content })
  editors.push(editor)
  return editor
}
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

function copy(editor: Editor, format: MatchFormat) {
  const matches = findTableMatches(indexTables(editor.state.doc), 'Busca')
  const doc = editor.view.dom.ownerDocument
  const original = doc.execCommand
  const values = new Map<string, string>()
  const data = {
    getData: (format: string) => values.get(format) ?? '',
    setData: (format: string, value: string) => values.set(format, value),
  } as unknown as DataTransfer
  doc.execCommand = command => {
    expect(command).toBe('copy')
    const event = new Event('copy', { cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: data })
    doc.dispatchEvent(event)
    return event.defaultPrevented
  }
  try {
    const before = editor.state
    const copied = copyTableMatches(editor.view, matches, format)
    expect(editor.state).toBe(before)
    return { copied, data, html: data.getData('text/html'), text: data.getData('text/plain'),
      dimensions: matchDimensions(matches, format) }
  } finally { doc.execCommand = original }
}

it.each([
  ['table', 3, 2, 'Busca A\tBusca B\nBusca C\t\nBusca D\t'],
  ['row', 1, 4, 'Busca A\tBusca B\tBusca C\tBusca D'],
  ['column', 4, 1, 'Busca A\nBusca B\nBusca C\nBusca D'],
] as const)('copia em %s, em ordem de leitura e sem repetir a mesclagem', (format, rows, columns, expected) => {
  const { copied, data, dimensions, html, text } = copy(open(), format)
  expect(copied).toBe(true)
  expect(dimensions).toEqual({ rows, columns })
  expect(text).toBe(expected)
  expect(html).not.toMatch(/Fora|rowspan|colspan|data-colwidth/)
  expect(html).toContain('data-notarium-matches=')
  expect(html).toContain('<strong>Busca A</strong>')
  expect(html).toContain('<em>Busca B</em>')
  const target = open('<p></p>')
  const table = clipboardTable(data, target.state.selection.$from, false)!
  expect(TableMap.get(table)).toMatchObject({ width: columns, height: rows, problems: null })
  expect(plainTable(table)).toBe(expected)
  expect(table.firstChild!.firstChild!.attrs.backgroundColor).toBe('#315b78')
})

it('copia texto sem grade, com as listas completas mesmo se a seleção omitir o marcador', () => {
  const editor = open('<table><tr><td><ol start="7"><li><p>Busca</p><ul><li>Filho</li></ul></li></ol></td>' +
    '<td>Fora</td><td><p data-indent="2"><em>Busca B</em></p></td></tr></table>')
  const pos = editor.state.doc.resolve(editor.view.posAtDOM(editor.view.dom.querySelector('li p')!, 0))
  const parts = { marker: false, task: false }
  editor.view.dispatch(editor.state.tr.setSelection(new MarkerTextSelection(pos, pos, undefined, parts)))
  const { copied, html, text } = copy(editor, 'text')
  expect(copied).toBe(true)
  expect(text).toMatch(/^7\. Busca\n  .+ Filho\n    Busca B$/)
  expect(html).not.toMatch(/Fora|<table|<td/)
  expect(html).toContain('<ol start="7"')
  expect(html).toContain('<em>Busca B</em>')
})

it.each(['row', 'column'] as const)('cola em %s sem preenchimento e desfaz em um passo', axis => {
  const { data } = copy(open(), 'table')
  const target = open('<p></p>')
  const before = target.state.doc
  const table = clipboardTable(data, target.state.selection.$from, false)!
  const event = new Event('paste') as ClipboardEvent
  Object.defineProperty(event, 'clipboardData', { value: data })
  expect(pasteTableAxis(target.view, table, axis, event)).toBe(true)
  const { doc, schema } = target.state
  doc.check()
  expect(plainTable(doc.firstChild!)).toBe(['Busca A', 'Busca B', 'Busca C', 'Busca D'].join(axis === 'row' ? '\t' : '\n'))
  expect(target.view.dom.querySelector('th strong')?.textContent).toBe('Busca A')
  expect(target.view.dom.querySelector('td p[data-indent="2"]')?.textContent).toBe('Busca C')
  expect(parseDocument(serializeMarkdown(doc), schema).eq(doc)).toBe(true)
  expect(target.commands.undo()).toBe(true)
  expect(target.state.doc.eq(before)).toBe(true)
})

it('expande a tabela no destino e preserva a tabela aninhada na célula copiada', () => {
  const editor = open('<table><tr><td>Antes</td><td>Alvo</td></tr></table>')
  editor.commands.setTextSelection(4 + editor.state.doc.firstChild!.firstChild!.firstChild!.nodeSize)
  const html = '<table><tr><td>Um<table><tr><td>Dentro</td></tr></table></td><td>Dois</td></tr></table>'
  const data = { getData: () => html } as unknown as DataTransfer
  const table = clipboardTable(data, editor.state.selection.$from, false)!
  expect(pasteTableAxis(editor.view, table, 'column', new Event('paste') as ClipboardEvent)).toBe(true)
  const result = editor.state.doc.firstChild!
  expect(TableMap.get(result)).toMatchObject({ width: 2, height: 2, problems: null })
  expect(result.firstChild!.firstChild!.textContent).toBe('Antes')
  expect(result.lastChild!.lastChild!.textContent).toBe('Dois')
  expect(editor.view.dom.querySelector('td table td')?.textContent).toBe('Dentro')
  expect(clipboardTable({ getData: () => html + html } as unknown as DataTransfer, editor.state.selection.$from, false)).toBeUndefined()
})

it('recusa uma linha ou coluna além do limite, sem truncar nem alterar a área de transferência', () => {
  const editor = open('<table>' + ('<tr>' + '<td>Busca</td>'.repeat(10) + '</tr>').repeat(21) + '</table>')
  for (const axis of ['row', 'column'] as const) {
    expect(copy(editor, axis)).toMatchObject({ copied: false, html: '', text: '' })
    expect(() => pasteTableAxis(editor.view, editor.state.doc.firstChild!, axis, new Event('paste') as ClipboardEvent))
      .toThrow(/até (50|200) células/)
  }
  expect(copy(editor, 'text').text.split('\n')).toHaveLength(210)
})

it('conta o preenchimento no limite da grade e recusa resultados desatualizados', () => {
  const editor = open('<table><tr>' + '<td>Busca</td>'.repeat(50) + '</tr></table><p></p>' +
    '<table>' + '<tr><td>Busca</td></tr>'.repeat(80) + '</table>')
  expect(copy(editor, 'table')).toMatchObject({ copied: false, dimensions: { rows: 81, columns: 50 } })
  expect(copy(editor, 'column')).toMatchObject({ copied: true, dimensions: { rows: 130, columns: 1 } })
  const matches = findTableMatches(indexTables(editor.state.doc), 'Busca')
  editor.commands.setContent('<p>Outra nota</p>')
  expect(copyTableMatches(editor.view, matches, 'text')).toBe(false)
})
