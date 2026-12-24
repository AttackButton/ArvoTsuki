import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { headingSectionsFromLevel, mapHeadingFolds, readHeadingFolds, restoreHeadingFolds } from '../src/editor/heading-fold'
import { ListEditing } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
afterEach(() => editor.destroy())

it.each([
  '- Pai\n  - Filho\n    - Neto\n- Irmão',
  '1. Pai\n   1. Filho\n2. Irmão',
  '> - Pai\n>   - Filho',
  '<table><tr><td><ol><li><p>Pai</p><ul><li><p>Filho</p></li></ul></li></ol></td></tr></table>',
])('ignora posições antigas de listas em %s sem ocultar texto ou reescrever a nota', markdown => {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: parseMarkdown(markdown) })
  const { view } = editor
  const before = serializeMarkdown(view.state.doc)
  const positions: number[] = []
  view.state.doc.descendants((node, pos) => { if (node.type.name === 'listItem') positions.push(pos) })
  expect(positions.length).toBeGreaterThan(1)
  restoreHeadingFolds(view, positions)
  expect(readHeadingFolds(view.state)).toEqual([])
  expect(headingSectionsFromLevel(view.state, 1)).toEqual([])
  expect(view.dom.querySelector('.list-fold-toggle, .heading-fold-hidden')).toBeNull()
  expect(view.dom.textContent).toContain('PaiFilho')
  expect(serializeMarkdown(view.state.doc)).toBe(before)
  expect(mapHeadingFolds(view.state.tr, positions)).toEqual([])
})

it('um título aninhado numa lista continua controlando o corpo além do último item', () => {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: parseMarkdown('- Pai\n  - ## Plano\n\nExterno\n\n## Fim') })
  const { view } = editor
  const [heading] = headingSectionsFromLevel(view.state, 1)
  restoreHeadingFolds(view, [1, heading])
  expect(readHeadingFolds(view.state)).toEqual([heading])
  expect(view.dom.querySelector('.heading-fold-hidden')?.textContent).toBe('Externo')
  view.dom.querySelector<HTMLButtonElement>('.heading-fold-toggle')!.click()
  expect(view.dom.querySelector('.heading-fold-hidden, .list-fold-toggle')).toBeNull()
})
