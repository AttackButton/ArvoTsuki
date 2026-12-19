import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { expect, it, vi } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { documentLinks } from '../src/editor/link-occurrences'
import { ListEditing } from '../src/editor/lists'
import { editPreviewLink, linkedPreview, restorePreviewLink } from '../src/editor/linked-media'
import { isBlockMedia } from '../src/editor/media-range-selection'
import { editorExtensions, sanitizeClipboardHTML } from '../src/editor/schema'
import { editorMatches, SearchHighlights, showSearchMatches } from '../src/editor/search'

const src = 'https://exemplo.org/guia?parte=2&tema=pt#inicio'
const name = 'Guia de ação & revisão <2>'
const card = '<figure data-notarium="website"><a href="https://exemplo.org/guia?parte=2&amp;tema=pt#inicio">Guia de ação &amp; revisão &lt;2&gt;</a></figure>'

it('preserva o link do cartão ao copiar, salvar e reabrir, sem carregar um navegador', async () => {
  const doc = parseDocument(card)
  expect(doc.firstChild?.toJSON()).toEqual({
    type: 'websiteCard', attrs: { src, name, halfSize: false, width: null, height: null, widthPercent: null },
  })
  expect(isBlockMedia(doc.firstChild)).toBe(true)
  const element = document.body.appendChild(document.createElement('div'))
  const openLink = vi.fn()
  const extensions = editorExtensions(undefined, undefined, undefined, undefined, undefined, undefined, undefined, { openLink })
  const editor = new Editor({ element, extensions, content: doc.toJSON() })
  try {
    await Promise.resolve()
    expect(editor.view.dom.querySelector('iframe,webview')).toBeNull()
    editor.commands.setContent(sanitizeClipboardHTML(editor.getHTML()))
    await Promise.resolve()
    expect(editor.view.dom.querySelector('iframe,webview')).toBeNull()
    expect(openLink).not.toHaveBeenCalled()
    const markdown = serializeMarkdown(editor.state.doc)
    expect(markdown).toBe(card + '\n')
    expect(parseDocument(markdown).eq(doc)).toBe(true)
  } finally { editor.destroy(); element.remove() }
})

it.each([
  ['website', 'https://exemplo.org/'],
  ['document', 'https://exemplo.org/arquivo.PDF?edicao=1'],
  ['document', '../assets/11111111-1111-1111-1111-111111111111.pdf'],
])('guarda a meia largura só no cartão escolhido, inclusive após copiar e colar %s %s', (kind, src) => {
  const full = '<figure data-notarium="' + kind + '"><a href="' + src + '">Estudo</a></figure>'
  const half = full.replace('><a', ' data-half-size="true"><a')
  const source = full + '\n\n' + half + '\n'
  const editor = new Editor({ extensions: editorExtensions(), content: parseDocument(source).toJSON() })
  try {
    expect(editor.state.doc.child(0).attrs.halfSize).toBe(false)
    expect(editor.state.doc.child(1).attrs.halfSize).toBe(true)
    editor.commands.setContent(sanitizeClipboardHTML(editor.getHTML()))
    expect(serializeMarkdown(editor.state.doc)).toBe(source)
    editor.view.dispatch(editor.state.tr.setNodeAttribute(editor.state.doc.child(0).nodeSize, 'halfSize', false))
    expect(serializeMarkdown(editor.state.doc)).toBe(full + '\n\n' + full + '\n')
  } finally { editor.destroy() }
})

it('preserva como fonte a meia largura inválida ou incompatível com o documento', () => {
  for (const source of [card.replace('><a', ' data-half-size="50%"><a'),
    '<figure data-notarium="document" data-half-size="true"><a href="https://exemplo.org/a.txt">Texto</a></figure>']) {
    const doc = parseDocument(source)
    expect(doc.firstChild?.type.name).toBe('rawMarkdown')
    expect(serializeMarkdown(doc)).toBe(source + '\n')
    expect(sanitizeClipboardHTML(source)).not.toContain('data-half-size')
  }
})

it('preserva cartões em tabelas e listas e encontra cada link uma vez pelo rótulo', () => {
  const doc = parseDocument('<table><tr><td>' + card + '</td></tr></table>\n\n- Tema\n\n  ' + card)
  const links = documentLinks(doc)
  expect(links.map(link => [link.href, link.label])).toEqual([[src, name], [src, name]])
  expect(parseDocument(serializeMarkdown(doc)).eq(doc)).toBe(true)
  const editor = new Editor({ extensions: [...editorExtensions(), SearchHighlights], content: doc.toJSON() })
  try {
    const hits = editorMatches(editor.state.doc, 'ACAO')
    expect(hits.map(hit => hit.from)).toEqual(links.map(link => link.from))
    showSearchMatches(editor, hits, 1)
    expect(editor.state.selection).toBeInstanceOf(NodeSelection)
    expect(editor.state.selection.from).toBe(links[1].from)
  } finally { editor.destroy() }
})

