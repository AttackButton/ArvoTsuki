import { Editor } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import { ListEditing } from '../src/editor/lists'
import { changeNoteMedia, selectedMedia } from '../src/editor/media-actions'
import { createMediaTransfer } from '../src/editor/media-transfer'
import { noteLinkFromTarget, noteLinkProps } from '../src/editor/note-links'
import { editorExtensions } from '../src/editor/schema'
import { canSelect, focusSelection } from '../src/editor/selection-focus'
import { pickAxis } from '../src/editor/table-ranges'
import { tableExpandAt } from '../src/editor/table-expand'

let editor: Editor
afterEach(() => editor.destroy())

it('desativa os dois tipos de tarefa sem recriar o texto, mudar a seleção ou acrescentar histórico', async () => {
  editor = new Editor({
    extensions: [...editorExtensions(), ListEditing],
    content: '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>Ler</p></li></ul>' +
      '<ol><li data-task-checked="false"><p>Revisar</p></li></ol>',
  })
  document.body.append(editor.view.dom)
  editor.commands.setTextSelection({ from: 3, to: 6 })
  const { doc, selection } = editor.state
  const tasks = () => [...editor.view.dom.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
  const original = tasks()
  expect(original.map(task => task.checked)).toEqual([true, false])
  editor.setEditable(false, false)
  expect(tasks().map(task => task.disabled)).toEqual([true, true])
  editor.createNodeViews()
  expect(tasks().map(task => task.disabled)).toEqual([true, true])
  for (const task of tasks()) task.click()
  await Promise.resolve()
  expect(tasks().map(task => task.checked)).toEqual([true, false])
  editor.setEditable(true, false)
  await Promise.resolve()
  expect(tasks().map(task => task.disabled)).toEqual([false, false])
  expect(editor.state.doc).toBe(doc)
  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(editor.can().undo()).toBe(false)
  tasks()[1].click()
  expect(editor.state.doc.lastChild!.firstChild!.attrs.taskChecked).toBe(true)
})

it('a seleção da nota volta ao DOM depois de uma busca e permite copiar pelo teclado', () => {
  editor = new Editor({
    extensions: editorExtensions(), content: '<p>Texto de referência</p>', editable: false,
    editorProps: { attributes: { tabindex: '0', 'aria-readonly': 'true' } },
  })
  const { view } = editor
  document.body.append(view.dom)
  document.getSelection()?.removeAllRanges()
  editor.commands.setTextSelection({ from: 1, to: 6 })
  focusSelection(view)
  expect(document.activeElement).toBe(view.dom)
  expect(document.getSelection()?.toString()).toBe('Texto')
})

it('mantém a seleção e cópia de colunas, com as ações de expansão bloqueadas', () => {
  editor = new Editor({
    extensions: editorExtensions(), editable: false,
    content: '<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>',
    editorProps: { attributes: { tabindex: '0', 'aria-readonly': 'true' } },
  })
  const { view } = editor
  document.body.append(view.dom)
  const { doc } = view.state
  expect(canSelect(view)).toBe(true)
  const add = view.dom.querySelector<HTMLButtonElement>('.table-expand-column')!
  expect(tableExpandAt(add)).toBeUndefined()
  add.click()
  pickAxis(view, { tablePos: 0, row: 0, column: 1 }, 'column', [1])
  const copy = new Event('copy', { bubbles: true, cancelable: true })
  const setData = vi.fn()
  Object.defineProperty(copy, 'clipboardData', { value: { setData } })
  view.dom.dispatchEvent(copy)
  expect(setData).toHaveBeenCalledWith('text/plain', 'B\nD')
  expect(view.state.doc).toBe(doc)
})

it('segue o destino do texto formatado em leitura e respeita os controles de prévias internas', () => {
  const href = 'https://example.org/artigo'
  const open = vi.fn()
  const props = noteLinkProps(open, () => true)
  editor = new Editor({
    extensions: editorExtensions(), editable: false, editorProps: props,
    content: '<p><a href="' + href + '"><strong>Artigo</strong></a></p>',
  })
  const view = editor.view
  const label = view.dom.querySelector('strong')!
  expect(noteLinkFromTarget(label)).toBe(href)
  const event = new MouseEvent('mousedown', { cancelable: true })
  Object.defineProperty(event, 'target', { value: label })
  props.handleDOMEvents!.mousedown!(view, event)
  expect(props.handleClick!(view, 1, event)).toBe(true)
  expect(open).toHaveBeenCalledWith(href, 1)
  label.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, cancelable: true }))
  expect(open).toHaveBeenCalledTimes(1)
  view.dom.querySelector('a')!.click()
  expect(open).toHaveBeenCalledTimes(2)
  expect(open).toHaveBeenLastCalledWith(href, 1)
  const preview = view.dom.appendChild(document.createElement('figure'))
  preview.setAttribute('contenteditable', 'false')
  const link = preview.appendChild(document.createElement('a'))
  link.href = href
  expect(noteLinkFromTarget(link)).toBeNull()
})

it('permite selecionar mídia para copiar sem remover, arrastar, colar ou iniciar importações', async () => {
  const importImage = vi.fn()
  const media = createMediaTransfer({
    importImage, notify: vi.fn(), preferences: () => ({ includeImageSourceLink: false }),
  })
  editor = new Editor({
    extensions: [...editorExtensions(), media.extension], editable: false,
    content: '<p>A<img src="../assets/11111111-1111-1111-1111-111111111111.png" alt="Foto">B</p>',
    editorProps: { handleScrollToSelection: () => true },
  })
  const { view } = editor
  const image = view.dom.querySelector('img')!
  const { doc } = view.state
  changeNoteMedia(view, image, 'select')
  expect(selectedMedia(view.state)).toHaveLength(1)
  changeNoteMedia(view, image, 'remove')
  const file = new File(['imagem'], 'imagem.png', { type: 'image/png' })
  const data = { types: ['Files'], files: [file], getData: () => '' }
  for (const type of ['dragstart', 'drop', 'paste']) {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, type === 'paste' ? 'clipboardData' : 'dataTransfer', { value: data })
    image.dispatchEvent(event)
    if (type !== 'paste') expect(event.defaultPrevented).toBe(true)
  }
  const pick = vi.fn()
  await expect(media.insertFiles(view, pick)).rejects.toThrow('editável')
  await media.flush()
  expect(pick).not.toHaveBeenCalled()
  expect(importImage).not.toHaveBeenCalled()
  expect(view.state.doc).toBe(doc)
})
