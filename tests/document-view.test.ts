import { Editor } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { editorExtensions, sanitizeClipboardHTML } from '../src/editor/schema'
import { refreshDocumentViews, type DocumentViewOptions } from '../src/editor/document-file'
import { renderMarkdownPreview } from '../src/editor/markdown-preview'
import type { DocumentPreview } from '../src/shared/document-file'

const local = '../assets/11111111-1111-1111-1111-111111111111.markdown'
const url = 'https://example.org/resumo.markdown'
let editor: Editor | undefined
afterEach(() => {
  editor?.destroy()
  editor = undefined
  document.body.replaceChildren()
})

it('preserva anexos, endereços e nomes de documentos no Markdown e ao copiar os cartões', () => {
  const source = '<figure data-notarium="document" data-source-url="' + url + '"><a href="' + local + '">Texto &amp; PDF</a></figure>'
  editor = new Editor({ extensions: editorExtensions(), content: parseMarkdown(source) })
  expect(editor.state.doc.firstChild?.toJSON()).toMatchObject({ type: 'documentFile', attrs: { src: local, sourceUrl: url, name: 'Texto & PDF' } })
  editor.commands.setContent(sanitizeClipboardHTML(editor.getHTML()))
  expect(serializeMarkdown(editor.state.doc)).toBe(source + '\n')
  expect(parseMarkdown(serializeMarkdown(editor.state.doc))).toEqual(editor.getJSON())
  for (const unsupported of [source.replace(local, '../pages/segredo.md'), source.replace('href=', 'onclick="void 0" href='),
    source.replace(url, 'file:///home/anexo.md')]) {
    const node = parseMarkdown(unsupported)
    expect(node.content?.[0]).toMatchObject({ type: 'rawMarkdown', attrs: { source: unsupported } })
    expect(serializeMarkdown(node)).toBe(unsupported + '\n')
  }
})

it('renderiza Markdown como texto e elementos inertes, e abre links HTTP apenas sob clique', () => {
  const root = document.createElement('div')
  const openLink = vi.fn()
  renderMarkdownPreview(root, [
    '# Um título', 'Texto **forte** e ![diagrama](https://example.org/img.png)', '[Fonte][ref]',
    '[ref]: ../pagina', '| Uma | Duas |\n| --- | --- |\n| a | b |',
    '<script>alert("arquivo")</script>', '[perigoso](javascript:alert%281%29)',
  ].join('\n\n'), url, openLink)
  expect(root.querySelector('h1')?.textContent).toBe('Um título')
  expect(root.querySelector('strong')?.textContent).toBe('forte')
  expect(root.querySelector('table')?.rows).toHaveLength(2)
  expect(root.querySelector('img,script,iframe')).toBeNull()
  expect(root.textContent).toContain('diagrama')
  expect(root.querySelectorAll('a')).toHaveLength(1)
  expect(openLink).not.toHaveBeenCalled()
  root.querySelector('a')!.click()
  expect(openLink).toHaveBeenCalledWith('https://example.org/pagina')
})

it('resolve âncoras antes da URL base, só dentro da prévia, com acentos e títulos repetidos', () => {
  const openLink = vi.fn()
  const other = document.body.appendChild(document.createElement('div'))
  const root = document.body.appendChild(document.createElement('div'))
  const source = [
    '[**Índice**][ref]', '[ref]: #a%C3%A7%C3%A3o-2', '[Web](https://example.org/#ação)',
    '# Ação', '## Ação-1', '## *Ação*!'.normalize('NFD'), '## Sem referência',
  ].join('\n\n')
  for (const panel of [other, root]) renderMarkdownPreview(panel, source, url, openLink)
  const heading = root.querySelectorAll('h2')[1]
  const link = root.querySelector('a')!
  heading.scrollIntoView = vi.fn()
  link.scrollIntoView = vi.fn()
  expect(root.querySelectorAll('button')).toHaveLength(1)
  const back = heading.querySelector('button')!
  back.click()
  expect(link.scrollIntoView).toHaveBeenCalledOnce()
  link.querySelector('strong')!.click()
  expect(heading.scrollIntoView).toHaveBeenCalledOnce()
  back.click()
  expect(link.scrollIntoView).toHaveBeenCalledTimes(2)
  expect(openLink).not.toHaveBeenCalled()
  root.querySelectorAll('a')[1].click()
  expect(openLink).toHaveBeenCalledWith(new URL('https://example.org/#ação').href)
})

it('retorna ao segundo link após reconstruir a prévia e ignora a imagem ao resolver o título', () => {
  const root = document.body.appendChild(document.createElement('div'))
  const source = '[Índice](#guia)\n\n[Detalhes](#guia)\n\n## ![Logo](logo.png) Guia'
  renderMarkdownPreview(root, source, undefined, vi.fn())
  root.querySelector('h2')!.scrollIntoView = vi.fn()
  root.querySelectorAll('a')[1].click()
  renderMarkdownPreview(root, 'Novo parágrafo\n\n' + source, undefined, vi.fn())
  const [first, second] = root.querySelectorAll('a')
  first.scrollIntoView = vi.fn()
  second.scrollIntoView = vi.fn()
  root.querySelector('button')!.click()
  expect(first.scrollIntoView).not.toHaveBeenCalled()
  expect(second.scrollIntoView).toHaveBeenCalledOnce()
})

