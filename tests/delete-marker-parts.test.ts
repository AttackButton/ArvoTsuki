import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { deleteMarkerParts } from '../src/editor/delete-marker-parts'
import { lineDepth } from '../src/editor/list-depth'
import { ListEditing, listKindAt } from '../src/editor/lists'
import { MarkerTextSelection, type MarkerParts } from '../src/editor/marker-text-selection'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
afterEach(() => editor?.destroy())

function open(markdown: string, parts: MarkerParts, length = 0, auto = true) {
  editor = new Editor({
    element: document.createElement('div'),
    extensions: [...editorExtensions(), ListEditing.configure({ autoRenumberFollowing: () => auto })],
    content: parseMarkdown(markdown),
    editorProps: { handleScrollToSelection: () => true },
  })
  const { view } = editor
  const { doc } = view.state
  const line = [...view.dom.querySelectorAll('p')].find(p => p.textContent === 'Atual')!
  const start = view.posAtDOM(line, 0)
  const range = new MarkerTextSelection(doc.resolve(start + length), doc.resolve(start), undefined, parts)
  view.dispatch(view.state.tr.setSelection(range))
  return view
}

function columns() {
  const { doc } = editor.state
  const result: [string, number][] = []
  doc.descendants((node, pos) => {
    if (node.isTextblock) result.push([node.textContent, lineDepth(doc.resolve(pos), node)])
  })
  return result
}

const numbered = '8. Antes\n9. [x] Atual\n   - Filho\n10. Depois'
const task = { marker: false, task: true }
const indent = { marker: false, task: false, indent: true }

it.each([true, false])('remover número e caixa preserva o filho e respeita a renumeração automática %s', auto => {
  const view = open(numbered, { marker: true, task: true }, 0, auto)
  const original = view.state
  expect(deleteMarkerParts(view)).toBe(true)
  expect(columns()).toEqual([['Antes', 1], ['Atual', 0], ['Filho', 2], ['Depois', 1]])
  expect(view.state.doc.lastChild!.attrs.start).toBe(auto ? 9 : 10)
  expect(listKindAt(view.state.selection.$from)).toBeNull()
  expect(view.state.selection.$from.parentOffset).toBe(0)
  expect(view.state.selection.$from.parent.textContent).toBe('Atual')
  const changed = view.state.doc
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(changed))).eq(changed)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(view.state.doc.eq(original.doc)).toBe(true)
  expect(view.state.selection).toBeInstanceOf(MarkerTextSelection)
  expect(view.state.selection.eq(original.selection)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(view.state.doc.eq(changed)).toBe(true)
})

it.each([task, { marker: true, task: false }])('apaga um componente (%o) e o início do texto, em um passo', parts => {
  const view = open(numbered, parts, 2)
  const original = view.state
  expect(deleteMarkerParts(view)).toBe(true)
  const { $from } = view.state.selection
  expect($from.parent.textContent).toBe('ual')
  expect($from.parentOffset).toBe(0)
  expect(listKindAt($from)).toBe(parts.task ? 'orderedList' : 'taskList')
  if (parts.task) expect($from.node(-1).attrs.taskChecked).toBeNull()
  else expect($from.node(-1).attrs.checked).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(view.state.doc.eq(original.doc)).toBe(true)
  expect(view.state.selection.eq(original.selection)).toBe(true)
})

it.each(['- [ ] Atual\n  - Filho', '<ul><li data-task-checked="true"><p>Atual</p><ul><li><p>Filho</p></li></ul></li></ul>'])(
  'a caixa como único marcador visível sai sem deslocar os filhos de %s', source => {
    const view = open(source, task)
    expect(deleteMarkerParts(view)).toBe(true)
    expect(columns()).toEqual([['Atual', 0], ['Filho', 2]])
  })

it('apagar o recuo inteiro de uma continuação mantém o pai e as demais linhas', () => {
  const view = open('<ol><li data-item-indent="2"><p>Pai</p><p data-indent="3">Atual</p><p>Irmã</p></li></ol>', indent, 2)
  const original = view.state.doc
  expect(deleteMarkerParts(view)).toBe(true)
  expect(columns()).toEqual([['Pai', 3], ['ual', 0], ['Irmã', 3]])
  expect(editor.commands.undo()).toBe(true)
  expect(view.state.doc.eq(original)).toBe(true)
})

it('selecionar apenas o recuo preserva as letras e sua formatação', () => {
  const view = open('<p data-indent="3"><strong>Atual</strong></p>', indent)
  const paragraph = view.state.doc.firstChild!
  expect(deleteMarkerParts(view)).toBe(true)
  expect(view.state.doc.firstChild!.attrs.indent).toBe(0)
  expect(view.state.doc.firstChild!.content.eq(paragraph.content)).toBe(true)
  expect(view.state.selection.from).toBe(1)
})

it('apagar um bullet aninhado e o texto destacado não consome a linha seguinte', () => {
  const view = open('1. Pai\n   - Atual\n   - Irmã\n2. Depois', { marker: true, task: false }, 5)
  expect(deleteMarkerParts(view)).toBe(true)
  expect(columns()).toEqual([['Pai', 1], ['', 0], ['Irmã', 2], ['Depois', 1]])
  expect(view.state.selection.$from.parent.textContent).toBe('')
  expect(view.state.selection.$from.parentOffset).toBe(0)
  const { doc } = view.state
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
})

it('uma caixa que oculta um número sai sem apagar a numeração', () => {
  const view = open(numbered, task)
  view.dom.dataset.taskMarkerReplacement = 'all'
  expect(deleteMarkerParts(view)).toBe(true)
  expect(view.state.doc.firstChild!.childCount).toBe(3)
  expect(view.state.doc.firstChild!.child(1).attrs.taskChecked).toBeNull()
  expect(view.state.doc.firstChild!.attrs.start).toBe(8)
})

it('delega a exclusão de texto puro ao editor', () => {
  const view = open(numbered, { marker: false, task: false }, 5)
  const original = view.state
  expect(deleteMarkerParts(view)).toBe(false)
  expect(view.state).toBe(original)
})
