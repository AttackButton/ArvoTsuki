import { getSchema } from '@tiptap/core'
import { history, undo } from '@tiptap/pm/history'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import { expect, it } from 'vitest'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { canOrganizeInlineLines, organizeInlineLines } from '../src/editor/organize-inline-lines'
import { editorExtensions } from '../src/editor/schema'

const schema = getSchema(editorExtensions())

it('ordena linhas intercaladas dentro de um parágrafo preservando marcas, quebras e histórico', () => {
  const bold = schema.mark('bold')
  const block = schema.node('paragraph', null, [
    schema.text('Zulu', [bold]), schema.node('hardBreak'), schema.text('Fixa\r\nAlfa'),
  ])
  const doc = schema.node('doc', null, [block])
  const selection = DisjointTextSelection.create(doc, [{ from: 2, to: 5 }, { from: 12, to: 14 }], 2, false)
  let state = EditorState.create({ schema, doc, selection, plugins: [history()] })
  const dispatch = (tr: Transaction) => { state = state.apply(tr) }
  expect(canOrganizeInlineLines(state)).toBe(true)
  expect(organizeInlineLines(state, 'reverse', dispatch)).toBe(true)
  expect(state.doc.firstChild!.content.content.map(node => [node.type.name, node.text])).toEqual([
    ['text', 'Alfa'], ['hardBreak', undefined], ['text', 'Fixa\r\n'], ['text', 'Zulu'],
  ])
  expect(state.doc.firstChild!.lastChild!.marks).toEqual([bold])
  const result = state.selection as DisjointTextSelection
  expect(result.spans.map(s => state.doc.textBetween(s.from, s.to))).toEqual(['Al', 'ulu'])
  expect(result.head).toBe(13)
  expect(undo(state, dispatch)).toBe(true)
  expect(state.doc.eq(doc)).toBe(true)
  expect(state.selection.eq(selection)).toBe(true)
})

it('exclui a linha no final da seleção quando ela termina no início dessa linha', () => {
  const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.text('B\nA\nC')])])
  let state = EditorState.create({ schema, doc, selection: TextSelection.create(doc, 1, 5) })
  expect(organizeInlineLines(state, 'reverse', tr => { state = state.apply(tr) })).toBe(true)
  expect(state.doc.textContent).toBe('A\nB\nC')
})

it('organiza a nota de um parágrafo e mantém o cursor com o texto movido', () => {
  const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.text('Zulu\nA')])])
  let state = EditorState.create({ schema, doc, selection: TextSelection.create(doc, 3) })
  expect(canOrganizeInlineLines(state)).toBe(false)
  expect(canOrganizeInlineLines(state, true)).toBe(true)
  organizeInlineLines(state, 'alphabetical', tr => { state = state.apply(tr) }, true)
  expect(state.doc.textContent).toBe('A\nZulu')
  expect(state.selection.head).toBe(5)
})
