import { Editor } from '@tiptap/core'
import { expect, it, vi } from 'vitest'
import { parseDocument, parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { setInlineTagCatalog } from '../src/editor/inline-tag'
import { markdownMediaInput } from '../src/editor/markdown-media-paste'
import { transformPaste } from '../src/editor/paste-options'
import { defaultPasteOptions } from '../src/editor/paste-settings'
import { editorExtensions, safeLink, sanitizeClipboardHTML } from '../src/editor/schema'
import type { Tag } from '../src/shared/tags'

const id = '1648bcfe-0252-45d7-ad8a-ff3856b469b4'
const path = 'Estudos/Direito Civil'
const url = 'folio-local://tag/' + id
const link = '[#' + path + '](' + url + ')'
const html = '<span data-notarium-tag="' + id + '">#' + path + '</span>'
const tag = { type: 'inlineTag', attrs: { id, path } }

it('grava e reabre a tag como unidade, inclusive em listas e células GFM', () => {
  const doc = parseDocument('Leia **' + link + '**.\n\n- ' + link + '\n\n| Tema |\n| - |\n| ' + link + ' |')
  let count = 0
  doc.descendants(node => {
    if (node.type.name !== 'inlineTag') return
    expect(node.isAtom && node.isInline).toBe(true)
    expect(node.nodeSize).toBe(1)
    expect(node.attrs).toEqual(tag.attrs)
    count++
  })
  expect(count).toBe(3)
  const source = serializeMarkdown(doc)
  expect(source.split(link)).toHaveLength(4)
  expect(parseDocument(source).eq(doc)).toBe(true)
  expect(serializeMarkdown(parseDocument('Veja ' + html))).toBe('Veja ' + link + '\n')
  expect(safeLink(url)).toBe(false)
})

it('conserva etiquetas com caracteres especiais em Markdown e HTML rico, sem injetar elementos', () => {
  const special = 'Área/[A] & *B* "C" <img src=x>'
  for (const indent of [0, 2]) {
    const doc = { type: 'doc', content: [{ type: 'paragraph', attrs: { indent },
      content: [{ type: 'inlineTag', attrs: { id, path: special } }] }] }
    const source = serializeMarkdown(doc)
    if (indent) expect(source).toContain('<span data-notarium-tag="' + id + '">#Área/[A] &amp; *B* &quot;C&quot; &lt;img src=x&gt;</span>')
    else expect(source).toContain('\\<img src=x>')
    const reopened = parseDocument(source)
    expect(reopened.firstChild!.firstChild!.attrs).toEqual({ id, path: special })
    expect(serializeMarkdown(reopened)).toBe(source)
  }
  for (const mark of [{ type: 'code' }, { type: 'link', attrs: { href: 'https://example.org' } }]) {
    const source = serializeMarkdown({ type: 'doc', content: [{ type: 'paragraph', content: [{ ...tag, marks: [mark] }] }] })
    expect(parseMarkdown(source).content![0].content![0]).toMatchObject({ ...tag, marks: [mark] })
  }
})

it('preserva marcações inválidas como fonte recuperável e deixa exemplos em código intactos', () => {
  for (const source of [
    link.replace(id, 'x'), link.replace(id, id + '?x'), link.replace('Estudos/', 'Estudos//'),
    link.replace('#', ''), link.replace('#', '##'), link.replace(path, '1/2/3/4/5/6/7'),
    link.replace(path, '**marcada**'), link.replace(')', ' "título")'),
    html.replace(id, 'x'), html.replace('span ', 'span onclick="x" '),
    '<p>' + html.replace(path, '<i>Outro</i>') + '</p>',
  ]) {
    const doc = parseDocument(source)
    expect(doc.firstChild?.type.name).toBe('rawMarkdown')
    expect(serializeMarkdown(doc).trimEnd()).toBe(source)
  }
  const code = parseDocument('#Estudos/Direito\n\n`' + link + '`\n\n```md\n' + link + '\n```')
  code.descendants(node => { expect(node.type.name).not.toBe('inlineTag') })
  for (const attrs of [{ id: 'x', path }, { id, path: '/Fila' }, { id, path: 42 }])
    expect(() => serializeMarkdown({ type: 'doc', content: [{ type: 'paragraph', content: [{ ...tag, attrs }] }] })).toThrow()
})

it('atualiza o caminho e a cor pelas identidades anteriores sem modificar a nota ou o histórico', async () => {
  const editor = new Editor({ extensions: editorExtensions(), content: parseMarkdown(link) })
  try {
    const before = editor.state
    const dom = editor.view.dom.querySelector<HTMLElement>('span.inline-tag[data-notarium-tag="' + id + '"]')!
    expect(dom.textContent).toBe('#' + path)
    const root: Tag = { id: crypto.randomUUID(), name: 'Aulas', parentId: null, color: '#8833aa', pageIds: [] }
    const merged: Tag = { ...root, id: crypto.randomUUID(), parentId: root.id, aliases: [id], name: 'Revisão' }
    setInlineTagCatalog(editor, [root, merged])
    expect(dom.textContent).toBe('#Aulas/Revisão')
    expect(dom.dataset.missing).toBeUndefined()
    expect(dom.style.getPropertyValue('--tag-color')).toBe('#8833aa')
    setInlineTagCatalog(editor, [root, { ...merged, name: '<img src=x>', color: '#34458a' }])
    expect(dom.textContent).toBe('#Aulas/<img src=x>')
    expect(dom.querySelector('img')).toBeNull()
    expect(dom.style.getPropertyValue('--tag-color')).toBe('#34458a')
    setInlineTagCatalog(editor, [])
    expect(dom.textContent).toBe('#' + path)
    expect(dom.dataset.missing).toBe('true')
    expect(dom.style.getPropertyValue('--tag-color')).toBe('')
    await Promise.resolve()
    expect(editor.state).toBe(before)
    expect(editor.can().undo()).toBe(false)
    expect(serializeMarkdown(editor.state.doc)).toBe(link + '\n')
  } finally { editor.destroy() }
})

it('copia a referência pelo HTML interno e converte apenas o rótulo na colagem de texto simples', () => {
  const editor = new Editor({ extensions: editorExtensions(), content: parseMarkdown(link) })
  const target = new Editor({ extensions: editorExtensions() })
  try {
    setInlineTagCatalog(editor, [{ id, name: 'Novo', color: '#8833aa', pageIds: [], parentId: null }])
    editor.commands.setTextSelection({ from: 1, to: 2 })
    const copy = editor.view.serializeForClipboard(editor.state.selection.content())
    expect(copy.dom.querySelector('span')?.getAttribute('data-notarium-tag')).toBe(id)
    expect(copy.text).toBe('#' + path)
    target.view.pasteHTML(copy.dom.innerHTML, new Event('paste') as ClipboardEvent)
    expect(target.getJSON()).toEqual(editor.getJSON())
    const plain = transformPaste(copy.slice, { ...defaultPasteOptions, textOnly: true }, target.state)
    expect(plain.content.textBetween(0, plain.content.size)).toBe('#' + path)
    for (const source of [html.replace(id, 'x'), html.replace('#', ''), html.replace('Estudos', '<i>X</i>')])
      expect(sanitizeClipboardHTML(source)).not.toContain('data-notarium-tag')
  } finally {
    editor.destroy()
    target.destroy()
  }
})

it.each([link, html])('reconhece a tag ao colar a fonte %s sem abrir um destino externo', async source => {
  const importImage = vi.fn(), notify = vi.fn()
  const paste = markdownMediaInput(source, { importImage, notify,
    preferences: () => ({ pasteYoutubeCards: true, includeImageSourceLink: false }) })
  const slice = await paste!(parseDocument('').resolve(1))
  expect(slice!.content.firstChild?.firstChild?.toJSON()).toEqual(tag)
  expect(importImage).not.toHaveBeenCalled()
  expect(notify).not.toHaveBeenCalled()
})
