import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { ListEditing, renumberFromItem, toggleCurrentList } from '../src/editor/lists'
import { parseOrdinalInput } from '../src/editor/number-marker'
import { editorExtensions, sanitizeClipboardHTML } from '../src/editor/schema'
import { defaultMarkdownTyping } from '../src/shared/markdown-typing'

const source = '<ol start="2"><li data-number-prefix="1.1."><p data-indent="1">A</p></li>' +
  '<li data-number-prefix="1.1."><p>B</p></li><li data-number-prefix="1.1."><p>C</p></li>' +
  '<li data-number-prefix="1.1."><p>D</p></li></ol>'
const mixed = '<div data-notarium="unmarked-item" data-marker-gutter="2.25 0.2">' +
  '<p data-indent="1">1.1.1 beta</p>' + source + '<ol start="1"><li><p data-indent="2">E</p></li></ol></div>'

let editor: Editor
afterEach(() => editor?.destroy())

function open(content = source) {
  editor = new Editor({
    content: parseDocument(content).toJSON(),
    editorProps: { handleScrollToSelection: () => true },
    extensions: [...editorExtensions(() => defaultMarkdownTyping), ListEditing],
  })
}

function type(text: string) {
  const { view } = editor
  for (const char of text) {
    const { from, to } = view.state.selection
    const insert = () => view.state.tr.insertText(char, from, to)
    if (!view.someProp('handleTextInput', rule => rule(view, from, to, char, insert))) view.dispatch(insert())
  }
}

function labels() {
  return [...editor.view.dom.querySelectorAll<HTMLElement>('li[data-list-marker]')].map(el => el.dataset.listMarker)
}

function roundTrip() {
  const { doc } = editor.state
  doc.check()
  const text = serializeMarkdown(doc)
  expect(parseDocument(text, editor.schema).eq(doc)).toBe(true)
  return text.trim()
}

function caretAtEnd(text: string) {
  const line = [...editor.view.dom.querySelectorAll('p')].find(el => el.textContent === text)!
  editor.commands.setTextSelection(editor.view.posAtDOM(line, 0) + text.length)
}

it('preserva os prefixos numéricos salvos ao abrir, copiar, editar e regravar', () => {
  open(mixed)
  expect(labels().slice(0, 4)).toEqual(['1.1.2.', '1.1.3.', '1.1.4.', '1.1.5.'])
  expect(roundTrip()).toBe(mixed)
  expect(sanitizeClipboardHTML(mixed).match(/data-number-prefix/g)).toHaveLength(4)
  caretAtEnd('C')
  type(' alterado')
  expect(roundTrip()).toBe(mixed.replace('>C<', '>C alterado<'))
})

it('mantém uma sequência numérica composta como texto ao digitar e ao reler Markdown', () => {
  open('Texto')
  editor.commands.setTextSelection(1)
  type('1.2.8. ')
  expect(labels()).toEqual([])
  expect(editor.state.doc.textContent).toBe('1.2.8. Texto')
  expect(parseOrdinalInput('1.2.8.')).toBeNull()
  expect(parseDocument('1.2.8. Texto', editor.schema).eq(editor.state.doc)).toBe(true)
  roundTrip()
})

it('Enter continua a numeração sem propagar o prefixo salvo', () => {
  open()
  caretAtEnd('D')
  editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  type('Novo')
  expect(labels()).toEqual(['1.1.2.', '1.1.3.', '1.1.4.', '1.1.5.', '6.'])
  expect(roundTrip().match(/data-number-prefix/g)).toHaveLength(4)
})

it('a escolha explícita de letras remove o prefixo do item', () => {
  open()
  caretAtEnd('C')
  expect(renumberFromItem(editor, 4, 'lower-alpha')).toBe(true)
  expect(labels()[2]).toBe('d.')
  expect(roundTrip().match(/data-number-prefix/g)).toHaveLength(3)
})

it('a troca por lista com marcadores preserva os prefixos vizinhos', () => {
  open()
  caretAtEnd('B')
  expect(toggleCurrentList(editor, 'bulletList')).toBe(true)
  expect(roundTrip().match(/data-number-prefix/g)).toHaveLength(3)
})

it('preserva os quinze componentes de um prefixo no limite de tamanho', () => {
  const prefix = '999999999.'.repeat(15)
  const text = '<ol start="1000000000"><li data-number-prefix="' + prefix + '"><p>Item</p></li></ol>'
  const doc = parseDocument(text)
  expect(doc.firstChild!.firstChild!.attrs.numberPrefix).toBe(prefix)
  expect(serializeMarkdown(doc).trim()).toBe(text)
})

it.each([
  ...['', '1', '1..', '01.', '0.', '-1.', 'a.', '1. 2.', '1234567890.', '1.'.repeat(16), '1.&quot; onclick=&quot;']
    .map(value => '<ol><li data-number-prefix="' + value + '"><p>Item</p></li></ol>'),
  '<ul><li data-number-prefix="1."><p>Item</p></li></ul>',
  '<ol><li data-marker-style="upper-roman" data-number-prefix="1."><p>Item</p></li></ol>',
  '<ul data-type="taskList"><li data-checked="true" data-number-prefix="1."><p>Item</p></li></ul>',
  '<p data-number-prefix="1.">Item</p>',
])('preserva o original e descarta o prefixo inválido ao colar %s', text => {
  const doc = parseDocument(text)
  expect(doc.firstChild!.type.name).toBe('rawMarkdown')
  expect(serializeMarkdown(doc).trim()).toBe(text)
  const safe = sanitizeClipboardHTML(text)
  expect(safe).not.toContain('data-number-prefix')
  expect(safe).toContain('Item')
})
