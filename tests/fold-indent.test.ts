import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it, vi } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { readHeadingFolds, restoreHeadingFolds, setHeadingFoldingEnabled } from '../src/editor/heading-fold'
import { pickedLinePositions, setPickedLines } from '../src/editor/line-selection'
import { lineDepth } from '../src/editor/list-depth'
import { ListEditing } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'

let editor: Editor
function open(markdown: string) {
  editor = new Editor({
    extensions: [...editorExtensions(), ListEditing, EditorShortcuts.configure({ includeListDescendants: () => false })],
    content: parseMarkdown(markdown),
  })
}
afterEach(() => editor.destroy())

function at(text: string) {
  let result = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === text) result = pos
  })
  expect(result, text).toBeGreaterThanOrEqual(0)
  return result
}

function select(text: string) {
  const { tr, doc } = editor.state
  editor.view.dispatch(tr.setSelection(TextSelection.create(doc, at(text) + 1)))
}

function depths() {
  const levels: number[] = []
  const { doc } = editor.state
  doc.descendants((node, pos) => {
    if (node.isTextblock) levels.push(lineDepth(doc.resolve(pos), node))
  })
  return levels
}

function press(key: string, flags: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...flags })
  editor.view.dom.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
}

it('Tab e Alt+← incluem linhas vazias, subtítulos e listas sem abrir o título nem recuar a seção seguinte', () => {
  open('# Plano\n\nIntrodução\n\n<p></p>\n\n## Etapa\n\n1. ### Tarefa\n   - Detalhe\n\n<h1 data-indent="2">Fim</h1>')
  select('Plano')
  const closed = () => [at('Plano'), at('Etapa'), at('Tarefa')]
  restoreHeadingFolds(editor.view, closed())
  const original = editor.state.doc
  press('Tab')
  const moved = editor.state.doc
  expect(depths()).toEqual([1, 1, 1, 1, 2, 3, 2])
  expect(readHeadingFolds(editor.state)).toEqual(closed())
  expect(editor.state.selection.$from.parent.textContent).toBe('Plano')
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(moved))).eq(moved)).toBe(true)
  runEditorAction(editor, 'undo')
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(readHeadingFolds(editor.state)).toEqual(closed())
  runEditorAction(editor, 'redo')
  expect(editor.state.doc.eq(moved)).toBe(true)
  expect(readHeadingFolds(editor.state)).toEqual(closed())
  press('ArrowLeft', { altKey: true })
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(readHeadingFolds(editor.state)).toEqual(closed())
})

it('a seção fechada termina antes do próximo título mesmo quando ele está mais recuado', () => {
  open('## Plano\n\nEtapa\n\n<h2 data-indent="3">Outra</h2>')
  select('Plano')
  restoreHeadingFolds(editor.view, [0])
  press('ArrowRight', { altKey: true })
  expect(depths()).toEqual([1, 1, 3])
  expect(readHeadingFolds(editor.state)).toEqual([0])
  press('Tab', { shiftKey: true })
  expect(depths()).toEqual([0, 0, 3])
  expect(readHeadingFolds(editor.state)).toEqual([0])
})

it.each([
  ['orderedList', '1. Antes\n2. ## Plano\n   1. ### Filha\n      - Neta\n3. ## Fim'],
  ['bulletList', '- Antes\n- ## Plano\n  - ### Filha\n    - Neta\n- ## Fim'],
])('aninha o título fechado com subitens desligados e preserva as setas ao promover (%s)', (list, markdown) => {
  open(markdown)
  select('Plano')
  const closed = () => [at('Plano'), at('Filha')]
  restoreHeadingFolds(editor.view, closed())
  const original = editor.state.doc
  press('Tab')
  expect(depths()).toEqual([1, 2, 3, 4, 1])
  expect(editor.state.doc.firstChild!.firstChild!.lastChild!.type.name).toBe(list)
  expect(readHeadingFolds(editor.state)).toEqual(closed())
  press('Tab', { shiftKey: true })
  expect(depths()).toEqual([1, 1, 2, 3, 1])
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(readHeadingFolds(editor.state)).toEqual(closed())
})

it.each(['', '---\n\n'])('um nível 16 oculto impede recuo parcial mesmo após um objeto (%j)', object => {
  open('# Plano\n\n' + object + '<p data-indent="16">Limite</p>\n\n# Outro\n\nNota')
  select('Plano')
  restoreHeadingFolds(editor.view, [0])
  const onIndentLimit = vi.fn()
  const doc = editor.state.doc
  expect(runEditorAction(editor, 'indent', { onIndentLimit })).toBe(false)
  expect(onIndentLimit).toHaveBeenCalledOnce()
  expect(editor.state.doc).toBe(doc)
  expect(readHeadingFolds(editor.state)).toEqual([0])
  setHeadingFoldingEnabled(editor.view, false)
  press('Tab')
  expect(depths()).toEqual([1, 16, 0, 0])
  expect(onIndentLimit).toHaveBeenCalledOnce()
})

it('ao escolher marcadores com subitens desligados só o título fechado leva o corpo', () => {
  open('1. ## Fechado\n   - Filha\n2. ## Aberto\n   - Detalhe\n3. ## Fim')
  select('Fechado')
  restoreHeadingFolds(editor.view, [at('Fechado')])
  const picks = () => [at('Fechado'), at('Aberto')]
  editor.view.dispatch(setPickedLines(editor.state.tr, picks(), true))
  press('Tab')
  expect(depths()).toEqual([2, 3, 2, 2, 1])
  expect(pickedLinePositions(editor.state)).toEqual(picks())
  expect(readHeadingFolds(editor.state)).toEqual([at('Fechado')])
})
