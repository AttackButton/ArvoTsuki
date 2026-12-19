import { Editor } from '@tiptap/core'
import { afterEach, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { PlainWebLinks, plainLinkAt } from '../src/editor/plain-web-links'
import { applyNoteLink, noteLinkAtSelection } from '../src/editor/note-links'
import { showLinkedMedia } from '../src/editor/linked-media'
import { ListEditing } from '../src/editor/lists'
import { editorExtensions, safeLink, sanitizeClipboardHTML } from '../src/editor/schema'
import { findTextLinks } from '../src/shared/web-links'

let editor: Editor
afterEach(() => editor?.destroy())

const internal = 'folio-local://note/1648bcfe-0252-45d7-ad8a-ff3856b469b4'

it.each([
  'https://64.media.tumblr.com/amostra/tutorial.gifv',
  'https://cdn.example/imagem?format=webp',
  'https://cdn.example/foto.jpeg',
  'https://cdn.example/teste.png',
])('converte um endereço antigo somente pela ação do menu e permite desfazer (%s)', src => {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing, PlainWebLinks], content: '<p>' + src + '</p>' })
  const before = editor.state.doc
  const href = noteLinkAtSelection(editor.state)!
  expect(href).toBe(src)
  expect(showLinkedMedia(editor.state, 2, href)).toBe(true)
  expect(editor.state.doc).toBe(before)
  expect(editor.can().undo()).toBe(false)
  expect(showLinkedMedia(editor.state, 2, href, editor.view.dispatch)).toBe(true)
  const converted = editor.state.doc
  expect(converted.firstChild?.firstChild?.type.name).toBe('image')
  expect(converted.firstChild?.firstChild?.attrs.src).toBe(src)
  expect(parseMarkdown(serializeMarkdown(converted))).toEqual(editor.getJSON())
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.doc.eq(converted)).toBe(true)
})

it('preserva rótulo, título e alinhamento ao converter um link nomeado de imagem', () => {
  const src = 'https://cdn.example/mapa.gif'
  editor = new Editor({ extensions: editorExtensions(),
    content: '<p style="text-align:center"><a href="' + src + '" title="Detalhamento">Mapa do parque</a></p>' })
  expect(showLinkedMedia(editor.state, 1, src, editor.view.dispatch)).toBe(true)
  const line = editor.state.doc.firstChild!
  expect(line.attrs.textAlign).toBe('center')
  expect(line.firstChild?.attrs).toMatchObject({ src, alt: 'Mapa do parque', title: 'Detalhamento' })
})

it.each(['mp3', 'm4a', 'mp4', 'mkv', 'webm', 'pdf', 'md', 'markdown', 'txt'])('converte o link %s nomeado no primeiro parágrafo de uma lista', ext => {
  const src = 'https://cdn.example/aula.' + ext + '?v=3'
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing], content: parseMarkdown('- [Aula de terça](' + src + ')\n- Outra linha') })
  const before = editor.state.doc
  expect(showLinkedMedia(editor.state, 4, src, editor.view.dispatch)).toBe(true)
  const list = editor.state.doc.firstChild!
  expect(list.type.name).toBe('bulletList')
  expect(list.child(0).lastChild?.attrs).toMatchObject({ src, name: 'Aula de terça' })
  expect(list.child(1).textContent).toBe('Outra linha')
  expect(parseMarkdown(serializeMarkdown(editor.state.doc))).toEqual(editor.getJSON())
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('só oferece a conversão para o hiperlink de texto inteiro compatível no ponto do menu', () => {
  const src = 'https://cdn.example/mapa.png'
  editor = new Editor({ extensions: [...editorExtensions(), PlainWebLinks] })
  for (const html of [
    '<p>Veja <a href="' + src + '">mapa</a>.</p>',
    '<p><strong><a href="' + src + '">Mapa</a></strong></p>',
    '<p><a href="' + src + '"><img alt="Mapa" src="' + src + '"></a></p>',
    '<p><a href="https://outro.example/mapa.png">Mapa</a></p>',
    '<h2><a href="' + src + '">Mapa</a></h2>',
    '<pre><code>' + src + '</code></pre>',
  ]) {
    editor.commands.setContent(html)
    const before = editor.state.doc
    expect(showLinkedMedia(editor.state, 2, src, editor.view.dispatch)).toBe(false)
    expect(editor.state.doc).toBe(before)
  }
  for (const href of ['https://cdn.example/aula.zip', 'https://outro.example/uma.gifv', internal]) {
    editor.commands.setContent('<p><a href="' + href + '">Arquivo</a></p>')
    expect(showLinkedMedia(editor.state, 1, href)).toBe(false)
  }
})