it('não transforma fragmentos inválidos ou ausentes em navegação externa', () => {
  const root = document.body.appendChild(document.createElement('div'))
  const openLink = vi.fn()
  renderMarkdownPreview(root, '[inválido](#%FF) [ausente](#removido)\n\n# Atual', url, openLink)
  expect(root.querySelector('button')).toBeNull()
  const links = root.querySelectorAll<HTMLAnchorElement>('a.markdown-link')
  expect(links).toHaveLength(2)
  // jsdom has no native popover implementation.
  const original = HTMLElement.prototype.showPopover
  HTMLElement.prototype.showPopover = vi.fn()
  try { for (const link of links) link.click() }
  finally {
    if (original) HTMLElement.prototype.showPopover = original
    else Reflect.deleteProperty(HTMLElement.prototype, 'showPopover')
  }
  expect(document.querySelectorAll('.markdown-options button:disabled')).toHaveLength(2)
  expect(openLink).not.toHaveBeenCalled()
})

it('a ampliação e a tela cheia respeitam a preferência de Markdown e uma recusa mantém a prévia aberta', async () => {
  const prefs = { previewMarkdown: false, previewPdf: false }
  const read = vi.fn<DocumentViewOptions['read']>().mockResolvedValue({ format: 'md', text: '# Guia' })
  editor = new Editor({ element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions(undefined, undefined, undefined, undefined, undefined,
      { read, preferences: () => prefs, saveFile: vi.fn(), openLink: vi.fn() }),
    content: { type: 'doc', content: [{ type: 'documentFile', attrs: { src: url, name: 'Guia' } }] } })
  const card = editor.view.dom.querySelector<HTMLElement>('.markdown-card')!
  const full = card.querySelector<HTMLButtonElement>('.card-fullscreen')!
  const fill = card.querySelector<HTMLButtonElement>('.card-fill')!
  expect(fill.hidden).toBe(true)
  expect(full.hidden).toBe(true)
  expect(read).not.toHaveBeenCalled()
  prefs.previewMarkdown = true
  refreshDocumentViews(editor.view)
  expect(fill.hidden).toBe(false)
  expect(full.hidden).toBe(false)
  card.dispatchEvent(new Event('open-preview'))
  await vi.waitFor(() => expect(card.querySelector('h1')?.textContent).toBe('Guia'))
  const heading = card.querySelector('h1')
  card.requestFullscreen = vi.fn().mockRejectedValue(new Error('Denied'))
  full.click()
  await vi.waitFor(() => expect(card.querySelector('.media-file-status')?.textContent).toContain('tela cheia'))
  expect(card.querySelector('h1')).toBe(heading)
  expect(read).toHaveBeenCalledOnce()
  expect(full.getAttribute('aria-label')).toBe('Tela cheia')
  expect(card.querySelector('[data-markdown-visual]')).toBeNull()
})

it('recolhe uma leitura pendente ao desativar sua preferência e ignora respostas antigas', async () => {
  let finish!: (value: DocumentPreview) => void
  const first = new Promise<DocumentPreview>(resolve => { finish = resolve })
  const read = vi.fn<DocumentViewOptions['read']>().mockImplementationOnce(() => first)
    .mockResolvedValueOnce({ format: 'txt', text: 'Linha atual\n  Segunda' })
  const prefs = { previewText: true }
  const cancelRead = vi.fn().mockResolvedValue(undefined)
  const saveFile = vi.fn()
  editor = new Editor({ element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions(undefined, undefined, undefined, undefined, undefined,
      { read, cancelRead, preferences: () => prefs, saveFile, openLink: vi.fn() }),
    content: { type: 'doc', content: [{ type: 'documentFile', attrs: { src: local.replace('markdown', 'txt'), name: 'Leitura' } }] } })
  const card = editor.view.dom.querySelector('.document-file')!
  expect(card.querySelector('.card-fill, .card-fullscreen')).toBeNull()
  const [open, save] = card.querySelectorAll<HTMLButtonElement>('button')
  const original = serializeMarkdown(editor.state.doc)
  expect(read).not.toHaveBeenCalled()
  open.click()
  expect(read).toHaveBeenCalledTimes(1)
  prefs.previewText = false
  refreshDocumentViews(editor.view)
  expect(open.hidden).toBe(true)
  expect(cancelRead).toHaveBeenCalledWith(read.mock.calls[0][1])
  expect(save.hidden).toBe(false)
  save.click()
  expect(saveFile).toHaveBeenCalledWith(local.replace('markdown', 'txt'), 'Leitura')
  prefs.previewText = true
  refreshDocumentViews(editor.view)
  open.click()
  await vi.waitFor(() => expect(card.querySelector('pre')?.textContent).toBe('Linha atual\n  Segunda'))
  finish({ format: 'txt', text: 'Resposta antiga' })
  await Promise.resolve()
  expect(card.querySelector('pre')?.textContent).toBe('Linha atual\n  Segunda')
  expect(serializeMarkdown(editor.state.doc)).toBe(original)
})
