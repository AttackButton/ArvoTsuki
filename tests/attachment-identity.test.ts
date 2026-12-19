import { Editor } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import { attachmentId } from '../src/shared/attachment-identity'
import { editorExtensions, sanitizeClipboardHTML } from '../src/editor/schema'
import { parseDocument, parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { createMediaTransfer } from '../src/editor/media-transfer'
import { commitObjectSize } from '../src/editor/object-size'

const original = '11111111-1111-1111-1111-111111111111'
const copy = 'b2b2b2b2-2222-2222-2222-222222222222'
const prefix = '../assets/' + original + '.'
const editors: Editor[] = []
afterEach(() => { for (const editor of editors.splice(0)) editor.destroy() })

function open(markdown: string) {
  const importImage = vi.fn(), importMedia = vi.fn()
  const media = createMediaTransfer({ importImage, importMedia, notify: vi.fn(),
    preferences: () => ({ includeImageSourceLink: false }) })
  const editor = new Editor({ extensions: [...editorExtensions(), media.extension], content: parseMarkdown(markdown) })
  editors.push(editor)
  return { editor, media, importImage, importMedia }
}

it('mantém o UUID implícito dos anexos antigos e valida o identificador de cada cópia', () => {
  for (const ext of ['png', 'svg', 'jpg', 'pdf', 'md', 'markdown', 'txt', 'mp3', 'mp4', 'mkv', 'm4a', 'webm']) {
    expect(attachmentId(prefix + ext)).toBe(original)
    expect(attachmentId(prefix + ext, null)).toBe(original)
    expect(attachmentId(prefix + ext, copy.toUpperCase())).toBe(copy)
    expect(attachmentId(prefix + ext, '')).toBeUndefined()
    expect(attachmentId(prefix + ext, '../' + copy)).toBeUndefined()
  }
  for (const src of ['https://example.org/a.pdf', prefix + 'zip', '../assets/x.png', '../' + prefix + 'pdf'])
    expect(attachmentId(src, copy)).toBeUndefined()
  const old = '![Mapa](' + prefix + 'png)\n\n<figure data-notarium="document"><a href="' + prefix + 'pdf">Guia</a></figure>\n'
  expect(serializeMarkdown(parseMarkdown(old))).toBe(old)
})

it.each([
  '<img src="' + prefix + 'png" alt="Mapa" data-document-id="' + copy + '">',
  '<figure data-notarium="document" data-document-id="' + copy + '"><a href="' + prefix + 'pdf">Guia</a></figure>',
  '<figure data-notarium="media" data-document-id="' + copy + '"><a href="' + prefix + 'mp4">Aula</a></figure>',
  '<figure data-notarium="media" data-document-id="' + copy + '"><a href="' + prefix + 'mp3">Áudio</a></figure>',
])('a colagem da referência preserva a cópia, sem nova importação de %s', async source => {
  const { editor } = open(source)
  const { editor: target, media, importImage, importMedia } = open('')
  const doc = editor.state.doc
  const markdown = serializeMarkdown(doc)
  expect(markdown).toContain('data-document-id="' + copy + '"')
  expect(parseDocument(markdown, editor.schema).eq(doc)).toBe(true)
  const html = editor.view.serializeForClipboard(doc.slice(0, doc.content.size)).dom.innerHTML
  for (const [mime, data] of [['text/html', html], ['text/markdown', markdown]]) {
    target.commands.clearContent()
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: { types: [mime], getData: (type: string) => type === mime ? data : '', files: [] },
    })
    target.view.dom.dispatchEvent(event)
    await media.flush()
    expect(serializeMarkdown(target.state.doc), mime).toBe(markdown)
  }
  expect(importImage).not.toHaveBeenCalled()
  expect(importMedia).not.toHaveBeenCalled()
})

it('duas ocorrências da mesma cópia de imagem mantêm dimensões distintas ao reabrir e desfazer', () => {
  const image = '<img src="' + prefix + 'png" alt="Mapa" width="170" data-document-id="' + copy + '">'
  const { editor } = open(image + '\n\n' + image)
  const { doc } = editor.state
  commitObjectSize(editor.view, 1, doc.nodeAt(1)!, { widthPercent: 60 })
  const saved = parseDocument(serializeMarkdown(editor.state.doc), editor.schema)
  expect(saved.firstChild!.firstChild!.attrs).toMatchObject({ src: prefix + 'png', documentId: copy, widthPercent: 60, width: null })
  expect(saved.lastChild!.firstChild!.attrs).toMatchObject({ src: prefix + 'png', documentId: copy, width: 170, widthPercent: null })
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
})

it('a imagem selecionada mantém a referência mesmo quando há também um bitmap na área de transferência', async () => {
  const { editor } = open('![Mapa](' + prefix + 'png)')
  const { editor: target, importImage, media } = open('')
  editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'documentId', copy))
  expect(editor.view.dom.querySelector('img[data-page-image]')?.getAttribute('data-document-id'), editor.view.dom.innerHTML).toBe(copy)
  editor.commands.setNodeSelection(1)
  const html = editor.view.serializeForClipboard(editor.state.selection.content()).dom.innerHTML
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: {
    types: ['text/html', 'image/png'], getData: (type: string) => type === 'text/html' ? html : '',
    files: [new File(['bytes'], 'image.png', { type: 'image/png' })],
  } })
  target.view.dom.dispatchEvent(event)
  await media.flush()
  expect(importImage).not.toHaveBeenCalled()
  expect(target.state.doc.nodeAt(1)?.attrs).toMatchObject({ src: prefix + 'png', documentId: copy })
})

it('protege o Markdown original e descarta identificadores inválidos ou remotos da área de transferência', () => {
  for (const html of [
    '<img src="' + prefix + 'png" data-document-id="x">',
    '<img src="https://example.org/a.png" data-document-id="' + copy + '">',
    '<figure data-notarium="document" data-document-id=""><a href="' + prefix + 'pdf">Guia</a></figure>',
    '<figure data-notarium="media" data-document-id="' + copy + '"><a href="https://example.org/a.mp4">Aula</a></figure>',
  ]) {
    expect(parseMarkdown(html).content?.[0]).toMatchObject({ type: 'rawMarkdown', attrs: { source: html } })
    expect(sanitizeClipboardHTML(html)).not.toContain('data-document-id')
  }
})