it.each([
  ['Guia de leitura', 'Guia de leitura'],
  ['www.exemplo.org', src],
  ['https://www.exemplo.org/', src],
])('atualiza só o cartão escolhido e mantém o título personalizado ou acompanha a URL de %s', (label, expected) => {
  const figure = '<figure data-notarium="website" data-width="480" data-height="320"><a href="https://www.exemplo.org">' + label + '</a></figure>'
  const doc = parseDocument(figure + '\n\n' + figure)
  const editor = new Editor({ extensions: editorExtensions(), content: doc.toJSON() })
  try {
    const before = editor.state.doc
    const card = { node: before.child(1), pos: before.child(0).nodeSize }
    expect(editPreviewLink(editor.view, card, 'https://user:password@exemplo.org/')).toMatch(/HTTP/)
    expect(editor.state.doc).toBe(before)
    expect(editPreviewLink(editor.view, card, src)).toBeUndefined()
    const updated = editor.state.doc
    expect(updated.child(0)).toBe(before.child(0))
    expect(updated.child(1).attrs).toMatchObject({ src, name: expected, width: 480, height: 320 })
    expect(parseDocument(serializeMarkdown(updated)).toJSON()).toEqual(updated.toJSON())
    expect(editPreviewLink(editor.view, card, 'https://exemplo.org/outro')).toMatch(/cartão mudou/)
    expect(editor.state.doc).toBe(updated)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.eq(before)).toBe(true)
  } finally { editor.destroy() }
})

it('mantém HTML incompatível como fonte recuperável e rejeita destinos inválidos no cartão', () => {
  const invalid = ['javascript:alert(1)', 'file:///tmp/a', 'data:text/plain,oi', '../assets/a.pdf', 'https://a:b@exemplo.org/']
  for (const url of invalid) {
    const html = '<figure data-notarium="website"><a href="' + url + '">Texto</a></figure>'
    expect(sanitizeClipboardHTML(html)).not.toContain('data-notarium="website"')
    expect(() => serializeMarkdown({ type: 'doc', content: [{ type: 'websiteCard', attrs: { src: url, name } }] })).toThrow()
    expect(parseDocument(html).firstChild?.toJSON()).toEqual({ type: 'rawMarkdown', attrs: { source: html } })
  }
  for (const source of [card.replace('<a ', '<a onclick="alert(1)" '), card.replace('Guia', '<strong>Guia</strong>'),
    card.replace('</figure>', '<iframe src="https://exemplo.org/"></iframe></figure>')]) {
    const doc = parseDocument(source)
    expect(doc.firstChild?.type.name).toBe('rawMarkdown')
    expect(serializeMarkdown(doc)).toBe(source + '\n')
    expect(sanitizeClipboardHTML(source)).not.toMatch(/iframe|onclick/)
  }
})

it.each(['Antes [Guia](https://exemplo.org/) depois', '- [Guia](https://exemplo.org/)\n- Segundo'])(
  'converte o link sem perder o texto ou os marcadores e desfaz a edição do destino em %s', markdown => {
    const doc = parseDocument(markdown)
    const editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: doc.toJSON() })
    try {
      const link = documentLinks(editor.state.doc)[0]
      const preview = linkedPreview(editor.state, link.from + 1, link.href)
      expect(preview).toBeTruthy()
      preview!.convert(editor.view)
      const converted = editor.state.doc
      const { from: pos } = documentLinks(converted)[0]
      const node = converted.nodeAt(pos)!
      expect(node.type.name).toBe('websiteCard')
      expect(node.attrs.name).toBe('Guia')
      expect(parseDocument(serializeMarkdown(converted)).toJSON()).toEqual(converted.toJSON())
      expect(converted.textContent).toContain(markdown.startsWith('-') ? 'Segundo' : 'Antes  depois')
      expect(editPreviewLink(editor.view, { pos, node }, 'file:///tmp/teste', 'Guia')).toMatch(/HTTP/)
      expect(editor.state.doc).toBe(converted)
      expect(editPreviewLink(editor.view, { pos, node }, src, name)).toBeUndefined()
      expect(documentLinks(editor.state.doc)[0]).toMatchObject({ href: src, label: name })
      expect(editor.commands.undo()).toBe(true)
      expect(editor.state.doc.eq(converted)).toBe(true)
      restorePreviewLink(editor.view, pos, editor.state.doc.nodeAt(pos)!)
      expect(documentLinks(editor.state.doc)[0]).toMatchObject({ href: link.href, label: 'Guia' })
      if (markdown.startsWith('-')) expect(editor.getJSON()).toEqual(doc.toJSON())
    } finally { editor.destroy() }
  })
