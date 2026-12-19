import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts } from '../src/editor/shortcuts'
import type { Bindings } from '../src/editor/shortcut-map'
import { insertTableParagraph, leaveTable } from '../src/editor/table-paragraph'
import { pickAxis } from '../src/editor/table-ranges'

let editor: Editor
afterEach(() => editor?.destroy())

const table = '<table><tr><td>A</td><td>B</td></tr></table>'

function open(content: string, bindings: Bindings = {}) {
  editor = new Editor({
    content,
    extensions: [...editorExtensions(), EditorShortcuts.configure({ getBindings: () => bindings })],
    editorProps: { handleScrollToSelection: () => true },
  })
  editor.commands.setTextSelection(editor.view.posAtDOM(editor.view.dom.querySelector('td:last-child p')!, 0))
  return editor.state.doc
}

function altShift(key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, altKey: true, shiftKey: true })
  editor.view.dom.dispatchEvent(event)
  return event.defaultPrevented
}

it('Alt+Shift+Enter cria uma linha antes da tabela no início da nota e desfaz em um passo', () => {
  const doc = open(table)
  const selection = editor.state.selection
  expect(altShift('Enter')).toBe(true)
  const result = editor.state.doc
  expect(result.childCount).toBe(2)
  expect(result.firstChild!.eq(editor.schema.nodes.paragraph.create())).toBe(true)
  expect(result.lastChild!.eq(doc.firstChild!)).toBe(true)
  expect(editor.state.selection.head).toBe(1)
  expect(parseDocument(serializeMarkdown(result), editor.schema).eq(result)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(editor.state.selection.eq(selection)).toBe(true)
})

it('o atalho personalizado insere acima sem tocar no parágrafo anterior', () => {
  const doc = open('<p>Antes</p>' + table, { tableLeaveBefore: 'Alt+Shift+q' })
  const selection = editor.state.selection
  altShift('Enter')
  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(altShift('Q')).toBe(true)
  expect(editor.state.doc.childCount).toBe(3)
  expect(editor.state.doc.firstChild!.eq(doc.firstChild!)).toBe(true)
  expect(editor.state.selection.$head.parent).toBe(editor.state.doc.child(1))
  expect(editor.state.selection.$head.parent.content.size).toBe(0)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(editor.can().undo()).toBe(false)
})

it('inserir acima da segunda tabela cria um único parágrafo entre as duas tabelas', () => {
  const doc = open(table + table)
  expect(leaveTable(editor.view, -1, doc.firstChild!.nodeSize)).toBe(true)
  const result = editor.state.doc
  expect(result.childCount).toBe(3)
  expect(result.child(1).eq(editor.schema.nodes.paragraph.create())).toBe(true)
  expect(editor.state.selection.$head.parent).toBe(result.child(1))
  expect(parseDocument(serializeMarkdown(result), editor.schema).eq(result)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
})

it.each([-1, 1] as const)('inserir parágrafo na direção %i cria espaço mesmo com texto adjacente', direction => {
  const doc = open('<p>Antes</p>' + table + '<p>Depois</p>')
  expect(insertTableParagraph(editor.view, doc.firstChild!.nodeSize, direction)).toBe(true)
  const result = editor.state.doc
  expect(result.childCount).toBe(4)
  expect(result.firstChild!.eq(doc.firstChild!)).toBe(true)
  expect(result.lastChild!.eq(doc.lastChild!)).toBe(true)
  expect(result.child(direction === -1 ? 2 : 1).eq(doc.child(1))).toBe(true)
  const blank = result.child(direction === -1 ? 1 : 2)
  expect(blank.eq(editor.schema.nodes.paragraph.create())).toBe(true)
  expect(editor.state.selection.$head.parent).toBe(blank)
  expect(parseDocument(serializeMarkdown(result), editor.schema).eq(result)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
})

it.each([true, false])('insere com uma coluna selecionada mesmo junto a uma linha vazia, Shift %s', shiftKey => {
  const doc = open('<p></p>' + table + '<p></p>')
  pickAxis(editor.view, { tablePos: doc.firstChild!.nodeSize, row: 0, column: 1 }, 'column', [1])
  const key = new KeyboardEvent('keydown', { key: 'Enter', altKey: true, shiftKey, bubbles: true, cancelable: true })
  editor.view.dom.dispatchEvent(key)
  expect(key.defaultPrevented).toBe(true)
  const result = editor.state.doc
  expect(result.childCount).toBe(4)
  expect(result.child(shiftKey ? 2 : 1).eq(doc.child(1))).toBe(true)
  expect(editor.state.selection.$head.index(0)).toBe(shiftKey ? 1 : 2)
  expect(parseDocument(serializeMarkdown(result), editor.schema).eq(result)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
})

it('os comandos recusam uma referência obsoleta ou um editor somente para leitura', () => {
  const doc = open(table)
  expect(insertTableParagraph(editor.view, 1, -1)).toBe(false)
  expect(leaveTable(editor.view, 1, doc.content.size)).toBe(false)
  editor.setEditable(false)
  expect(insertTableParagraph(editor.view, 0, 1)).toBe(false)
  expect(leaveTable(editor.view, -1)).toBe(false)
  expect(editor.state.doc).toBe(doc)
})
