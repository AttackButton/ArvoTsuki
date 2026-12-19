import { Editor } from '@tiptap/core'
import { cellAround } from '@tiptap/pm/tables'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { ListEditing } from '../src/editor/lists'
import { editorExtensions } from '../src/editor/schema'
import type { Bindings } from '../src/editor/shortcut-map'
import { EditorShortcuts } from '../src/editor/shortcuts'

let editor: Editor
afterEach(() => editor?.destroy())

function open(list = '<ul><li>Pai</li></ul>', bindings: Bindings = {}) {
  editor = new Editor({
    extensions: [...editorExtensions(), ListEditing, EditorShortcuts.configure({ getBindings: () => bindings })],
    editorProps: { handleScrollToSelection: () => true },
    content: '<table><tr><td>' + list + '</td><td><ol start="42"><li>Vizinha</li></ol></td></tr>' +
      '<tr><td>Abaixo</td><td>Fim</td></tr></table>',
  })
  const p = editor.view.dom.querySelector('td p')!
  editor.commands.setTextSelection(editor.view.posAtDOM(p, 0) + p.textContent.length)
}

function press(key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
  editor.view.dom.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
}

const preview = () => editor.view.dom.querySelector<HTMLElement>('td [data-pending-marker]')?.dataset
const markers = () => [...editor.view.dom.querySelectorAll<HTMLElement>('td li[data-list-marker]')].map(li => li.dataset.listMarker)
const table = () => editor.state.doc.firstChild!
const currentCell = () => cellAround(editor.state.selection.$head)!.nodeAfter!

function roundTrip() {
  const { doc } = editor.state
  doc.check()
  const source = serializeMarkdown(doc)
  expect(source).not.toContain('data-pending')
  expect(parseDocument(source, editor.schema).eq(doc)).toBe(true)
}

it('sugere o próximo número e só renumera os irmãos da célula ao confirmar a digitação', () => {
  open('<ol start="7"><li>Pai</li><li>Depois</li></ol>')
  const { doc, selection } = editor.state
  const neighbor = table().firstChild!.lastChild!
  press('Enter', { shiftKey: true })
  expect(preview()?.pendingMarker).toBe('8.')
  expect(markers()).toEqual(['7.', '8.', '42.'])
  const blank = editor.state.doc
  roundTrip()
  editor.commands.insertContent('Novo')
  expect(preview()).toBeUndefined()
  expect(markers()).toEqual(['7.', '8.', '9.', '42.'])
  expect(currentCell().textContent).toBe('PaiNovoDepois')
  expect(table().firstChild!.lastChild!.eq(neighbor)).toBe(true)
  expect(editor.state.selection.$head.parentOffset).toBe(4)
  roundTrip()
  const confirmed = editor.state.doc
  press('z', { ctrlKey: true })
  expect(editor.state.doc.eq(blank)).toBe(true)
  press('z', { ctrlKey: true })
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(editor.state.selection.eq(selection)).toBe(true)
  press('y', { ctrlKey: true })
  press('y', { ctrlKey: true })
  expect(editor.state.doc.eq(confirmed)).toBe(true)
})

it('o atalho personalizado de quebra sugere o mesmo bullet e uma nova caixa desmarcada', () => {
  open('<ul><li data-task-checked="true" data-marker-style="square">Pai</li></ul>', { tableBreak: 'Alt+q' })
  const { doc } = editor.state
  press('Enter', { shiftKey: true })
  expect(editor.state.doc).toBe(doc)
  expect(preview()).toBeUndefined()
  press('q', { altKey: true })
  expect(preview()?.pendingMarker).toBe('▪')
  expect(preview()?.pendingTask).toBe('bullet')
  editor.commands.insertContent('Revisar')
  expect(markers()).toEqual(['▪', '▪', '42.'])
  const list = currentCell().firstChild!
  expect(list.firstChild!.attrs.taskChecked).toBe(true)
  expect(list.lastChild!.attrs.taskChecked).toBe(false)
  roundTrip()
})

it('Alt+→ ajusta a sugestão na célula antes de confirmar um subitem', () => {
  open('<ol><li>Pai</li></ol>')
  press('Enter', { shiftKey: true })
  expect(preview()?.pendingMarker).toBe('2.')
  press('ArrowRight', { altKey: true })
  expect(preview()?.pendingMarker).toBe('a.')
  editor.commands.insertContent('Filho')
  expect(markers()).toEqual(['1.', 'a.', '42.'])
  expect(editor.view.dom.querySelector('td li ol > li')?.textContent).toBe('Filho')
  roundTrip()
})

it.each(['Escape', 'Backspace', 'Shift+Enter'])('%s dispensa a sugestão e permite escrever na mesma linha sem outro marcador', key => {
  open()
  press('Enter', { shiftKey: true })
  expect(preview()?.pendingMarker).toBe(markers()[0])
  if (key === 'Shift+Enter') press('Enter', { shiftKey: true })
  else press(key)
  expect(preview()).toBeUndefined()
  editor.commands.insertContent('Livre')
  const cell = currentCell()
  expect(cell.textBetween(0, cell.content.size, '\n', '\n')).toBe('Pai\nLivre')
  expect(editor.view.dom.querySelectorAll('td ul li')).toHaveLength(1)
  roundTrip()
})

it('Shift+Enter no meio ou com uma seleção conserva a quebra simples dentro do item', () => {
  open('<ol><li>Primeiro</li></ol>')
  const end = editor.state.selection.head
  editor.commands.setTextSelection(end - 4)
  press('Enter', { shiftKey: true })
  expect(preview()).toBeUndefined()
  expect(editor.state.selection.$head.parent.child(1).type.name).toBe('hardBreak')
  editor.commands.setTextSelection({ from: end - 1, to: end + 1 })
  press('Enter', { shiftKey: true })
  expect(preview()).toBeUndefined()
  const paragraph = editor.state.selection.$head.parent
  expect(paragraph.textBetween(0, paragraph.content.size, '', '\n')).toBe('Prim\nei\n')
  expect(markers()).toEqual(['1.', '42.'])
  roundTrip()
})

it('respeita uma personalização anterior da combinação de quebra simples', () => {
  open(undefined, { bold: 'Ctrl+Shift+Enter' })
  const doc = editor.state.doc
  press('Enter', { ctrlKey: true, shiftKey: true })
  expect(editor.isActive('bold')).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
})

it('Ctrl+Shift+Enter mantém a continuação no mesmo item até no fim do texto', () => {
  open()
  press('Enter', { ctrlKey: true, shiftKey: true })
  expect(preview()).toBeUndefined()
  editor.commands.insertContent('Detalhe')
  const paragraph = editor.state.selection.$head.parent
  expect(paragraph.textBetween(0, paragraph.content.size, '', '\n')).toBe('Pai\nDetalhe')
  expect(currentCell().firstChild!.childCount).toBe(1)
  expect(table().childCount).toBe(2)
  roundTrip()
})

it.each([
  ['Tab', 'Vizinha', 2],
  ['Enter', 'Abaixo', 2],
  ['Ctrl+Enter', '', 3],
] as const)('%s navega ou insere uma linha sem confirmar a sugestão', (key, text, rows) => {
  open('<ol><li>Pai</li></ol>')
  press('Enter', { shiftKey: true })
  expect(preview()?.pendingMarker).toBe('2.')
  if (key === 'Ctrl+Enter') press('Enter', { ctrlKey: true })
  else press(key)
  expect(preview()).toBeUndefined()
  expect(currentCell().textContent).toBe(text)
  expect(table().childCount).toBe(rows)
  expect(markers()).toEqual(['1.', '42.'])
  roundTrip()
})
