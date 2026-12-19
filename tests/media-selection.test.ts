import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown } from '../src/editor/codec'
import { DisjointTextSelection } from '../src/editor/disjoint-text-selection'
import { ListEditing } from '../src/editor/lists'
import { selectedMedia } from '../src/editor/media-actions'
import { MediaRangeSelection, toggleMediaSelection } from '../src/editor/media-range-selection'
import { editorExtensions } from '../src/editor/schema'
import { EditorShortcuts, runEditorAction } from '../src/editor/shortcuts'

let editor: Editor
afterEach(() => editor?.destroy())

const movie = '<figure data-notarium="media"><a href="https://example.org/a.mp4">Filme</a></figure>'
const image = '![Foto](../assets/11111111-1111-1111-1111-111111111111.png)'

function open(...blocks: string[]) {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing, EditorShortcuts],
    content: parseMarkdown(blocks.join('\n\n')), editorProps: { handleScrollToSelection: () => true } })
  const positions: number[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'image' || node.type.name === 'mediaFile') positions.push(pos)
  })
  return positions
}
const picked = () => selectedMedia(editor.state).map(item => item.pos)

function click(pos: number, modifiers: MouseEventInit) {
  const dom = editor.view.nodeDOM(pos)!
  for (const type of ['mousedown', 'mouseup', 'click']) {
    dom.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1, ...modifiers }))
  }
}

it('alterna ocorrências contíguas, preserva o texto dos dois lados e desfaz a remoção só das selecionadas', () => {
  const [first, a, b, last] = open('Antes ' + image, movie, movie, image + ' Depois')
  const { doc, tr } = editor.state
  editor.view.dispatch(tr.setSelection(MediaRangeSelection.create(doc, first, last + 1)))
  click(a, { ctrlKey: true })
  expect(picked()).toEqual([first, b, last])
  expect(editor.state.selection.getBookmark().resolve(doc).eq(editor.state.selection)).toBe(true)
  expect(editor.commands.deleteSelection()).toBe(true)
  expect(editor.state.doc.textContent).toBe('Antes  Depois')
  expect(editor.view.dom.querySelectorAll('figure')).toHaveLength(1)
  expect(editor.view.dom.querySelectorAll('img')).toHaveLength(0)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(picked()).toEqual([first, b, last])
})

it('Shift estende a faixa ativa depois de Ctrl ou Cmd sem perder os outros objetos', () => {
  const [first, skipped, video, end] = open('Antes', image, image, movie, 'Texto', image, 'Depois')
  click(first, { ctrlKey: true })
  click(video, { metaKey: true })
  expect(editor.state.selection).toBeInstanceOf(DisjointTextSelection)
  click(end, { shiftKey: true })
  expect(picked()).toEqual([first, video, end])
  expect(editor.view.dom.querySelectorAll('.media-range-selected')).toHaveLength(3)
  expect(picked()).not.toContain(skipped)
  expect(editor.can().undo()).toBe(false)
})

it('a última remoção por Ctrl não seleciona outro cartão em uma nota sem parágrafos', () => {
  const [first] = open(movie, movie)
  const node = NodeSelection.create(editor.state.doc, first)
  const cleared = toggleMediaSelection(node, [{ from: node.from, to: node.to, wholeBlock: true }])
  editor.view.dispatch(editor.state.tr.setSelection(cleared))
  expect(picked()).toEqual([])
  expect(cleared.empty).toBe(true)
})

it('recuar um vídeo e uma imagem escolhidos com Ctrl preserva o texto intercalado e os contornos', () => {
  const [video, photo] = open('Antes', movie, 'Entre', image, 'Depois')
  const doc = editor.state.doc
  click(video, { ctrlKey: true })
  click(photo, { ctrlKey: true })
  runEditorAction(editor, 'indent')
  const rows = editor.state.doc.content.content
  expect(rows.map(node => node.type.name)).toEqual(['paragraph', 'unmarkedItem', 'paragraph', 'paragraph', 'paragraph'])
  expect(rows.map(node => node.attrs.indent ?? node.attrs.itemIndent)).toEqual([0, 1, 0, 1, 0])
  expect(picked()).toHaveLength(2)
  expect(editor.view.dom.querySelectorAll('.media-range-selected')).toHaveLength(2)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(picked()).toEqual([video, photo])
})
