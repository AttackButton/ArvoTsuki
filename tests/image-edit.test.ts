import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { parseDocument, parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { applyImageEdit, assertImageEditable } from '../src/editor/image-edit'
import { editorExtensions } from '../src/editor/schema'

const src = '../assets/11111111-1111-1111-1111-111111111111.webp'
const documentId = '22222222-2222-2222-2222-222222222222'
const image = { src: '../assets/33333333-3333-3333-3333-333333333333.png', alt: 'arquivo.png' }
const sourceUrl = 'https://example.org/origem.webp'
const editors: Editor[] = []
afterEach(() => { for (const editor of editors.splice(0)) editor.destroy() })

function open(markdown: string) {
  const editor = new Editor({ extensions: editorExtensions(), content: parseMarkdown(markdown) })
  editors.push(editor)
  const item = { node: editor.state.doc.nodeAt(1)!, pos: 1 }
  expect(item.node.type.name).toBe('image')
  return { editor, item }
}

it.each(['width="180"', 'height="95"', 'data-width-percent="70"'])(
  'substitui só a ocorrência editada, preserva %s e separa o anexo ao desfazer e refazer', size => {
    const tag = '<img src="' + src + '" alt="Mapa" title="Litoral" ' + size +
      ' data-document-id="' + documentId + '" data-playback-mode="click" data-source-url="' + sourceUrl + '">'
    const { editor, item } = open(tag + '\n\n' + tag)
    const before = editor.state.doc
    applyImageEdit(editor.view, item, image, 'replace')
    const { doc, selection } = editor.state
    expect(selection).toBeInstanceOf(NodeSelection)
    expect(selection.from).toBe(1)
    expect(doc.nodeAt(1)?.attrs).toEqual({ ...item.node.attrs, src: image.src, playbackMode: null, documentId: null })
    expect(doc.lastChild).toBe(before.lastChild)
    expect(parseDocument(serializeMarkdown(doc), editor.schema).eq(doc)).toBe(true)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(before)).toBe(true)
    expect(editor.commands.redo()).toBe(true)
    expect(editor.state.doc.eq(doc)).toBe(true)
  })

it('insere a versão editada depois da imagem, com o link e a origem web, sem substituir a seleção', () => {
  const { editor, item } = open('[![Mapa](' + sourceUrl + ')](https://example.org/destino) Legenda')
  editor.commands.setTextSelection({ from: 3, to: 9 })
  const before = editor.state.doc
  applyImageEdit(editor.view, item, image, 'copy')
  const { doc, selection } = editor.state
  expect(doc.nodeAt(1)).toBe(item.node)
  expect(doc.nodeAt(2)?.attrs).toMatchObject({ src: image.src, sourceUrl, alt: 'Mapa' })
  expect(doc.nodeAt(2)?.marks).toEqual(item.node.marks)
  expect(doc.nodeAt(2)?.marks[0].attrs.href).toBe('https://example.org/destino')
  expect(doc.textContent).toBe(before.textContent)
  expect(selection).toBeInstanceOf(NodeSelection)
  expect(selection.from).toBe(2)
  expect(parseDocument(serializeMarkdown(doc), editor.schema).eq(doc)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('recusa um destino movido, uma imagem alterada e uma nota protegida ou fechada', () => {
  const { editor, item } = open('![Mapa](' + src + ')')
  const { view } = editor
  editor.setEditable(false)
  expect(() => assertImageEditable(view, item)).toThrow(/mudou/)
  editor.setEditable(true)
  expect(() => assertImageEditable(view, { ...item, pos: 999 })).toThrow(/mudou/)
  expect(() => applyImageEdit(view, item, { src: sourceUrl, alt: '' }, 'copy')).toThrow(/biblioteca/)
  view.dispatch(view.state.tr.setNodeAttribute(1, 'alt', 'Outro mapa'))
  const before = view.state.doc
  expect(() => applyImageEdit(view, item, image, 'replace')).toThrow(/mudou/)
  expect(view.state.doc).toBe(before)
  editor.destroy()
  expect(() => assertImageEditable(view, item)).toThrow(/mudou/)
})

it('preserva a identidade de uma cópia se o armazenamento devolver os mesmos bytes', () => {
  const { editor, item } = open('<img src="' + src + '" alt="Mapa" data-document-id="' + documentId + '">')
  applyImageEdit(editor.view, item, { src, alt: '' }, 'replace')
  expect(editor.state.doc.nodeAt(1)).toBe(item.node)
  expect(editor.can().undo()).toBe(false)
})
