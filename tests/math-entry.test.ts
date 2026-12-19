import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { isAmount, typingMathQuery } from '../src/editor/math-entry'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
afterEach(() => editor?.destroy())

function query(text: string) {
  editor = new Editor({ extensions: editorExtensions(), content: '<p>' + text + '</p>' })
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  return typingMathQuery(editor.state)
}

it.each([
  ['$', '', false, false],
  ['Consulte $x^2', 'x^2', false, false],
  ['Uma fração $\\frac{a}{b}', '\\frac{a}{b}', false, false],
  ['Antes ($x + y', 'x + y', false, false],
  ['$$', '', true, false],
  ['$$a+b$', 'a+b', true, true],
  ['$$x+\\$y', 'x+\\$y', true, false],
  ['$$x+\\$y$', 'x+\\$y', true, true],
  ['$$x+y', 'x+y', true, false],
])('identifica o rascunho em %s', (text, tex, block, closing) => {
  const draft = query(text)!
  expect(draft).toMatchObject({ tex, block, closing })
  expect(editor.state.doc.textBetween(draft.from, draft.to)).toBe(draft.text)
})

it.each([
  'R$ 20', 'R$20', 'R$20,50 e R$30,00', '$ 20', '$20 por item', 'x = y', '==realce==', 'x == y',
  '`código $valor', 'antes ``literal $x',
  'https://exemplo.com/$x', 'www.teste.com?q=$x', '[nome]($valor', '[[Parte $x', '#"valor $x',
  'antes $$x', 'x$x', '\\$x', '$x$', '$$x$$', '<code>$x</code>', '<a href="https://teste.com">$x</a>',
  '$x<code>foo</code>bar', '$x<br>y',
])('ignora a entrada %s', input => {
  expect(query(input)).toBeUndefined()
})

it('não aceita Enter como confirmação automática de um valor monetário', () => {
  expect(isAmount(query('Preço $20,10')!)).toBe(true)
})

it('não interpreta como texto uma seleção ou o meio de um parágrafo para um bloco', () => {
  expect(query('$$x fim')!.block).toBe(true)
  editor.commands.setTextSelection(4)
  expect(typingMathQuery(editor.state)).toBeUndefined()
  editor.commands.setTextSelection({ from: 1, to: 4 })
  expect(typingMathQuery(editor.state)).toBeUndefined()
})
