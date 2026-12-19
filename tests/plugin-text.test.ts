import { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection, type Selection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { setPickedLines } from '../src/editor/line-selection'
import { MarkerTextSelection } from '../src/editor/marker-text-selection'
import { applyPluginText, pluginTextContext } from '../src/editor/plugin-text'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
afterEach(() => editor.destroy())
function open(markdown: string) {
  editor = new Editor({ extensions: editorExtensions(), content: parseMarkdown(markdown) })
  return editor.state.doc
}

function select(selection: Selection) {
  editor.view.dispatch(editor.state.tr.setSelection(selection))
}

function checkPersistence() {
  const { doc } = editor.state
  expect(parseDocument(serializeMarkdown(doc), editor.schema).eq(doc)).toBe(true)
}

it('insere um modelo literal entre duas digitações, preservando o cursor e isolando os três passos', () => {
  open('fim')
  editor.view.dispatch(editor.state.tr.insertText('A'))
  expect(pluginTextContext(editor)).toEqual({ canInsert: true, canReplace: false })
  const before = editor.state.doc
  const literal = '\n# **título**\n\n<img src="foto"> 🌻\n'
  expect(applyPluginText(editor, 'insertText', literal.replaceAll('\n', '\r\n'))).toBe(true)
  const { doc, selection } = editor.state
  expect(doc.textBetween(0, doc.content.size, '', '\n')).toBe('A' + literal + 'fim')
  expect(doc.firstChild!.content.content.every(n => n.isText || n.type.name === 'hardBreak')).toBe(true)
  expect(selection.from).toBe(2 + literal.length)
  checkPersistence()
  editor.view.dispatch(editor.state.tr.insertText('B'))
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
})

it('preserva o link, a formatação, a ordem da lista e a seleção invertida ao desfazer', () => {
  const doc = open('1. Ver [**fluxo**](https://exemplo.org)\n2. Fim')
  const from = 7
  select(TextSelection.create(doc, from + 5, from))
  const previous = editor.state.selection
  expect(pluginTextContext(editor)).toEqual({ selection: 'fluxo', canInsert: false, canReplace: true })
  expect(applyPluginText(editor, 'insertText', 'outro')).toBe(false)
  expect(applyPluginText(editor, 'replaceSelection', 'mapa novo')).toBe(true)
  expect(editor.state.doc.nodeAt(from)?.marks).toEqual(doc.nodeAt(from)?.marks)
  expect(editor.state.doc.textContent).toBe('Ver mapa novoFim')
  expect(editor.state.selection.from).toBe(from + 'mapa novo'.length)
  checkPersistence()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.selection.eq(previous)).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
})

it('mantém quebras literais dentro de um bloco de código', () => {
  open('~~~\nfoo\n~~~')
  expect(applyPluginText(editor, 'insertText', '##\n')).toBe(true)
  expect(editor.state.doc.firstChild!.textContent).toBe('##\nfoo')
  checkPersistence()
})

it('respeita as marcas ligadas no cursor sem transformar o modelo em linhas de lista', () => {
  open('1. Item')
  editor.commands.setTextSelection(7)
  editor.commands.toggleBold()
  expect(applyPluginText(editor, 'insertText', ' 1. texto\n- exemplo')).toBe(true)
  const list = editor.state.doc.firstChild!
  expect(list.childCount).toBe(1)
  const paragraph = list.firstChild!.firstChild!
  expect(paragraph.lastChild!.marks[0].type.name).toBe('bold')
  expect(paragraph.lastChild!.text).toBe('- exemplo')
  checkPersistence()
})

it('permite apenas leitura de trechos com formatações diferentes, parágrafos ou quebras explícitas', () => {
  const doc = open('É **bom**\\\nler\n\nmais')
  for (const [to, selection] of [[6, 'É bom'], [10, 'É bom\nler'], [16, 'É bom\nler\nmais']] as const) {
    select(TextSelection.create(doc, 1, to))
    expect(pluginTextContext(editor)).toEqual({ selection, canInsert: false, canReplace: false })
    expect(applyPluginText(editor, 'replaceSelection', 'texto')).toBe(false)
    expect(editor.state.doc).toBe(doc)
  }
})

it('recusa objetos, seleções separadas, de linhas e de marcadores sem expor ou apagar texto', () => {
  const doc = open('Uma ![foto](https://exemplo.org/a.png) frase')
  function blocked() {
    expect(pluginTextContext(editor)).toEqual({ canInsert: false, canReplace: false })
    expect(applyPluginText(editor, 'insertText', 'novo')).toBe(false)
    expect(applyPluginText(editor, 'replaceSelection', 'novo')).toBe(false)
    expect(editor.state.doc).toBe(doc)
  }
  select(NodeSelection.create(doc, 5))
  blocked()
  select(TextSelection.create(doc, 1, 11))
  blocked()
  select(DisjointTextSelection.create(doc, [{ from: 1, to: 4 }, { from: 7, to: 12 }], 12, true))
  blocked()
  select(new MarkerTextSelection(doc.resolve(1), doc.resolve(4), { task: false, marker: true }))
  blocked()
  editor.view.dispatch(setPickedLines(editor.state.tr.setSelection(TextSelection.create(doc, 2)), [0]))
  blocked()
})

it('recusa conteúdo inválido, nota protegida e editor encerrado', () => {
  const doc = open('original')
  for (const text of ['', 'a\0b', '\ud800']) expect(applyPluginText(editor, 'insertText', text)).toBe(false)
  editor.setEditable(false)
  expect(applyPluginText(editor, 'insertText', 'novo')).toBe(false)
  expect(editor.state.doc).toBe(doc)
  editor.destroy()
  expect(applyPluginText(editor, 'insertText', 'novo')).toBe(false)
})