it('reconhece endereços de notas completos no texto e rejeita destinos modificados', () => {
  const invalid = [internal + '/extra', internal + '?url=outro', internal + '#parte', internal.slice(0, -1),
    internal.replace('//note/', '//example.org/'), internal.replace('//note/', '//user@note/')]
  const passage = 'Notas (' + internal + '), ' + invalid.join(' ') + '. Consulte https://example.org.'
  expect(findTextLinks(passage).map(link => link.href)).toEqual([internal, 'https://example.org'])
  for (const href of invalid) {
    expect(safeLink(href)).toBe(false)
    expect(sanitizeClipboardHTML('<a href="' + href + '">Rótulo</a>')).not.toContain('href=')
    const source = '[Rótulo](' + href + ')'
    expect(parseMarkdown(source).content?.[0]).toMatchObject({ type: 'rawMarkdown', attrs: { source } })
  }
})

it('cola links de nota com rótulo, preserva a seleção e o destino ao reabrir o Markdown', () => {
  editor = new Editor({ extensions: [...editorExtensions(), PlainWebLinks], content: '<p>Veja <strong>o mapa</strong>.</p>' })
  editor.commands.setTextSelection({ from: 6, to: 12 })
  const original = editor.state.doc
  editor.view.pasteHTML('<a href="' + internal + '">Destino copiado</a>', new Event('paste') as ClipboardEvent)
  expect(editor.state.doc.textContent).toBe('Veja o mapa.')
  expect(editor.view.dom.querySelector('a strong')?.textContent).toBe('o mapa')
  expect(noteLinkAtSelection(editor.state)).toBe(internal)
  const result = editor.state.doc
  const stored = serializeMarkdown(result)
  editor.commands.undo()
  expect(editor.state.doc.eq(original)).toBe(true)
  editor.commands.setContent(parseMarkdown(stored))
  expect(editor.state.doc.eq(result)).toBe(true)
})

it('mantém separados o rótulo inserido pelo seletor e o endereço colado como texto', () => {
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing, PlainWebLinks] })
  expect(applyNoteLink(editor, internal, 'Mapa do jogo')).toBe(true)
  expect(serializeMarkdown(editor.state.doc)).toContain('[Mapa do jogo](' + internal + ')')
  editor.commands.clearContent()
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { getData: (type: string) => type === 'text/plain' ? internal : '' } })
  editor.view.dom.dispatchEvent(event)
  const anchor = editor.view.dom.querySelector('a')!
  expect(anchor.textContent).toBe(internal)
  expect(anchor.getAttribute('href')).toBe(internal)
  expect(parseMarkdown(serializeMarkdown(editor.state.doc))).toEqual(editor.getJSON())
})

it('identifica os limites dos endereços no texto e valida o destino', () => {
  const text = 'Em «www.exemplo.test/página», consulte (https://exemplo.org/wiki/A_(B)). '
    + 'Rede local: http://[::1]:8080/a?q=1&y=2. Código: nota.md. '
    + 'Evite ftp://www.exemplo.org, javascript:alert(1) e https://user:senha@exemplo.org.'
  const matches = findTextLinks(text)
  expect(matches.map(link => text.slice(link.from, link.to))).toEqual([
    'www.exemplo.test/página', 'https://exemplo.org/wiki/A_(B)', 'http://[::1]:8080/a?q=1&y=2',
  ])
  expect(matches[0].href).toBe('https://www.exemplo.test/página')
})

