import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { closedNonHeadingFolds, headingSectionsFromLevel, readHeadingFolds, restoreHeadingFolds, setHeadingFoldingEnabled } from '../src/editor/heading-fold'
import { ListEditing, moveLine } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'
import { noteEnd } from '../src/editor/table-navigation'

let editor: Editor
function open(markdown: string) {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: parseMarkdown(markdown) })
  return editor.view
}
afterEach(() => editor.destroy())

function caret(text: string, end = false) {
  const { doc, tr } = editor.state
  let at = -1
  doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === text) at = pos + (end ? node.nodeSize - 1 : 1)
  })
  expect(at).toBeGreaterThan(0)
  editor.view.dispatch(tr.setSelection(TextSelection.create(doc, at)))
}
function toggle(text: string) {
  const buttons = [...editor.view.dom.querySelectorAll<HTMLButtonElement>('.list-fold-toggle')]
  const button = buttons.find(b => b.title.endsWith(': ' + text))
  expect(button, text).toBeDefined()
  button!.click()
}
const closed = () => closedNonHeadingFolds(editor.state).map(pos => editor.state.doc.nodeAt(pos)?.firstChild?.textContent)
const hidden = () => [...editor.view.dom.querySelectorAll('.heading-fold-hidden')].map(node => node.textContent).join('')

it('inclui continuações e recuos externos, até o próximo marcador da mesma coluna ou linha vazia', () => {
  const view = open('<ol start="7"><li><p>Pai</p><p>Continuação</p></li></ol>\n\n' +
    '<ul><li data-item-indent="1"><p>Filho</p></li></ul>\n\n' +
    '<p data-indent="2">Detalhe</p>\n\n<p data-indent="2"></p>\n\n<p data-indent="3">Avulso</p>\n\n8. Irmão')
  const before = serializeMarkdown(view.state.doc)
  expect(view.dom.querySelectorAll('.list-fold-toggle')).toHaveLength(2)
  caret('Detalhe')
  toggle('Filho')
  expect(view.state.selection.$head.parent.textContent).toBe('Filho')
  toggle('Pai')
  expect(hidden()).toBe('ContinuaçãoFilhoDetalhe')
  expect(view.state.selection.$head.parent.textContent).toBe('Pai')
  expect(closed()).toEqual(['Pai', 'Filho'])
  toggle('Pai')
  expect(hidden()).toBe('Detalhe')
  expect(serializeMarkdown(view.state.doc)).toBe(before)
  expect(editor.can().undo()).toBe(false)
})

it('revela o ramo no primeiro Delete ou Backspace na borda sem apagar conteúdo', () => {
  const view = open('5. Pai\n   - Filho\n6. Irmão')
  const doc = view.state.doc
  for (const key of ['Delete', 'Backspace']) {
    caret(key === 'Delete' ? 'Pai' : 'Irmão', key === 'Delete')
    toggle('Pai')
    expect(view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))).toBe(false)
    expect(closed()).toEqual([])
    expect(view.state.doc).toBe(doc)
  }
})

it('mantém o mesmo ramo em uma troca com outro item de texto idêntico e ao desfazer', () => {
  const view = open('- Tema\n  - Um\n- Tema\n  - Dois')
  const original = serializeMarkdown(view.state.doc)
  toggle('Tema')
  expect(hidden()).toBe('Um')
  expect(moveLine(editor, 1)).toBe(true)
  expect(hidden()).toBe('Um')
  expect(view.state.doc.textContent).toBe('TemaDoisTemaUm')
  expect(editor.commands.undo()).toBe(true)
  expect(hidden()).toBe('Um')
  expect(serializeMarkdown(view.state.doc)).toBe(original)
})

it('distingue títulos de itens e respeita o último texto visível ao reativar as setas', () => {
  const view = open('# Plano\n\n- Pai\n  1. Filho\n     - Neto')
  toggle('Filho')
  toggle('Pai')
  expect(headingSectionsFromLevel(view.state, 1)).toEqual([0])
  const branches = closedNonHeadingFolds(view.state)
  restoreHeadingFolds(view, [0, ...branches])
  expect(readHeadingFolds(view.state)).toEqual([0, ...branches])
  restoreHeadingFolds(view, closedNonHeadingFolds(view.state))
  expect(noteEnd(view.state)?.$head.parent.textContent).toBe('Pai')
  setHeadingFoldingEnabled(view, false)
  expect(hidden()).toBe('')
  expect(view.dom.querySelector('.list-fold-toggle')).toBeNull()
  caret('Neto')
  setHeadingFoldingEnabled(view, true)
  expect(view.state.selection.$head.parent.textContent).toBe('Pai')
  expect(closed()).toEqual(['Pai', 'Filho'])
})

it('limita cada ramo à célula ou citação que contém a lista', () => {
  open('<table><tr><td><ul><li><p>Na célula</p><ul><li><p>Interno</p></li></ul></li></ul></td>' +
    '<td><p data-indent="2">Ao lado</p></td></tr></table>\n\n> - Fonte\n>   - Autor\n\n<p data-indent="2">Fora</p>')
  toggle('Na célula')
  toggle('Fonte')
  expect(hidden()).toBe('InternoAutor')
})
