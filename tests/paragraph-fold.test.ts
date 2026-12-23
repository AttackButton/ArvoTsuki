import { Editor } from '@tiptap/core'
import { AllSelection, TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { closedNonHeadingFolds, headingSectionsFromLevel, readHeadingFolds, restoreHeadingFolds } from '../src/editor/heading-fold'
import { setPickedLines } from '../src/editor/line-selection'
import { ListEditing } from '../src/editor/lists'
import { applyParagraphFold, paragraphFoldAction } from '../src/editor/paragraph-fold'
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
const toggle = () => editor.view.dom.querySelector<HTMLButtonElement>('.paragraph-fold-toggle')!.click()
const hidden = () => [...editor.view.dom.querySelectorAll('.heading-fold-hidden')].map(node => node.textContent)

it('exclui a linha final que só recebeu o início da seleção e desfaz cada operação em um passo', () => {
  const view = open('Antes\n\nPlano\n\n<p data-indent="2"><strong>Ponto</strong></p>\n\nDepois')
  const original = view.state.doc
  select(at('Depois') + 1, at('Plano') + 3)
  expect(applyParagraphFold(view)).toBe(true)
  const id = groups()[1]
  expect(id).toBeTruthy()
  expect(groups()).toEqual([null, id, id, null])
  const grouped = view.state.doc
  expect(parseDocument(serializeMarkdown(grouped)).toJSON()).toEqual(grouped.toJSON())
  toggle()
  expect(hidden()).toEqual(['Ponto'])
  expect(view.state.selection.$head.parent.textContent).toBe('Plano')
  expect(paragraphFoldAction(view.state)).toBe('remove')
  expect(applyParagraphFold(view)).toBe(true)
  expect(view.state.doc.eq(original)).toBe(true)
  expect(readHeadingFolds(view.state)).toEqual([])
  expect(editor.commands.undo()).toBe(true)
  expect(view.state.doc.eq(grouped)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(view.state.doc.eq(original)).toBe(true)
})

it.each([
  ['Plano', 0, [false, true, true, true, false]],
  ['Plano', 5, [true, true, true, true, false]],
  ['Fim', 1, [true, true, true, true, false]],
  ['Fim', 3, [true, true, true, false, false]],
] as const)('Enter em %s, posição %i, respeita os dois limites inclusive no histórico', (line, offset, expected) => {
  const view = open('Plano\n\nMeio\n\nFim\n\nDepois')
  select(1, at('Fim') + 4)
  applyParagraphFold(view)
  const id = groups()[0]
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

it('recusa um só parágrafo, lacunas, sobreposição e seleções que atravessam títulos ou listas', () => {
  const view = open('A\n\nB\n\nC\n\n# Guia\n\nD\n\n- E\n- F\n\nG')
  expect(applyParagraphFold(view)).toBe(false)
  for (const [first, last] of [['C', 'D'], ['E', 'F'], ['D', 'G']]) {
    select(at(first) + 1, at(last) + 2)
    expect(paragraphFoldAction(view.state)).toBeNull()
  }
  select(1)
  view.dispatch(setPickedLines(view.state.tr, [0, at('C')]))
  expect(applyParagraphFold(view)).toBe(false)
  view.dispatch(setPickedLines(view.state.tr, [at('B'), 0]))
  expect(applyParagraphFold(view)).toBe(true)
  select(at('B') + 1, at('C') + 2)
  expect(applyParagraphFold(view)).toBe(false)
})

it('expandir os títulos mantém os trechos fechados e a primeira exclusão na borda só revela o texto', () => {
  const view = open('# Plano\n\nTema\n\nCorpo\n\nDepois')
  select(at('Tema') + 1, at('Corpo') + 2)
  applyParagraphFold(view)
  const doc = view.state.doc
  for (const key of ['Delete', 'Backspace']) {
    toggle()
    restoreHeadingFolds(view, [...headingSectionsFromLevel(view.state, 1), ...closedNonHeadingFolds(view.state)])
    restoreHeadingFolds(view, closedNonHeadingFolds(view.state))
    expect(hidden()).toEqual(['Corpo'])
    select(key === 'Delete' ? at('Tema') + 5 : at('Depois') + 1)
    view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    expect(readHeadingFolds(view.state)).toEqual([])
    expect(view.state.doc).toBe(doc)
  }
})

it('colar uma cópia ao lado do original mantém duas setas independentes', () => {
  const view = open('Tema\n\nCorpo')
  view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
  expect(applyParagraphFold(view)).toBe(true)
  let copy = view.state.selection.content()
  view.someProp('transformPasted', transform => { copy = transform(copy, view, false) })
  view.dispatch(view.state.tr.insert(view.state.doc.content.size, copy.content))
  expect(groups()[0]).not.toBe(groups()[2])
  expect(view.dom.querySelectorAll('.paragraph-fold-toggle')).toHaveLength(2)
  toggle()
  expect(hidden()).toEqual(['Corpo'])
})

it('revela o conteúdo selecionado mesmo com as duas pontas fora do corpo oculto', () => {
  const view = open('A\n\nTexto protegido\n\nB')
  select(1, at('B') + 1)
  expect(applyParagraphFold(view)).toBe(true)
  for (const reverse of [false, true]) {
    toggle()
    expect(hidden()).toEqual(['Texto protegido'])
    const end = at('B') + 1
    select(reverse ? end : 2, reverse ? 2 : end)
    expect(hidden()).toEqual([])
    expect(view.state.selection.content().content.textBetween(0, view.state.selection.content().content.size)).toBe('Texto protegido')
  }
})