it('reconhece o texto literal legado através de formatação, sem mudar documento ou histórico', () => {
  const source = '<p>Veja https://exemplo.org/<strong>pasta</strong>/arquivo. '
    + '<code>https://exemplo.org/codigo</code> <a href="https://outro.org">https://exemplo.org/legenda</a></p>'
    + '\n\n```\nhttps://exemplo.org/bloco\n```\n'
  const initial = parseMarkdown(source)
  editor = new Editor({ extensions: [...editorExtensions(), ListEditing, PlainWebLinks], content: initial })
  const literal = 'https://exemplo.org/pasta/arquivo'
  const dom = editor.view.dom
  const anchors = Array.from(dom.querySelectorAll('a[data-plain-web-link]'))
  expect(anchors.map(a => a.textContent).join('')).toBe(literal)
  expect(anchors.map(a => a.getAttribute('href'))).toEqual(anchors.map(() => literal))
  expect(dom.querySelector('a a, pre a, code a')).toBeNull()
  const range = { from: 6, to: 6 + literal.length, href: literal }
  expect(plainLinkAt(editor.state, 10)).toEqual(range)
  expect(plainLinkAt(editor.state, 10, 30)).toEqual(range)
  expect(plainLinkAt(editor.state, 2, 30)).toBeUndefined()
  expect(editor.getJSON()).toEqual(initial)
  expect(parseMarkdown(serializeMarkdown(editor.state.doc))).toEqual(initial)
  expect(editor.can().undo()).toBe(false)
})

it('atualiza o destino literal após editar, dividir, juntar ou desfazer a linha', () => {
  editor = new Editor({ extensions: [...editorExtensions(), PlainWebLinks], content: '<p>https://exemplo.org/um</p>' })
  const anchors = () => Array.from(editor.view.dom.querySelectorAll('a'), a => a.getAttribute('href'))
  const first = 'https://exemplo.org/um'
  const second = first + '/dois'
  editor.commands.setTextSelection(1 + first.length)
  editor.commands.insertContent('/dois')
  expect(anchors()).toEqual([second])
  expect(plainLinkAt(editor.state, 1 + second.length)).toEqual({ from: 1, to: 1 + second.length, href: second })
  editor.commands.setTextSelection(1 + first.length)
  editor.commands.splitBlock()
  expect(anchors()).toEqual([first])
  editor.commands.joinBackward()
  expect(anchors()).toEqual([second])
  editor.commands.setTextSelection({ from: 1, to: second.length + 1 })
  editor.commands.setCode()
  expect(anchors()).toEqual([])
  editor.commands.undo()
  expect(anchors().length).toBeGreaterThan(0)
})

it('aplica o novo destino na URL sob o cursor e conserva as marcas internas e o texto vizinho', () => {
  const label = 'https://exemplo.org/guia'
  const href = 'https://exemplo.org/novo'
  editor = new Editor({ extensions: [...editorExtensions(), PlainWebLinks],
    content: '<p>Visite https://exemplo.org/<strong>guia</strong>.</p>' })
  editor.commands.setTextSelection(12)
  const original = editor.state.doc
  expect(applyNoteLink(editor, href)).toBe(true)
  const link = editor.view.dom.querySelector('a[href="' + href + '"]')!
  expect(link.textContent).toBe(label)
  expect(link.querySelector('strong')?.textContent).toBe('guia')
  expect(editor.state.doc.textContent).toBe('Visite ' + label + '.')
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
})

it('uma substituição de documento reconhece endereços até nos parágrafos copiados sem alteração', () => {
  const last = '<p>https://exemplo.org/guia</p>'
  editor = new Editor({ extensions: [...editorExtensions(), PlainWebLinks], content: '<p>Antes</p>' + last })
  editor.commands.setContent('<p>Depois</p>' + last)
  expect(editor.view.dom.querySelector('[data-plain-web-link]')?.textContent).toBe('https://exemplo.org/guia')
})
