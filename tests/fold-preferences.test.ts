import { Editor } from '@tiptap/core'
import { Selection, TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown } from '../src/editor/codec'
import {
  hiddenHeadingSections, readHeadingFolds, revealBeforeDelete, revealHeadingPosition, setHeadingFoldingEnabled,
} from '../src/editor/heading-fold'
import { editorExtensions } from '../src/editor/schema'

let editor: Editor
afterEach(() => editor.destroy())

it('desativar os títulos revela o corpo, mantém a dobra salva e não habilita outros controles', () => {
  editor = new Editor({
    extensions: editorExtensions(),
    content: parseMarkdown('- Lista\n  - Primeiro\n\n# Plano\n\nSegundo'),
  })
  const { view } = editor
  const { doc } = view.state
  const select = (from: number, to = from) =>
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, from, to)))
  view.dom.querySelector<HTMLButtonElement>('.heading-fold-toggle')!.click()
  const [heading] = hiddenHeadingSections(view.state)
  const options = { showHeadingFoldControls: false, foldControlsOnHover: true }
  setHeadingFoldingEnabled(view, options)
  expect(hiddenHeadingSections(view.state)).toEqual([])
  expect(view.dom.querySelector('button[aria-expanded]')).toBeNull()
  select(heading.caret)
  expect(revealBeforeDelete(view, false)).toBe(false)
  const body = Selection.findFrom(doc.resolve(heading.body), 1, true)!.head
  revealHeadingPosition(view, body)
  select(body)
  expect(readHeadingFolds(view.state)).toEqual([heading.pos])

  setHeadingFoldingEnabled(view, { ...options, showHeadingFoldControls: true })
  expect(hiddenHeadingSections(view.state)).toEqual([heading])
  expect(view.state.selection.head).toBe(heading.caret)
  expect(view.dom.querySelectorAll('button[aria-expanded]')).toHaveLength(1)
  select(heading.pos + 1, heading.caret)
  const paste = new Event('paste', { bubbles: true, cancelable: true })
  expect(view.dom.dispatchEvent(paste)).toBe(false)
  expect(view.state.doc).toBe(doc)
  expect(readHeadingFolds(view.state)).toEqual([])
})
