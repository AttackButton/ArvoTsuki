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

it.each(['heading', 'listItem'])('revelar a seleção de %s conserva o estado do outro tipo desativado', active => {
  editor = new Editor({
    extensions: editorExtensions(),
    content: parseMarkdown('- Lista\n  - Primeiro\n\n# Plano\n\nSegundo'),
  })
  const { view } = editor
  const { doc } = view.state
  const select = (from: number, to = from) =>
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, from, to)))
  for (const selector of ['.list-fold-toggle', '.heading-fold-toggle'])
    view.dom.querySelector<HTMLButtonElement>(selector)!.click()

  const sections = hiddenHeadingSections(view.state)
  const enabled = sections.find(s => s.node.type.name === active)!
  const inactive = sections.find(s => s.node.type.name !== active)!
  const closed = readHeadingFolds(view.state)
  setHeadingFoldingEnabled(view, {
    showHeadingFoldControls: active === 'heading', showListFoldControls: active === 'listItem', foldControlsOnHover: true,
  })
  expect(hiddenHeadingSections(view.state)).toEqual([enabled])
  select(inactive.caret)
  expect(revealBeforeDelete(view, false)).toBe(false)
  const body = Selection.findFrom(doc.resolve(inactive.body), 1, true)!.head
  revealHeadingPosition(view, body)
  expect(readHeadingFolds(view.state)).toEqual(closed)

  select(enabled.pos + (active === 'heading' ? 1 : 2), enabled.caret)
  const paste = new Event('paste', { bubbles: true, cancelable: true })
  expect(view.dom.dispatchEvent(paste)).toBe(false)
  expect(view.state.doc).toBe(doc)
  expect(hiddenHeadingSections(view.state)).toEqual([])
  expect(readHeadingFolds(view.state)).toEqual([inactive.pos])

  select(body)
  setHeadingFoldingEnabled(view, true)
  expect(hiddenHeadingSections(view.state)).toEqual([inactive])
  expect(view.state.selection.head).toBe(inactive.caret)
})
