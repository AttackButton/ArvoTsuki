import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { headingSectionsFromLevel, readHeadingFolds, restoreHeadingFolds, revealHeadingPosition, setHeadingFoldingEnabled } from '../src/editor/heading-fold'
import { organizeHeadings } from '../src/editor/organize-headings'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
const open = (markdown: string) => editor = new Editor({ extensions: editorExtensions(), content: parseMarkdown(markdown) })
const select = (pos: number) => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)))
const positions = () => readHeadingFolds(editor.state)
afterEach(() => editor.destroy())

it('encontra títulos com corpo dentro de cada contêiner e revela apenas ancestrais da posição', () => {
  open('# Pai\n\n> ## Interno\n>\n> Texto\n\n### Outro\n\nCorpo\n\n## Vazio\n\n# Fim')
  const all = headingSectionsFromLevel(editor.state, 1)
  expect(all.map(pos => editor.state.doc.nodeAt(pos)?.textContent)).toEqual(['Pai', 'Interno', 'Outro'])
  expect(headingSectionsFromLevel(editor.state, 3)).toEqual([all[2]])
  const original = serializeMarkdown(editor.state.doc)
  restoreHeadingFolds(editor.view, [...all, all[0], -1, 99999])
  expect(positions()).toEqual(all)
  const nestedBody = all[1] + editor.state.doc.nodeAt(all[1])!.nodeSize + 1
  revealHeadingPosition(editor.view, nestedBody)
  expect(positions()).toEqual([all[2]])
  expect(serializeMarkdown(editor.state.doc)).toBe(original)
})

it('acompanha a mesma seção ao inserir texto antes dela, reordenar blocos e desfazer a ordenação', () => {
  open('Prefixo\n\n# Zulu\n\nZ\n\n# Alfa\n\nA')
  const [zulu] = headingSectionsFromLevel(editor.state, 1)
  restoreHeadingFolds(editor.view, [zulu])
  select(2)
  editor.commands.insertContent('123')
  expect(positions()).toEqual([zulu + 3])
  expect(organizeHeadings(editor, 'alphabetical', true)).toBe(true)
  const [first, second] = headingSectionsFromLevel(editor.state, 1)
  expect(editor.state.doc.nodeAt(first)?.textContent).toBe('Alfa')
  expect(positions()).toEqual([second])
  expect(editor.commands.undo()).toBe(true)
  expect(positions()).toEqual([zulu + 3])
})

it('desativa a interação e mostra todo o conteúdo; ao reativar, reaplica os ramos nas novas posições', () => {
  open('Prefixo\n\n# Pai\n\n## Interno\n\nConteúdo\n\n# Outro\n\nFim')
  const { view } = editor
  const [head, child] = headingSectionsFromLevel(editor.state, 1)
  restoreHeadingFolds(view, [head, child])
  expect(view.dom.querySelector('.heading-fold-hidden')).not.toBeNull()
  setHeadingFoldingEnabled(view, false)
  expect(view.dom.querySelector('.heading-fold-toggle, .heading-fold-hidden')).toBeNull()
  select(2)
  editor.commands.insertContent('123')
  const body = child + 3 + view.state.doc.nodeAt(child + 3)!.nodeSize + 1
  select(body)
  revealHeadingPosition(view, body)
  expect(positions()).toEqual([head + 3, child + 3])
  expect(view.dom.querySelector('.heading-fold-toggle, .heading-fold-hidden')).toBeNull()
  setHeadingFoldingEnabled(view, true)
  expect(positions()).toEqual([head + 3, child + 3])
  expect(view.state.selection.$head.parent.textContent).toBe('Pai')
  expect(view.dom.querySelector('.heading-fold-toggle[aria-expanded=false]')).not.toBeNull()
  expect(view.dom.querySelector('.heading-fold-hidden')).not.toBeNull()
})

it('Delete volta a unir as linhas normalmente com o recolhimento desativado', () => {
  open('# Pai\n\nTexto')
  restoreHeadingFolds(editor.view, [0])
  setHeadingFoldingEnabled(editor.view, false)
  select(editor.state.doc.firstChild!.nodeSize - 1)
  editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }))
  expect(editor.state.doc.firstChild!.textContent).toBe('PaiTexto')
})

it('revela antes de apagar na borda e mantém o cursor visível ao criar um parágrafo no título recolhido', () => {
  open('# Pai\n\nTexto protegido\n\n# Irmão\n\nFim')
  const [head, next] = headingSectionsFromLevel(editor.state, 1)
  const original = editor.state.doc
  const key = (key: string) => editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  select(headingEnd())
  restoreHeadingFolds(editor.view, [head])
  expect(key('Delete')).toBe(false)
  expect(positions()).toEqual([])
  select(next + 1)
  restoreHeadingFolds(editor.view, [head])
  expect(key('Backspace')).toBe(false)
  expect(positions()).toEqual([])
  expect(editor.state.doc).toBe(original)
  select(headingEnd())
  restoreHeadingFolds(editor.view, [head])
  expect(editor.commands.splitBlock()).toBe(true)
  expect(editor.state.selection.$from.parent.type.name).toBe('paragraph')
  expect(positions()).toEqual([])

  function headingEnd() { return head + original.nodeAt(head)!.nodeSize - 1 }
})
