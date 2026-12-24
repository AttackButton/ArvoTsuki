import { Editor } from '@tiptap/core'
import { AllSelection, TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { readHeadingFolds, restoreHeadingFolds } from '../src/editor/heading-fold'
import { ListEditing } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
function open(markdown: string) {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: parseMarkdown(markdown) })
  return editor.view
}
afterEach(() => editor.destroy())

function at(text: string) {
  let pos = -1
  editor.state.doc.descendants((node, offset) => {
    if (node.isTextblock && node.textContent === text) pos = offset
  })
  expect(pos).toBeGreaterThanOrEqual(0)
  return pos
}
function select(from: number, to = from) {
  const { doc, tr } = editor.state
  editor.view.dispatch(tr.setSelection(TextSelection.create(doc, from, to)))
}
const groups = () => editor.state.doc.content.content.map(node => node.attrs.foldGroup)
const id = '0edba6a3-d4bf-499e-8791-000000000009'
const group = (...lines: string[]) => lines.map(text => '<p data-fold-group="' + id + '">' + text + '</p>').join('\n\n')

it('um grupo antigo abre expandido e preserva texto, formatação e identificador após edição', () => {
  const view = open(group('Plano', '<strong>Detalhe</strong>'))
  restoreHeadingFolds(view, [0])
  expect(readHeadingFolds(view.state)).toEqual([])
  expect(view.dom.querySelector('.paragraph-fold-toggle, .heading-fold-hidden')).toBeNull()
  select(at('Detalhe') + 2)
  view.dispatch(view.state.tr.insertText('X'))
  const reopened = parseDocument(serializeMarkdown(view.state.doc), view.state.schema)
  expect(reopened.eq(view.state.doc)).toBe(true)
  expect(reopened.textContent).toBe('PlanoDXetalhe')
  expect(groups()).toEqual([id, id])
})

it.each([
  ['Plano', 0, [false, true, true, true, false]],
  ['Plano', 5, [true, true, true, true, false]],
  ['Fim', 1, [true, true, true, true, false]],
  ['Fim', 3, [true, true, true, false, false]],
] as const)('Enter em %s, posição %i, respeita os dois limites inclusive no histórico', (line, offset, expected) => {
  const view = open(group('Plano', 'Meio', 'Fim') + '\n\nDepois')
  const grouped = view.state.doc
  select(at(line) + 1 + offset)
  expect(editor.commands.splitBlock()).toBe(true)
  const split = view.state.doc
  expect(groups()).toEqual(expected.map(inside => inside ? id : null))
  expect(editor.commands.undo()).toBe(true)
  expect(view.state.doc.eq(grouped)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(view.state.doc.eq(split)).toBe(true)
  expect(parseDocument(serializeMarkdown(split)).toJSON()).toEqual(split.toJSON())
})

it('colar um grupo antigo mantém a cópia independente e sempre visível', () => {
  const view = open(group('Tema', 'Corpo'))
  view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
  let copy = view.state.selection.content()
  view.someProp('transformPasted', transform => { copy = transform(copy, view, false) })
  view.dispatch(view.state.tr.insert(view.state.doc.content.size, copy.content))
  expect(groups()[0]).not.toBe(groups()[2])
  expect(view.dom.querySelector('.paragraph-fold-toggle, .heading-fold-hidden')).toBeNull()
  expect(view.state.doc.textContent).toBe('TemaCorpoTemaCorpo')
})
