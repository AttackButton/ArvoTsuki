import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts } from '../src/editor/shortcuts'
import type { Bindings } from '../src/editor/shortcut-map'
import { HIGHLIGHTS } from '../src/shared/highlights'

let editor: Editor
afterEach(() => editor?.destroy())

function open(bindings: Bindings = {}, color?: () => string) {
  editor = new Editor({
    extensions: [
      ...editorExtensions(undefined, undefined, undefined, undefined, undefined, undefined, color),
      EditorShortcuts.configure({ getBindings: () => bindings }),
    ],
    content: '<p>Texto</p><p>Outra linha</p>',
    editorProps: { handleScrollToSelection: () => true },
  })
  editor.commands.setTextSelection({ from: 1, to: 6 })
}

function press(key: string, extra: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true, ...extra })
  editor.view.dom.dispatchEvent(event)
  return event.defaultPrevented
}

it('trocar Ctrl+Shift+H por F4 em uma aba aberta mantém a última cor e bloqueia o atalho anterior', () => {
  let color = HIGHLIGHTS[1].color
  const bindings: Bindings = {}
  open(bindings, () => color)
  const selection = { from: 1, to: 6 }
  press('H', { shiftKey: true, keyCode: 72 })
  expect(editor.state.selection).toMatchObject({ from: 6, to: 6 })
  expect(editor.isActive('highlight')).toBe(false)
  editor.commands.setTextSelection(selection)
  expect(editor.isActive('highlight', { color })).toBe(true)

  bindings.highlight = 'F4'
  color = HIGHLIGHTS[2].color
  const before = editor.state.doc
  press('H', { shiftKey: true, keyCode: 72 })
  expect(editor.state.doc).toBe(before)
  expect(editor.state.selection).toMatchObject(selection)
  press('F4', { ctrlKey: false })
  expect(editor.state.selection).toMatchObject({ from: 6, to: 6 })
  expect(editor.isActive('highlight')).toBe(false)
  editor.commands.setTextSelection(selection)
  expect(editor.isActive('highlight', { color })).toBe(true)
  press('F4', { ctrlKey: false })
  expect(editor.state.doc.rangeHasMark(1, 6, editor.schema.marks.highlight)).toBe(false)
})

it('mantém a seleção ao alterar o nível e o alinhamento com atalhos novos e padrões', () => {
  open({ heading2: 'Ctrl+j', alignRight: 'F8' })
  press('2', { altKey: true, keyCode: 50, code: 'Digit2' })
  expect(editor.isActive('paragraph')).toBe(true)
  press('j')
  expect(editor.isActive('heading', { level: 2 })).toBe(true)
  press('F8', { ctrlKey: false })
  expect(editor.getAttributes('heading').textAlign).toBe('right')
  press('E', { shiftKey: true })
  press('R', { shiftKey: true, keyCode: 82 })
  expect(editor.getAttributes('heading').textAlign).toBe('center')
  press('0', { altKey: true, code: 'Digit0' })
  expect(editor.getAttributes('paragraph').textAlign).toBe('center')
  expect(editor.state.selection).toMatchObject({ from: 1, to: 6 })
  expect(editor.state.doc.lastChild?.type.name).toBe('paragraph')
})

it('o atalho removido fica inativo mesmo quando o editor possui uma tecla de reserva', () => {
  open({ inlineCode: '', blockquote: '', strikeAlt: '', codeBlock: '', italic: '', underline: '', highlight: '' })
  const before = editor.state.doc
  press('H', { shiftKey: true, keyCode: 72 })
  press('e')
  press('B', { shiftKey: true, keyCode: 66 })
  press('S', { shiftKey: true, keyCode: 83 })
  press('c', { altKey: true })
  press('I', { shiftKey: true, keyCode: 73 })
  press('U', { shiftKey: true, keyCode: 85 })
  expect(editor.state.doc).toBe(before)
})

it('distingue letras maiúsculas com Caps Lock das combinações com Shift', () => {
  open({ bold: 'Ctrl+Shift+i' })
  press('I', { keyCode: 73 })
  expect(editor.isActive('italic')).toBe(true)
  press('I', { shiftKey: true, keyCode: 73 })
  expect(editor.isActive('italic')).toBe(true)
  expect(editor.isActive('bold')).toBe(true)
})

it('uma tecla transferida para Refazer não volta a aplicar negrito quando não há o que refazer', () => {
  open({ bold: '', redo: 'Ctrl+b' })
  expect(press('b', { keyCode: 66 })).toBe(true)
  expect(editor.isActive('bold')).toBe(false)
})

it('permite definir atalhos para ações que começam sem tecla', () => {
  open({ clearFormatting: 'F6', horizontalRule: 'F7' })
  press('e')
  expect(editor.isActive('code')).toBe(true)
  press('F6', { ctrlKey: false })
  expect(editor.isActive('code')).toBe(false)
  editor.commands.setTextSelection(6)
  press('F7', { ctrlKey: false })
  expect(editor.state.doc.child(1).type.name).toBe('horizontalRule')
})
