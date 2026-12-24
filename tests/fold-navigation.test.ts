import { Editor } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import { parseMarkdown } from '../src/editor/codec'
import { readHeadingFolds, restoreHeadingFolds, setHeadingFoldingEnabled } from '../src/editor/heading-fold'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
function open(content: string) {
  editor = new Editor({ extensions: editorExtensions(), content: parseMarkdown(content),
    editorProps: { handleScrollToSelection: () => true } })
  return editor.view
}
afterEach(() => editor.destroy())

function press(key: string, modifiers: KeyboardEventInit = {}) {
  return editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', {
    key, bubbles: true, cancelable: true, shiftKey: true, ...modifiers,
  }))
}

it.each([
  ['título numerado', '1. ## Pai\n   - Filho\n2. ## Irmão'],
  ['título sem marcador', '## Pai\n\nFilho\n\n## Irmão'],
] as const)('Shift+seta atravessa %s como uma unidade e a seta oposta restaura o cursor', (_, source) => {
  const view = open(source)
  const { doc } = view.state
  const lines: number[] = []
  doc.descendants((node, pos) => { if (node.isTextblock) lines.push(pos + 1) })
  const [start, , next] = lines
  const head = start - 1
  restoreHeadingFolds(view, [head])
  for (const down of [true, false]) {
    editor.commands.setTextSelection((down ? start : next) + 1)
    const { selection } = view.state
    expect(press(down ? 'ArrowDown' : 'ArrowUp')).toBe(false)
    expect(view.state.selection).toMatchObject(down ? { anchor: start, head: next } : { anchor: next + 1, head: start })
    expect(press(down ? 'ArrowUp' : 'ArrowDown')).toBe(false)
    expect(readHeadingFolds(view.state)).toEqual([head])
    expect(view.state.selection.eq(selection)).toBe(true)
    expect(view.state.doc).toBe(doc)
  }
  expect(editor.can().undo()).toBe(false)
})

it('ignora posições antigas de listas e parágrafos sem ocultar nenhuma linha', () => {
  const group = ' data-fold-group="d8b26dca-6480-4a7e-a75f-03ba3ede2a83"'
  const view = open('1. Pai\n   - Filho\n\n<p' + group + '>Nome</p>\n\n<p' + group + '>Texto</p>')
  const positions: number[] = []
  view.state.doc.descendants((node, pos) => {
    if (node.type.name === 'listItem' || node.isTextblock) positions.push(pos)
  })
  restoreHeadingFolds(view, positions)
  expect(readHeadingFolds(view.state)).toEqual([])
  expect(view.dom.querySelector('button[aria-expanded], .heading-fold-hidden')).toBeNull()
  expect(view.state.doc.textContent).toBe('PaiFilhoNomeTexto')
})

it('ao subir alcança o pai visível e mantém seus dois filhos recolhidos', () => {
  const view = open('# Pai\n\n## Primeiro\n\nUm\n\n## Segundo\n\nDois\n\n# Fim')
  const positions: number[] = []
  view.state.doc.forEach((node, pos) => { if (node.type.name === 'heading') positions.push(pos) })
  const [parent, first, second, end] = positions
  editor.commands.setTextSelection(end + 1)
  restoreHeadingFolds(view, [parent, first, second])
  press('ArrowUp')
  expect(view.state.selection).toMatchObject({ anchor: end + 1, head: parent + 1 })
  expect(readHeadingFolds(view.state)).toEqual([parent, first, second])
})

it('ao inverter, remove exatamente um dos três títulos fechados, inclusive o último da nota', () => {
  const view = open('# Um\n\nA\n\n# Dois\n\nB\n\n# Três\n\nC')
  const positions: number[] = []
  view.state.doc.forEach((node, pos) => { if (node.type.name === 'heading') positions.push(pos) })
  const [a, b, c] = positions
  restoreHeadingFolds(view, positions)
  for (const head of [b + 1, c + 1, c + 5, c + 1, b + 1, a + 1]) {
    press(head > view.state.selection.head ? 'ArrowDown' : 'ArrowUp')
    expect(view.state.selection).toMatchObject({ anchor: a + 1, head })
    expect(readHeadingFolds(view.state)).toEqual(positions)
  }
})

it('não expande ao navegar sem Shift, usar outro modificador, compor texto ou desativar o recolhimento', () => {
  const view = open('# Pai\n\nFilho')
  // The gap cursor also handles plain arrows and needs layout unavailable in jsdom.
  vi.spyOn(view, 'endOfTextblock').mockReturnValue(false)
  restoreHeadingFolds(view, [0])
  for (const modifiers of [{ shiftKey: false }, { altKey: true }, { ctrlKey: true }, { metaKey: true }, { isComposing: true }]) {
    press('ArrowDown', modifiers)
    expect(readHeadingFolds(view.state)).toEqual([0])
  }
  setHeadingFoldingEnabled(view, false)
  press('ArrowDown')
  expect(readHeadingFolds(view.state)).toEqual([0])
})
