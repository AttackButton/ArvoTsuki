import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { afterEach, expect, it, vi } from 'vitest'
import type { ImageImportSource, ImportedImage, DesktopAPI } from '../src/shared/api'
import { importedFilesSlice } from '../src/editor/media-input'
import { createMediaTransfer } from '../src/editor/media-transfer'
import { requestPaste } from '../src/editor/paste-request'
import { defaultPasteOptions } from '../src/editor/paste-settings'
import { pastedWebsites } from '../src/editor/pasted-website'
import type { PasteCards } from '../src/editor/pasted-youtube'
import { editorExtensions } from '../src/editor/schema'
import { parseMarkdown, serializeMarkdown } from '../src/editor/codec'
import { copySelectedImage } from '../src/editor/copy-image'

const asset = { src: '../assets/11111111-1111-1111-1111-111111111111.png', alt: 'Anexo' }
const editors: Editor[] = []
afterEach(() => { for (const editor of editors.splice(0)) editor.destroy() })

function open(importImage = vi.fn(async (_input: ImageImportSource): Promise<ImportedImage> => asset), caption = true, cards = true,
  importMedia?: DesktopAPI['importMedia'], embeds: PasteCards = {}) {
  const notify = vi.fn()
  const media = createMediaTransfer({ importImage, importMedia, preferences: () => ({ includeImageSourceLink: caption, pasteYoutubeCards: cards, ...embeds }), notify })
  const editor = new Editor({ extensions: [...editorExtensions(), media.extension], content: '<p>AB</p>' })
  editors.push(editor)
  editor.commands.setTextSelection(2)
  return { editor, media, importImage, notify }
}
function paste(editor: Editor, data: Record<string, string>, files: File[] = []) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: { types: Object.keys(data), getData: (type: string) => data[type] ?? '', files },
  })
  editor.view.dom.dispatchEvent(event)
}
function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { resolve, reject, promise }
}

const remotePicture = 'https://cdn.example/planta.png'
const pictureLink = 'https://example.org/guia'

it.each([
  ['text/plain', pictureLink, pictureLink],
  ['text/uri-list', pictureLink, pictureLink],
  ['text/html', '<p><a href="' + pictureLink + '">Meu guia</a></p>', 'Meu guia'],
  ['text/markdown', '[Meu guia](' + pictureLink + ')', 'Meu guia'],
])('a incorporação automática de site em %s vale só para o cartão criado na colagem', async (mime, data, name) => {
  const { editor, media, importImage } = open(undefined, false, true, undefined, { pasteWebsiteCards: true })
  paste(editor, { [mime]: data })
  await media.flush()
  const doc = editor.state.doc
  const card = doc.child(1)
  expect(card.type.name).toBe('websiteCard')
  expect(card.attrs).toMatchObject({ name, src: pictureLink })
  expect(pastedWebsites.has(card)).toBe(true)
  expect(importImage).not.toHaveBeenCalled()
  const reopened = editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc)))
  expect(reopened.eq(doc)).toBe(true)
  expect(pastedWebsites.has(reopened.child(1))).toBe(false)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.textContent).toBe('AB')
})

it.each(['text/plain', 'text/html', 'text/markdown'])('mantém o link do PDF em %s com sites ativados e PDFs desativados', async mime => {
  const { editor, media } = open(undefined, false, true, undefined, { pasteWebsiteCards: true, pastePdfCards: false })
  const pdf = 'https://example.org/guia.PDF?a=1#page=2'
  const data = mime === 'text/html' ? '<a href="' + pdf + '">Guia</a>' : mime === 'text/markdown' ? '[Guia](' + pdf + ')' : pdf
  paste(editor, { [mime]: data })
  await media.flush()
  expect(editor.state.doc.childCount).toBe(1)
  expect(editor.state.doc.firstChild!.child(1).marks[0].attrs.href).toBe(pdf)
  expect(editor.state.doc.textContent).toBe('A' + (mime === 'text/plain' ? pdf : 'Guia') + 'B')
})

it.each([pictureLink, pictureLink + '.pdf'])('ao colar %s sobre a seleção, o texto vira o rótulo', async url => {
  const { editor, media } = open(undefined, false, true, undefined, { pasteWebsiteCards: true })
  editor.commands.setTextSelection({ from: 1, to: 3 })
  paste(editor, { 'text/plain': url })
  await media.flush()
  expect(editor.state.doc.textContent).toBe('AB')
  expect(editor.state.doc.firstChild!.firstChild!.marks[0].attrs.href).toBe(url)
})

it('o site automático não substitui o tratamento de imagem, vídeo, YouTube ou documento', async () => {
  const { editor, media } = open(undefined, false, true, undefined, { pasteWebsiteCards: true })
  for (const url of [remotePicture, 'https://youtu.be/aqz-KE-bpKQ', pictureLink + '.mp4', pictureLink + '.pdf']) {
    paste(editor, { 'text/plain': url })
    await media.flush()
  }
  const seen: string[] = []
  editor.state.doc.descendants(node => { if (node.isAtom && !node.isText) seen.push(node.type.name) })
  expect(seen).toEqual(['image', 'youtubeCard', 'mediaFile', 'documentFile'])
})

it('não abre sites ao colar código, links em frases, trechos com outros parágrafos ou cartões existentes', async () => {
  const { editor, media } = open(undefined, false, true, undefined, { pasteWebsiteCards: true })
  const anchor = '<a href="' + pictureLink + '">Guia</a>'
  for (const html of ['<code>' + pictureLink + '</code>', '<p>Veja ' + anchor + '</p>', '<p>Veja</p><p>' + anchor + '</p>']) {
    paste(editor, { 'text/html': html })
    await media.flush()
  }
  expect(editor.view.dom.querySelector('figure')).toBeNull()
  paste(editor, { 'text/html': '<figure data-notarium="website">' + anchor + '</figure>' })
  await media.flush()
  const cards = editor.state.doc.content.content.filter(n => n.type.name === 'websiteCard')
  expect(cards).toHaveLength(1)
  expect(pastedWebsites.has(cards[0])).toBe(false)
})

function openCopy(content = '<p>A<a href="' + pictureLink + '"><img alt="Planta" title="Detalhe" width="180" src="' +
  remotePicture + '"></a>B</p>') {
  const download = deferred<Awaited<ReturnType<DesktopAPI['cacheMedia']>>>()
  const cache = {
    cacheMedia: vi.fn<DesktopAPI['cacheMedia']>().mockReturnValue(download.promise),
    cancelMediaCache: vi.fn<DesktopAPI['cancelMediaCache']>().mockResolvedValue(undefined),
    finishMediaCache: vi.fn<DesktopAPI['finishMediaCache']>().mockResolvedValue(undefined),
  }
  const media = createMediaTransfer({ ...cache, importImage: vi.fn(), notify: vi.fn(),
    preferences: () => ({ includeImageSourceLink: false }) })
  const editor = new Editor({ extensions: [...editorExtensions(), media.extension], content })
  editors.push(editor)
  return { editor, media, download, ...cache }
}

it('guarda a imagem na posição mapeada, conserva edições e hiperlink e desfaz somente a cópia', async () => {
  const { editor, media, download, cacheMedia, finishMediaCache } = openCopy()
  const view = editor.view
  const copy = media.keepCopy(view, 2, view.state.doc.nodeAt(2)!)
  await Promise.resolve()
  const [src, id] = cacheMedia.mock.calls[0]
  expect(src).toBe(remotePicture)
  const prefix = 'Antes '
  view.dispatch(view.state.tr.insertText(prefix, 1))
  const pos = 2 + prefix.length
  const image = view.state.doc.nodeAt(pos)!
  view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...image.attrs, width: 96 }, image.marks))
  const before = view.state.doc
  expect(media.keepCopy(view, pos, before.nodeAt(pos)!)).toBe(copy)
  editor.commands.setNodeSelection(pos)
  let srcAtConfirmation: string | undefined
  finishMediaCache.mockImplementationOnce(async () => { srcAtConfirmation = view.state.doc.nodeAt(pos)?.attrs.src })
  download.resolve({ src: asset.src, name: 'Arquivo remoto.png' })
  await copy.done
  const saved = view.state.doc
  const local = saved.nodeAt(pos)!
  expect(local.attrs).toMatchObject({ src: asset.src, sourceUrl: remotePicture, alt: 'Planta', title: 'Detalhe', width: 96 })
  expect(local.marks).toEqual(image.marks)
  expect(local.marks[0].attrs.href).toBe(pictureLink)
  expect((view.state.selection as NodeSelection).node).toBe(local)
  expect(cacheMedia).toHaveBeenCalledTimes(1)
  expect(srcAtConfirmation).toBe(asset.src)
  expect(finishMediaCache.mock.calls).toEqual([[id]])
  expect(editor.commands.undo()).toBe(true)
  expect(view.state.doc.eq(before)).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(view.state.doc.eq(saved)).toBe(true)
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(saved))).eq(saved)).toBe(true)
})

it.each([
  { halfSize: true, width: null, height: null, widthPercent: null },
  { halfSize: false, width: null, height: 320, widthPercent: 75 },
  { halfSize: false, width: 470, height: 360, widthPercent: null },
])('mantém as dimensões do PDF ao guardar uma cópia offline com o endereço original %j', async size => {
  const url = 'https://cdn.example/aula.pdf'
  const local = asset.src.replace('.png', '.pdf')
  const { editor, media, download } = openCopy('<figure data-notarium="document"><a href="' + url + '">Aula</a></figure>')
  const copy = media.keepCopy(editor.view, 0, editor.state.doc.child(0))
  const tr = editor.state.tr
  for (const [attr, value] of Object.entries(size)) if (value != null) tr.setNodeAttribute(0, attr, value)
  editor.view.dispatch(tr)
  download.resolve({ src: local, name: 'aula.pdf' })
  await copy.done
  const saved = serializeMarkdown(editor.state.doc)
  expect(parseMarkdown(saved).content?.[0].attrs).toEqual({ name: 'Aula', src: local, documentId: null, sourceUrl: url, ...size })
})

it.each([['media', 'mp3'], ['document', 'md']])('guarda só a ocorrência solicitada de %s quando duas apontam para a mesma URL', async (kind, ext) => {
  const url = 'https://cdn.example/aula.' + ext
  const local = asset.src.replace(/\.png$/, '.' + ext)
  const card = (name: string) => '<figure data-notarium="' + kind + '"><a href="' + url + '">' + name + '</a></figure>'
  const { editor, media, download } = openCopy(card('Parte um') + card('Parte dois'))
  const second = editor.state.doc.child(0).nodeSize
  const copy = media.keepCopy(editor.view, second, editor.state.doc.nodeAt(second)!)
  download.resolve({ src: local, name: 'aula.' + ext })
  await copy.done
  const doc = editor.state.doc
  expect(doc.child(0).attrs).toMatchObject({ src: url, name: 'Parte um', sourceUrl: null })
  expect(doc.child(1).attrs).toMatchObject({ src: local, name: 'Parte dois', sourceUrl: url })
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
})

it.each(['cancelar', 'apagar'] as const)('%s durante o download descarta até uma resposta tardia', async action => {
  const { editor, media, download, cacheMedia, cancelMediaCache, finishMediaCache } = openCopy()
  const { view } = editor
  const before = view.state.doc
  const copy = media.keepCopy(view, 2, before.nodeAt(2)!)
  await Promise.resolve()
  if (action === 'cancelar') copy.cancel()
  else view.dispatch(view.state.tr.delete(2, 3))
  expect(cancelMediaCache).toHaveBeenCalledWith(cacheMedia.mock.calls[0][1])
  const after = view.state.doc
  download.resolve({ src: asset.src, name: 'Planta.png' })
  await copy.done
  await media.flush()
  expect(view.state.doc).toBe(after)
  expect(finishMediaCache).not.toHaveBeenCalled()
  if (action === 'cancelar') {
    expect(after).toBe(before)
    expect(editor.can().undo()).toBe(false)
  } else {
    expect(after.textContent).toBe('AB')
    expect(editor.commands.undo()).toBe(true)
    expect(view.state.doc.eq(before)).toBe(true)
  }
})

it('falhar preserva o endereço e permite guardar novamente sem impedir o salvamento da nota', async () => {
  const { editor, media, download, cacheMedia, finishMediaCache } = openCopy()
  const before = editor.state.doc
  const node = before.nodeAt(2)!
  const copy = media.keepCopy(editor.view, 2, node)
  download.reject(new Error('Sem conexão'))
  await expect(copy.done).rejects.toThrow('Sem conexão')
  await media.flush()
  expect(editor.state.doc).toBe(before)
  expect(finishMediaCache).not.toHaveBeenCalled()
  expect(editor.can().undo()).toBe(false)
  expect(media.pendingCopy(editor.view, 2, node)).toBeUndefined()
  cacheMedia.mockResolvedValueOnce({ src: asset.src, name: 'Planta.png' })
  await media.keepCopy(editor.view, 2, node).done
  expect(editor.state.doc.nodeAt(2)?.attrs).toMatchObject({ src: asset.src, sourceUrl: remotePicture })
  expect(finishMediaCache.mock.calls).toEqual([[cacheMedia.mock.calls[1][1]]])
})

it('insere links diretos de áudio e vídeo em ordem, sem importação, e desfaz o lote', async () => {
  const { editor, media, importImage } = open()
  const sources = ['mp4', 'mkv', 'webm', 'mp3', 'm4a'].map(ext => 'https://cdn.example/Minha%20aula.' + ext + '?v=1')
  paste(editor, { 'text/plain': sources.join('\n') })
  await media.flush()
  const cards = editor.state.doc.content.content.filter(n => n.type.name === 'mediaFile')
  expect(cards.map(n => n.attrs.src)).toEqual(sources)
  expect(cards.map(n => n.attrs.name)).toEqual(['Minha aula.mp4', 'Minha aula.mkv', 'Minha aula.webm', 'Minha aula.mp3', 'Minha aula.m4a'])
  expect(importImage).not.toHaveBeenCalled()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.textContent).toBe('AB')
})

it('insere os arquivos do seletor na posição do menu sem substituir a seleção e desfaz o lote', async () => {
  const { editor, media } = open()
  const movie = { src: '../assets/11111111-1111-1111-1111-111111111111.mp4', name: 'Aula.mp4' }
  const audio = { src: '../assets/22222222-2222-2222-2222-222222222222.mp3', name: 'Narração.mp3' }
  const before = editor.state.doc
  editor.commands.setTextSelection({ from: 1, to: 3 })
  await media.insertFiles(editor.view, async () => [movie, asset, audio], 2)
  const nodes = editor.state.doc.content.content.flatMap(node => node.isTextblock ? node.content.content : [node])
  expect(nodes.map(node => node.text ?? node.attrs.src)).toEqual(['A', movie.src, asset.src, audio.src, 'B'])
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('cancelar o seletor preserva documento, seleção e histórico', async () => {
  const { editor, media } = open()
  editor.commands.setTextSelection({ from: 1, to: 3 })
  const { doc, selection } = editor.state
  const picked = deferred<ImportedImage[]>()
  const insert = media.insertFiles(editor.view, () => picked.promise, 2)
  expect(editor.state.selection.eq(selection)).toBe(true)
  picked.resolve([])
  await insert
  expect(editor.state.doc).toBe(doc)
  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(editor.can().undo()).toBe(false)
  expect(editor.view.dom.querySelector('.media-import-status')).toBeNull()
})

it('mantém a ordem de documentos, vídeos, imagens e áudio quando os arquivos vêm com uma prévia HTML', async () => {
  const prefix = '../assets/11111111-1111-1111-1111-111111111111.'
  const importMedia = vi.fn<DesktopAPI['importMedia']>(async file => {
    const name = typeof file === 'string' ? file.split('/').at(-1)! : file.name
    return { src: prefix + name.split('.').at(-1), name }
  })
  const { editor, media } = open(undefined, false, false, importMedia)
  const png = Object.assign(new File(['png'], 'foto.png', { type: 'image/png' }), { arrayBuffer: async () => new ArrayBuffer(3) })
  const files = [new File(['mkv'], 'clipe.mkv'), new File(['pdf'], 'Aula.pdf'), png, new File(['md'], 'Resumo.markdown'), new File(['m4a'], 'voz.m4a')]
  paste(editor, { 'text/html': '<img src="https://site.example/previa.png">' }, files)
  await media.flush()
  expect(importMedia.mock.calls.map(([f]) => (f as File).name)).toEqual(['clipe.mkv', 'Aula.pdf', 'Resumo.markdown', 'voz.m4a'])
  const doc = editor.state.doc
  const src: string[] = []
  doc.descendants(n => { if (n.attrs.src) src.push(n.attrs.src) })
  expect(src).toEqual([prefix + 'mkv', prefix + 'pdf', asset.src, prefix + 'markdown', prefix + 'm4a'])
  expect(doc.content.content.filter(node => node.type.name === 'documentFile').map(node => node.attrs.name)).toEqual(['Aula.pdf', 'Resumo.markdown'])
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.textContent).toBe('AB')
})

it('importa mídia de caminho local e recebe HTML com source remoto sem ativar o player', async () => {
  const local = { src: '../assets/11111111-1111-1111-1111-111111111111.mp3', name: 'voz.mp3' }
  const importer = vi.fn<DesktopAPI['importMedia']>().mockResolvedValue(local)
  const { editor, media } = open(undefined, false, false, importer)
  paste(editor, { 'text/uri-list': 'file:///tmp/voz.mp3' })
  await media.flush()
  expect(importer).toHaveBeenCalledWith('file:///tmp/voz.mp3')
  const windowsPath = String.raw`C:\Users\Ana\Vídeos\Aula.WEBM`
  paste(editor, { 'text/plain': windowsPath })
  await media.flush()
  expect(importer).toHaveBeenCalledWith(windowsPath)
  paste(editor, { 'text/html': '<p>Antes</p><video title="Aula"><source src="https://cdn.example/aula.mp4"></video><p>Depois</p>' })
  await media.flush()
  const markdown = serializeMarkdown(editor.state.doc)
  expect(markdown).toContain(local.src)
  expect(markdown).toContain('<figure data-notarium="media"><a href="https://cdn.example/aula.mp4">Aula</a></figure>')
  expect(editor.view.dom.querySelector('video, audio, source')).toBeNull()
})

it.each(['text/html', 'text/markdown'])('um link isolado em %s vira cartão e um link dentro da frase é preservado', async mime => {
  const { editor, media } = open(undefined, false, false)
  const src = 'https://cdn.example/reuniao.m4a?x=3'
  const html = '<p>Ouça a <a href="' + src + '">gravação</a> completa.</p><p><a href="' + src + '">Reunião</a></p>'
  const md = 'Ouça a [gravação](' + src + ') completa.\n\n[Reunião](' + src + ')'
  paste(editor, { [mime]: mime === 'text/html' ? html : md })
  await media.flush()
  expect(serializeMarkdown(editor.state.doc)).toContain('[gravação](' + src + ') completa.')
  expect(editor.state.doc.content.content.filter(n => n.type.name === 'mediaFile').map(n => n.attrs.name)).toEqual(['Reunião'])
})

it.each(['text/html', 'text/markdown'])('preserva o rótulo dos documentos e os links dentro de frases em %s', async mime => {
  const { editor, media, importImage } = open()
  const pdf = 'https://cdn.example/aula.PDF?edicao=1'
  const md = 'https://cdn.example/texto.markdown'
  const txt = 'https://cdn.example/anota%C3%A7%C3%B5es.txt'
  const html = '<p>Leia a <a href="' + pdf + '">apostila</a> primeiro.</p><p><a href="' + md + '">Resumo</a></p><p><a href="' + txt + '">' + txt + '</a></p>'
  const markdown = 'Leia a [apostila](' + pdf + ') primeiro.\n\n[Resumo](' + md + ')\n\n' + txt
  paste(editor, { [mime]: mime === 'text/html' ? html : markdown })
  await media.flush()
  expect(serializeMarkdown(editor.state.doc)).toContain('[apostila](' + pdf + ') primeiro.')
  const docs = editor.state.doc.content.content.filter(node => node.type.name === 'documentFile')
  expect(docs.map(node => [node.attrs.name, node.attrs.src])).toEqual([['Resumo', md], ['anotações.txt', txt]])
  expect(importImage).not.toHaveBeenCalled()
})

it('cola links de documentos como referências, e o caminho do gerenciador de arquivos como anexo', async () => {
  const local = { src: asset.src.replace('.png', '.txt'), name: 'Notas da aula.txt' }
  const importer = vi.fn<DesktopAPI['importMedia']>().mockResolvedValue(local)
  const { editor, media } = open(undefined, false, true, importer)
  const urls = ['https://cdn.example/Tema.PDF?download=1#page=2', 'https://cdn.example/guia.md', 'https://cdn.example/Trechos.txt']
  paste(editor, { 'text/plain': urls.join('\n') })
  await media.flush()
  expect(importer).not.toHaveBeenCalled()
  expect(editor.state.doc.content.content.filter(node => node.type.name === 'documentFile').map(node => node.attrs.src)).toEqual(urls)
  paste(editor, { 'text/uri-list': 'file:///tmp/Notas%20da%20aula.txt' })
  await media.flush()
  expect(importer).toHaveBeenCalledWith('file:///tmp/Notas%20da%20aula.txt')
  expect(serializeMarkdown(editor.state.doc)).toContain('href="' + local.src + '">Notas da aula.txt</a>')
})

it('cola links de imagem da web em ordem sem baixar, inclusive com parâmetros de CDN', async () => {
  const { editor, media, importImage } = open(undefined, false)
  const sources = ['https://cdn.example/um.GIF?token=1', 'https://cdn.example/dois?format=webp', 'https://64.media.tumblr.com/exemplo/tres.gifv',
    'https://cdn.example/quatro.PNG', 'https://cdn.example/cinco.jpg', 'https://cdn.example/seis.jpeg?assinatura=a',
    'https://cdn.example/sete?format=jpeg', 'https://cdn.example/oito?format=png']
  paste(editor, { 'text/plain': sources.join('\n') })
  await media.flush()
  const doc = editor.state.doc
  expect(doc.content.content.flatMap(block => block.content.content.filter(node => node.type.name === 'image').map(node => node.attrs.src))).toEqual(sources)
  expect(importImage).not.toHaveBeenCalled()
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.textContent).toBe('AB')
})

it('mantém o endereço original, a largura e o destino ao colar uma imagem web que acompanha uma prévia PNG', async () => {
  const { editor, media, importImage } = open(undefined, false)
  const source = 'https://cdn.example/mapa.webp'
  paste(editor, { 'text/html': '<p><a href="https://example.org/guia"><img src="' + source +
    '" alt="Mapa" width="180"></a></p>' }, [new File(['png'], 'image.png', { type: 'image/png' })])
  await media.flush()
  const picture = editor.state.doc.firstChild!.child(1)
  expect(picture.attrs).toMatchObject({ src: source, alt: 'Mapa', width: 180 })
  expect(picture.marks[0].attrs.href).toBe('https://example.org/guia')
  expect(importImage).not.toHaveBeenCalled()
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(editor.state.doc))).eq(editor.state.doc)).toBe(true)
})

it('guarda em ordem os bytes dos arquivos GIF e WebP colados juntos', async () => {
  const { editor, media, importImage } = open(undefined, false)
  const files = ['gif', 'webp'].map(ext => {
    const bytes = new TextEncoder().encode(ext)
    const file = new File([bytes], 'Mapa.' + ext, { type: 'image/' + ext })
    return Object.assign(file, { arrayBuffer: async () => bytes.buffer })
  })
  paste(editor, {}, files)
  await media.flush()
  expect(importImage.mock.calls.map(([entry]) => entry.kind === 'bytes' && [entry.name, new TextDecoder().decode(entry.bytes)]))
    .toEqual([['Mapa.gif', 'gif'], ['Mapa.webp', 'webp']])
  expect(editor.state.doc.childCount).toBe(2)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.textContent).toBe('AB')
})

it('prefere os bytes de uma animação incorporada no HTML à prévia PNG', async () => {
  const { editor, media, importImage } = open(undefined, false)
  paste(editor, { 'text/html': '<img src="data:image/gif;base64,R0lGODlh" alt="Animação">' },
    [new File(['preview'], 'image.png', { type: 'image/png' })])
  await media.flush()
  expect(importImage.mock.calls).toEqual([[{ kind: 'bytes', bytes: Uint8Array.of(71, 73, 70, 56, 57, 97) }]])
})

it.each(['png', 'jpeg', 'gif', 'webp'])('guarda o anexo %s local com a origem usando imagem por endereço', async ext => {
  const { editor, media, importImage } = open(undefined, false)
  const url = 'https://cdn.example/mapa.' + ext
  await media.insertWebImage(editor.view, url)
  expect(importImage.mock.calls).toEqual([[{ kind: 'url', url }]])
  expect(editor.state.doc.firstChild!.child(1).attrs).toMatchObject({ src: asset.src, sourceUrl: url })
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(editor.state.doc))).eq(editor.state.doc)).toBe(true)
})

it('a imagem copiada pelo menu conserva metadados e respeita a seleção de texto atual', async () => {
  const { editor } = open()
  editor.commands.setContent('<p>Antes <img src="' + asset.src + '" alt="Mapa" width="42"> depois</p>')
  const target = NodeSelection.create(editor.state.doc, 7)
  editor.commands.setTextSelection({ from: 1, to: 6 })
  const original = editor.state.selection
  const write = vi.fn(async () => {})
  await copySelectedImage(editor.view, write, target)
  expect(write).toHaveBeenCalledWith(asset.src, expect.stringMatching(/data-pm-slice=/), 'Mapa', undefined)
  expect(write).toHaveBeenCalledWith(asset.src, expect.stringContaining('width="42"'), 'Mapa', undefined)
  expect(editor.state.selection.eq(original)).toBe(true)
})

it('recortar disponibiliza a imagem rica imediatamente e permite desfazer mesmo se a cópia de pixels falhar', async () => {
  const { editor } = open()
  editor.commands.setContent('<p>A<img src="' + asset.src + '" alt="Mapa">B</p>')
  editor.commands.setNodeSelection(2)
  const original = editor.state.doc
  const event = new Event('cut', { cancelable: true }) as ClipboardEvent
  const setData = vi.fn()
  Object.defineProperty(event, 'clipboardData', { value: { setData } })
  const write = vi.fn(async () => { throw Error('Anexo indisponível') })
  await expect(copySelectedImage(editor.view, write, editor.state.selection, event)).rejects.toThrow('Anexo indisponível')
  expect(event.defaultPrevented).toBe(true)
  expect(setData).toHaveBeenCalledWith('text/html', expect.stringContaining('data-notarium-copy='))
  expect(setData).toHaveBeenCalledWith('text/plain', 'Mapa')
  expect(editor.state.doc.firstChild!.childCount).toBe(1)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
})

it('importa no ponto do gesto e conserva o texto e o novo caret durante o download', async () => {
  const downloaded = deferred<ImportedImage>()
  const { editor, media } = open(vi.fn(() => downloaded.promise), false)
  paste(editor, { 'text/plain': 'https://exemplo.org/teste.svg' })
  expect(editor.view.dom.querySelector('[role=status]')?.textContent).toBe('Inserindo conteúdo…')
  editor.commands.insertContent('digitado')
  editor.commands.setTextSelection('AdigitadoB'.length + 1)
  downloaded.resolve(asset)
  await media.flush()
  const [before, picture, after] = editor.state.doc.firstChild!.content.content
  expect([before.text, picture.type.name, after.text]).toEqual(['A', 'image', 'digitadoB'])
  expect(editor.state.selection.$from.parentOffset).toBe(editor.state.doc.firstChild!.content.size)
  expect(editor.view.dom.querySelector('[role=status]')).toBe(null)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.textContent).toBe('AdigitadoB')
})

it('mantém a ordem de duas imagens coladas enquanto a primeira ainda está carregando', async () => {
  const first = deferred<ImportedImage>()
  const second = { ...asset, alt: 'Dois' }
  const importer = vi.fn(async () => asset).mockImplementationOnce(() => first.promise).mockResolvedValueOnce(second)
  const { editor, media } = open(importer, false)
  paste(editor, { 'text/plain': '/home/renata/Área de trabalho/um.png' })
  paste(editor, { 'text/uri-list': 'file:///tmp/dois.png' })
  first.resolve(asset)
  await media.flush()
  const images = editor.state.doc.firstChild!.content.content.filter(n => n.type.name === 'image')
  expect(images.map(i => i.attrs.alt)).toEqual(['Anexo', 'Dois'])
  expect(importer.mock.calls).toEqual([[{ kind: 'file', path: '/home/renata/Área de trabalho/um.png' }],
    [{ kind: 'file', path: 'file:///tmp/dois.png' }]])
})

it('preserva texto formatado, lista, imagem opaca e legenda ao gravar e reabrir HTML misto', async () => {
  const { editor, media, importImage } = open()
  const source = 'https://exemplo.org/media/download?id=3'
  paste(editor, { 'text/html': '<ul><li><p><strong>Lista rica</strong></p><p><img src="' +
    source + '" alt="Diagrama" width="17" height="9"></p><p>Brilho</p></li></ul>' })
  await media.flush()
  expect(importImage.mock.calls).toEqual([[{ kind: 'url', url: source }]])
  const rich = editor.view.dom
  expect(rich.querySelector('li strong')?.textContent).toBe('Lista rica')
  const diagram = rich.querySelector('li img[alt="Diagrama"]')
  expect(diagram).toBeTruthy()
  expect(diagram?.getAttribute('width')).toBe(null)
  expect(diagram?.getAttribute('height')).toBe(null)
  expect(rich.querySelector('li a')?.textContent).toBe(source)
  const md = serializeMarkdown(editor.state.doc)
  const json = parseMarkdown(md)
  expect(JSON.stringify(json)).toContain(asset.src)
  expect(JSON.stringify(json)).toContain('Diagrama')
})

it('aplica o filtro depois de importar o anexo, conservando a imagem e desfazendo em um passo', async () => {
  const download = deferred<ImportedImage>()
  const { editor, media, notify } = open(vi.fn(() => download.promise), false)
  const { doc, selection } = editor.state
  const html = '<ul><li><p><strong><mark data-color="#ffe082">Item</mark></strong></p>' +
    '<p><img src="https://exemplo.org/media/download?id=3" alt="Mapa"></p></li></ul>'
  requestPaste(editor.view, { ...defaultPasteOptions, highlight: false }, async () => paste(editor, { 'text/html': html }), notify)
  expect(editor.state.doc.eq(doc)).toBe(true)
  download.resolve(asset)
  await media.flush()
  expect(notify).not.toHaveBeenCalled()
  expect(editor.view.dom.querySelector('li strong')?.textContent).toBe('Item')
  expect(editor.view.dom.querySelector('mark')).toBeNull()
  expect(editor.view.dom.querySelector('li img[alt="Mapa"]')).toBeTruthy()
  expect(serializeMarkdown(editor.state.doc)).toContain(asset.src)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(editor.state.selection.eq(selection)).toBe(true)
})

it('mantém o trecho selecionado quando a imagem falha, avisa e permite tentar novamente', async () => {
  const issue = new Error('Imagem inválida')
  const downloaded = deferred<ImportedImage>()
  const { editor, media, notify } = open(vi.fn(async () => asset).mockImplementationOnce(() => downloaded.promise), false)
  editor.commands.setTextSelection({ from: 1, to: 3 })
  paste(editor, { 'text/plain': '/tmp/teste.jpg' })
  const saving = expect(media.flush()).rejects.toThrow('Imagem inválida')
  downloaded.reject(issue)
  await saving
  expect(editor.state.doc.textContent).toBe('AB')
  expect(notify).toHaveBeenCalledWith(issue)
  paste(editor, { 'text/plain': '/tmp/teste.jpg' })
  await media.flush()
  expect(editor.view.dom.querySelector('img')).toBeTruthy()
  expect(editor.state.doc.textContent).toBe('')
})

it('insere cartão para link isolado do YouTube, e respeita URLs normais e blocos de código', async () => {
  const { editor, media, importImage } = open()
  paste(editor, { 'text/plain': 'https://youtu.be/aqz-KE-bpKQ?t=12' })
  await media.flush()
  expect(editor.view.dom.querySelector('figure')?.dataset.videoId).toBe('aqz-KE-bpKQ')
  expect(editor.view.dom.querySelector('figure a')?.getAttribute('href')).toBe('https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=12s')
  editor.commands.setContent('<pre><code>x</code></pre>')
  editor.commands.setTextSelection(2)
  paste(editor, { 'text/plain': 'https://youtu.be/aqz-KE-bpKQ' })
  expect(editor.state.doc.textContent).toBe('xhttps://youtu.be/aqz-KE-bpKQ')
  editor.commands.setContent('<p></p>')
  paste(editor, { 'text/plain': 'https://exemplo.org/documento' })
  expect(editor.state.doc.textContent).toBe('https://exemplo.org/documento')
  expect(editor.state.doc.firstChild!.firstChild!.marks[0]?.attrs.href).toBe('https://exemplo.org/documento')
  expect(importImage).not.toHaveBeenCalled()
})

it('mantém o instante e a opção de reiniciar ao colar um cartão do YouTube copiado de outra nota', async () => {
  const { editor: source } = open()
  const attrs = { videoId: 'aqz-KE-bpKQ', title: 'Aula', start: 191, resume: false }
  source.commands.setContent({ type: 'doc', content: [{ type: 'youtubeCard', attrs }] })
  const { dom } = source.view.serializeForClipboard(NodeSelection.create(source.state.doc, 0).content())
  const { editor, media, importImage } = open(undefined, false, false)
  paste(editor, { 'text/html': dom.innerHTML })
  await media.flush()
  expect(editor.state.doc.child(1).attrs).toMatchObject(attrs)
  expect(importImage).not.toHaveBeenCalled()
})

it('cola endereços no meio do texto com pontuação, destino HTTPS para www e uma única operação de desfazer', () => {
  const { editor } = open()
  const text = 'Ver (https://exemplo.org/wiki/A_(B)), depois www.example.org/guia.'
  paste(editor, { 'text/plain': text })
  const doc = editor.state.doc
  const links = doc.firstChild!.content.content.filter(node => node.marks.some(mark => mark.type.name === 'link'))
  expect(links.map(node => [node.text, node.marks[0].attrs.href])).toEqual([
    ['https://exemplo.org/wiki/A_(B)', 'https://exemplo.org/wiki/A_(B)'],
    ['www.example.org/guia', 'https://www.example.org/guia'],
  ])
  expect(doc.textContent).toBe('A' + text + 'B')
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.textContent).toBe('AB')
})

it.each([true, false])('colar o endereço de uma miniatura oficial respeita a preferência de cartão (%s)', async cards => {
  const { editor, media, importImage } = open(undefined, false, cards)
  editor.commands.setContent('<p></p>')
  const url = 'https://img.youtube.com/vi/aqz-KE-bpKQ/maxresdefault.jpg'
  paste(editor, { 'text/plain': url })
  await media.flush()
  if (cards) {
    expect(editor.view.dom.querySelector('figure.youtube-card')?.getAttribute('data-video-id')).toBe('aqz-KE-bpKQ')
    expect(importImage).not.toHaveBeenCalled()
  } else {
    expect(importImage).toHaveBeenCalledWith({ kind: 'url', url })
    expect(editor.state.doc.firstChild!.firstChild!.attrs.src).toBe(asset.src)
  }
})

it('colar um endereço sobre uma palavra conserva o rótulo e sua formatação', () => {
  const { editor } = open()
  editor.commands.setContent('<p>Visite <strong>o site</strong>.</p>')
  editor.commands.setTextSelection({ from: 8, to: 14 })
  paste(editor, { 'text/plain': 'www.example.org/guia' })
  expect(editor.state.doc.textContent).toBe('Visite o site.')
  const label = editor.state.doc.firstChild!.child(1)
  expect(label.text).toBe('o site')
  expect(label.marks.find(mark => mark.type.name === 'link')?.attrs.href).toBe('https://www.example.org/guia')
  expect(label.marks.some(mark => mark.type.name === 'bold')).toBe(true)
})

it('cola o endereço de um navegador mesmo quando só o tipo URI está disponível', () => {
  const { editor, importImage } = open()
  const url = 'https://example.org/manual?secao=1#resumo'
  paste(editor, { 'text/uri-list': url })
  expect(editor.state.doc.textContent).toBe('A' + url + 'B')
  expect(editor.state.doc.firstChild!.child(1).marks[0].attrs.href).toBe(url)
  expect(importImage).not.toHaveBeenCalled()
})

it('interpreta o link e o código quando a origem envia apenas text/markdown', async () => {
  const { editor, media } = open()
  editor.commands.setContent('<p></p>')
  paste(editor, { 'text/markdown': 'Veja www.example.org/guia e `https://example.org/codigo`.' })
  await media.flush()
  const inline = editor.state.doc.firstChild!.content.content
  expect(inline.find(n => n.text === 'www.example.org/guia')?.marks[0].attrs.href).toBe('https://www.example.org/guia')
  expect(inline.find(n => n.text === 'https://example.org/codigo')?.marks.map(mark => mark.type.name)).toEqual(['code'])
})

it('um novo endereço sobre parte de um hiperlink altera só o destino do rótulo selecionado', () => {
  const { editor } = open()
  editor.commands.setContent('<p><a href="https://example.org/anterior">antigo manual</a></p>')
  editor.commands.setTextSelection({ from: 8, to: 14 })
  paste(editor, { 'text/plain': 'https://example.org/novo' })
  expect(editor.state.doc.firstChild!.content.content.map(node => [node.text, node.marks[0]?.attrs.href])).toEqual([
    ['antigo ', 'https://example.org/anterior'], ['manual', 'https://example.org/novo'],
  ])
})

it('a colagem interna e a colagem como texto simples conservam os endereços literais no documento', () => {
  const { editor } = open()
  const url = 'https://example.org/guia'
  paste(editor, { 'text/html': '<p data-pm-slice="0 0 []">' + url + '</p>', 'text/plain': url })
  // pasteText is ProseMirror's explicit plain-text paste entry point.
  editor.view.pasteText(url, new Event('paste') as ClipboardEvent)
  expect(editor.state.doc.textContent).toContain(url + url)
  expect(editor.state.doc.rangeHasMark(0, editor.state.doc.content.size, editor.schema.marks.link)).toBe(false)
})

it('cola referências do Markdown de uma conversa com títulos, rótulos e exemplos de código', async () => {
  const { editor, media } = open()
  editor.commands.setContent('<p></p>')
  const url = 'https://example.org/manual'
  const text = '## Documentação\n\nLeia [o **manual**][1], [o resumo](http://www.example.org/resumo) e www.example.org/guia.\n\n' +
    '`[literal](https://example.org/codigo)`\n\n```txt\n[amostra][1]\n```\n\n[1]: ' + url
  paste(editor, { 'text/plain': text })
  await media.flush()
  const doc = editor.state.doc
  expect(doc.firstChild!.type.name).toBe('heading')
  const paragraph = doc.child(1)
  const links = paragraph.content.content.filter(node => node.marks.some(mark => mark.type.name === 'link'))
  expect(links.map(node => [node.text, node.marks.find(mark => mark.type.name === 'link')!.attrs.href])).toEqual([
    ['o ', url], ['manual', url], ['o resumo', 'http://www.example.org/resumo'], ['www.example.org/guia', 'https://www.example.org/guia'],
  ])
  expect(links[1].marks.some(mark => mark.type.name === 'bold')).toBe(true)
  expect(doc.child(2).firstChild!.text).toBe('[literal](https://example.org/codigo)')
  expect(doc.child(2).firstChild!.marks.map(mark => mark.type.name)).toEqual(['code'])
  expect(doc.lastChild!.type.name).toBe('codeBlock')
  expect(doc.lastChild!.textContent).toBe('[amostra][1]')
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
})

it('preserva destinos explícitos e código e reconhece URL em texto formatado junto de uma imagem colada', async () => {
  const { editor, media } = open(undefined, false)
  const url = 'https://exemplo.org/completo'
  paste(editor, { 'text/html': '<p><a href="https://example.org/real">' + url + '</a> <code>' + url + '</code> Veja ' +
    'https://exemplo.org/<strong>completo</strong>. <img src="https://example.org/mapa.png"></p>' })
  await media.flush()
  const doc = editor.state.doc
  const link = (text: string) => doc.firstChild!.content.content.filter(node => node.text === text)
    .map(node => node.marks.find(mark => mark.type.name === 'link')?.attrs.href)
  expect(link(url)).toEqual(['https://example.org/real', undefined])
  expect(link('https://exemplo.org/')).toEqual([url])
  expect(link('completo')).toEqual([url])
  expect(doc.firstChild!.content.content.find(node => node.text === 'completo')?.marks.some(mark => mark.type.name === 'bold')).toBe(true)
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
})

it('não abre arquivo local apontado por um HTML externo, e reaproveita anexos do ArvoTsuki', async () => {
  const { editor, media, importImage } = open()
  paste(editor, { 'text/html': '<p><img src="file:///tmp/segredo.png" alt="descrição"></p>' })
  await media.flush()
  expect(editor.state.doc.textContent).toContain('descrição')
  paste(editor, { 'text/html': '<p><img src="' + asset.src + '" alt="existente"></p>' })
  await media.flush()
  expect(editor.view.dom.querySelector('img')?.getAttribute('alt')).toBe('existente')
  expect(importImage).not.toHaveBeenCalled()
})

it.each([
  ['/imagens/mapa.png', 'text/uri-list'],
  ['../imagens/mapa.png', 'text/x-moz-url'],
])('encontra o endereço da imagem arrastada com src relativo %s', async (src, type) => {
  const { editor, media, importImage } = open()
  const source = 'https://exemplo.org/imagens/mapa.png?escala=2'
  const article = 'https://exemplo.org/artigo'
  const fields: Record<string, string> = {
    'text/html': '<a href="' + article + '"><img src="' + src + '" alt="Mapa"></a>',
    'text/uri-list': article,
    [type]: type === 'text/x-moz-url' ? source + '\nMapa' : article + '\r\n' + source,
  }
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 1, inside: -1, affinity: 1 })
  const event = new Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: { getData: (field: string) => fields[field] ?? '', files: [] } })
  editor.view.dom.dispatchEvent(event)
  await media.flush()
  expect(importImage).not.toHaveBeenCalled()
  const picture = editor.state.doc.firstChild!.content.content.find(node => node.type.name === 'image')!
  expect(picture.attrs).toMatchObject({ src: source, alt: 'Mapa' })
  expect(picture.marks[0].attrs.href).toBe(article)
})

it('ignora o endereço da página e caminhos locais ao procurar a origem de uma imagem relativa', async () => {
  const { editor, media, importImage } = open()
  paste(editor, {
    'text/html': '<img src="/img/mapa.png" alt="Mapa">',
    'text/uri-list': 'file:///tmp/img/mapa.png\r\nhttps://exemplo.org/pagina/mapa.png',
  })
  await media.flush()
  expect(importImage).not.toHaveBeenCalled()
  expect(editor.state.doc.textContent).toContain('Mapa')
})

it('mantém mídia do Joplin e links misturados em uma só colagem, mesmo com um recurso ausente', async () => {
  const id = 'a'.repeat(32), missing = 'b'.repeat(32), alt = 'c'.repeat(32) + '.png'
  const video = 'https://youtu.be/aqz-KE-bpKQ'
  const { editor, media, importImage, notify } = open(vi.fn(async (source: ImageImportSource) => {
    if (source.kind === 'joplin' && source.id === missing) throw Error('Recurso ausente')
    return asset
  }))
  paste(editor, { 'text/html': `<p><strong>Título</strong></p><ul><li>Item
    <img src=":/${id}" alt="${alt}" width="250" height="125"><img src=":/${id}" alt="Repetida">
    <span class="not-loaded-image-resource" data-resource-id="${missing}" data-original-alt="Diagrama ausente"><img src="data:image/svg+xml;utf8,unavailable"></span>
    </li></ul><p><a href="${video}">Assistir aqui</a></p><p>Veja <a href="${video}">o tutorial</a> também.</p>` })
  await media.flush()
  expect(importImage.mock.calls).toEqual([[{ kind: 'joplin', id }], [{ kind: 'joplin', id: missing }]])
  expect(notify.mock.calls[0][0].message).toContain('Recurso ausente')
  const html = editor.view.dom
  expect(html.querySelector('strong')?.textContent).toBe('Título')
  expect(html.querySelectorAll('li img[data-page-image]')).toHaveLength(2)
  expect(html.querySelector('li img')?.getAttribute('width')).toBe('250')
  expect(html.querySelector('li img')?.getAttribute('height')).toBeNull()
  expect(html.querySelector('li')?.textContent).toContain('Diagrama ausente')
  expect(html.querySelectorAll('figure')).toHaveLength(1)
  expect(html.querySelector('figure')?.dataset.title).toBe('Assistir aqui')
  expect(html.querySelector('p a')?.textContent).toBe('o tutorial')
  const snapshot = editor.state.doc.toJSON()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.textContent).toBe('AB')
  expect(editor.commands.redo()).toBe(true)
  expect(editor.state.doc.toJSON()).toEqual(snapshot)
})

it('respeita a opção de miniatura em linhas HTML com quebras, iframe e código', async () => {
  const video = 'https://youtu.be/aqz-KE-bpKQ?t=3m11s'
  const embed = 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?start=372'
  const content = `<p>antes<br>${video}<br>depois<br><code>${video}</code></p><ul><li><iframe src="${embed}" title="Aula"></iframe></li></ul>`
  for (const cards of [true, false]) {
    const { editor, media, importImage } = open(undefined, false, cards)
    paste(editor, { 'text/html': content })
    await media.flush()
    expect(importImage).not.toHaveBeenCalled()
    expect(editor.view.dom.querySelectorAll('figure')).toHaveLength(cards ? 2 : 0)
    expect(editor.view.dom.querySelector(cards ? 'li figure' : 'li a')).toBeTruthy()
    if (cards) {
      expect([...editor.view.dom.querySelectorAll('figure a')].map(link => link.getAttribute('href'))).toEqual([
        'https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=191s', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=372s',
      ])
    } else {
      expect(editor.view.dom.querySelector('p a')?.getAttribute('href')).toBe(video)
      expect(editor.view.dom.querySelector('li a')?.getAttribute('href')).toBe(embed)
    }
    expect(editor.view.dom.querySelector('code')?.textContent).toBe(video)
  }
})

it.each([true, false])('guarda as imagens e os destinos de uma conversa HTML (cartões %s)', async cards => {
  const { editor, media, importImage } = open(undefined, false, cards)
  editor.commands.setContent('<p></p>')
  const video = 'https://youtu.be/aqz-KE-bpKQ'
  const poster = 'https://i.ytimg.com/vi_webp/aqz-KE-bpKQ/hqdefault.webp'
  const src = 'https://cdn.exemplo.org/planta.png', article = 'https://exemplo.org/artigo'
  paste(editor, { 'text/html': '<div><p><a href="' + video + '"><img src="' + src + '" alt="Imagem"></a> '
    + '<a href="' + video + '?t=191"><b>Construir uma planta</b></a></p><p><img src="' + poster + '" alt="Aula avulsa"></p>'
    + '<p>Leia <a href="' + article + '"><img src="' + poster + '" alt="Artigo"></a> hoje.</p>'
    + '<h2>Compare <a href="' + video + '"><img src="' + src + '" alt="Captura"></a> amanhã</h2></div>' })
  await media.flush()
  const doc = editor.state.doc
  const { dom } = editor.view
  expect(importImage.mock.calls.map(([input]) => input)).toEqual(expect.arrayContaining([
    { kind: 'url', url: src }, { kind: 'url', url: poster },
  ]))
  expect(dom.querySelectorAll('figure')).toHaveLength(cards ? 2 : 0)
  if (cards) {
    expect([...dom.querySelectorAll('figure')].map(el => el.dataset.title)).toEqual(['Construir uma planta', 'Aula avulsa'])
    expect(doc.firstChild?.attrs.start).toBe(191)
  } else expect(doc.firstChild!.firstChild!.marks[0].attrs.href).toBe(video)
  for (const [alt, dest, origin] of [['Artigo', article, poster], ['Captura', video, src]]) {
    const picture = dom.querySelector('img[alt="' + alt + '"]')!
    expect(picture.closest('a')?.getAttribute('href')).toBe(dest)
    expect(picture.getAttribute('data-source-url')).toBe(origin)
    expect(picture.getAttribute('src')).toContain('folio-asset://')
  }
  expect(dom.querySelector('h2')?.textContent).toBe('Compare  amanhã')
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
})

it('usa a legenda de uma figura como título do vídeo sem baixar a imagem do clipboard', async () => {
  const { editor, media, importImage } = open()
  const video = 'https://youtu.be/aqz-KE-bpKQ'
  paste(editor, { 'text/html': '<p>Começo</p><figure><a href="' + video + '"><img src="https://cdn.exemplo.org/preview.png"></a>'
    + '<figcaption>Aula de desenho</figcaption></figure><p>Fim</p>' })
  await media.flush()
  expect(editor.view.dom.querySelector('figure')?.dataset.title).toBe('Aula de desenho')
  expect(importImage).not.toHaveBeenCalled()
  expect(editor.state.doc.textContent).toContain('Fim')
})

it('mantém os bytes da foto correspondente quando um pôster anterior vira cartão', async () => {
  const { editor, media, importImage } = open()
  const files = ['poster', 'foto'].map((name, i) => {
    const bytes = Uint8Array.of(i + 1)
    const file = new File([bytes], name + '.png', { type: 'image/png' })
    return Object.assign(file, { arrayBuffer: async () => bytes.buffer })
  })
  paste(editor, { 'text/html': '<p><a href="https://youtu.be/aqz-KE-bpKQ"><img src="blob:poster"></a></p>'
    + '<p><img src="blob:foto" data-source-url="https://exemplo.org/nao-verificada" alt="Foto local"></p>' }, files)
  await media.flush()
  expect(editor.view.dom.querySelector('figure')).toBeTruthy()
  expect(editor.view.dom.querySelector('img[alt="Foto local"]')).toBeTruthy()
  expect(editor.view.dom.querySelector('img[data-source-url]')).toBeNull()
  expect(importImage.mock.calls).toEqual([[{ kind: 'bytes', name: 'foto.png', bytes: Uint8Array.of(2) }]])
})

it('importa o SVG vetorial de uma conversa junto com texto, legenda e hiperlink, mesmo quando o clipboard oferece PNG', async () => {
  const { editor, media, importImage } = open(undefined, false)
  const html = '<article><p><strong>Desenho</strong></p><figure><a href="https://exemplo.org/mapa"><svg viewBox="0 0 12 8">'
    + '<title>Seção A</title><defs><linearGradient id="t"><stop stop-color="red"/></linearGradient></defs>'
    + '<rect width="8" height="6" fill="url(#t)"/></svg></a><figcaption>Medidas em metros</figcaption></figure>'
    + '<p><a href="https://exemplo.org/ref"><svg aria-hidden="true"><path d="M0 0h1"/></svg>Fonte</a></p>'
    + '<button><svg><path d="M0 0h2"/></svg>Copiar</button></article>'
  paste(editor, { 'text/html': html }, [new File(['bitmap'], 'preview.png', { type: 'image/png' })])
  await media.flush()
  expect(importImage).toHaveBeenCalledTimes(1)
  const input = importImage.mock.calls[0][0]
  expect(input.kind).toBe('bytes')
  if (input.kind !== 'bytes') return
  const xml = new DOMParser().parseFromString(new TextDecoder().decode(input.bytes), 'image/svg+xml')
  expect(xml.documentElement.namespaceURI).toBe('http://www.w3.org/2000/svg')
  expect(xml.querySelector('rect')?.getAttribute('fill')).toBe('url(#t)')
  const dom = editor.view.dom
  expect(dom.querySelector('a[href="https://exemplo.org/mapa"] img[data-page-image]')?.getAttribute('alt')).toBe('Seção A')
  expect(dom.querySelector('strong')?.textContent).toBe('Desenho')
  expect(dom.querySelector('a[href="https://exemplo.org/ref"]')?.textContent).toBe('Fonte')
  expect(dom.textContent).toContain('Medidas em metros')
  expect(dom.querySelector('svg')).toBeNull()
})

it('recupera fontes de painéis, figuras responsivas e imagens lazy e mantém a descrição de um canvas sem pixels', async () => {
  const { editor, media, importImage } = open(undefined, false)
  const cdn = 'https://imagens.exemplo.org/'
  paste(editor, { 'text/html': '<base href="' + cdn + '"><figure style="background-image:url(/painel.svg)">'
    + '<figcaption>Legenda do painel</figcaption></figure><picture><source type="image/svg+xml" srcset="/menor.svg 1x,/maior.svg 2x">'
    + '<img alt="Vetor adaptável" src="/fallback.png"></picture>'
    + '<img src="blob:unavailable" data-src="' + cdn + 'lazy.svg" alt="Carregamento tardio">'
    + '<canvas aria-label="Gráfico indisponível"></canvas><p style="background-image:url(https://exemplo.org/papel.png)">Fim</p>' })
  await media.flush()
  expect(importImage.mock.calls.map(call => call[0])).toEqual(['painel.svg', 'maior.svg', 'lazy.svg']
    .map(name => ({ kind: 'url', url: cdn + name })))
  expect(editor.view.dom.querySelectorAll('img[data-page-image]')).toHaveLength(3)
  expect(editor.view.dom.textContent).toContain('Legenda do painel')
  expect(editor.view.dom.textContent).toContain('Gráfico indisponível')
})

it('usa o arquivo alternativo de picture se o vetor exigir acesso e conserva o link da figura', async () => {
  const { editor, media, importImage, notify } = open(vi.fn(async (input: ImageImportSource) => {
    if (input.kind === 'url' && input.url.endsWith('.svg')) throw Error('Imagem indisponível')
    return asset
  }), false)
  paste(editor, { 'text/html': '<base href="https://exemplo.org/conversas/"><a href="artigo"><picture>'
    + '<source type="image/svg+xml" srcset="/diagrama.svg"><img alt="Mapa" src="/publico.png"></picture></a>' })
  await media.flush()
  expect(importImage.mock.calls.map(call => call[0])).toEqual([
    { kind: 'url', url: 'https://exemplo.org/diagrama.svg' }, { kind: 'url', url: 'https://exemplo.org/publico.png' },
  ])
  expect(editor.view.dom.querySelector('a[href="https://exemplo.org/conversas/artigo"] img[alt="Mapa"]')).toBeTruthy()
  expect(notify).not.toHaveBeenCalled()
})

it('cola o bitmap fornecido para um painel canvas no lugar correto do texto', async () => {
  const { editor, media, importImage } = open(undefined, false)
  const bytes = Uint8Array.of(1, 2)
  const file = Object.assign(new File([bytes], 'painel.png', { type: 'image/png' }), { arrayBuffer: async () => bytes.buffer })
  paste(editor, { 'text/html': '<p>Antes <canvas aria-label="Gráfico de exemplo"></canvas> depois.</p>' }, [file])
  await media.flush()
  expect(importImage.mock.calls).toEqual([[{ kind: 'bytes', bytes, name: 'painel.png' }]])
  const line = editor.view.dom.querySelector('p')
  expect(line?.querySelector('img[alt="Gráfico de exemplo"]')).toBeTruthy()
  expect(line?.textContent).toContain('Antes  depois.')
})

it('prefere a formatação HTML quando o src blob é acompanhado pelo ID de recurso do Joplin', async () => {
  const { editor, media, importImage } = open()
  const id = '1'.repeat(32)
  paste(editor, {
    'text/html': `<p><mark>Original</mark><img src="blob:inacessível" data-resource-id="${id}" alt="Planta"></p>`,
    'text/plain': `Original ![Planta](:/${id})`,
  })
  await media.flush()
  expect(editor.view.dom.querySelector('mark')?.textContent).toBe('Original')
  expect(editor.view.dom.querySelector('img[alt="Planta"]')).toBeTruthy()
  expect(importImage.mock.calls).toEqual([[{ kind: 'joplin', id }]])
})

it('resolve um nome Joplin entre quebras HTML e conserva o mesmo nome em uma frase e em código', async () => {
  const { editor, media, importImage } = open()
  const id = '3'.repeat(32), name = id + '.png'
  paste(editor, { 'text/html': `<div>Antes<br><span>${name}</span><br>Veja <b>${name}</b> aqui.</div><pre>${name}</pre>` })
  await media.flush()
  expect(importImage.mock.calls).toEqual([[{ kind: 'joplin', id, filename: name }]])
  expect(editor.view.dom.querySelector('img[data-page-image]')?.getAttribute('alt')).toBe(name)
  expect(editor.view.dom.querySelector('strong')?.textContent).toBe(name)
  expect(editor.view.dom.querySelector('pre')?.textContent).toBe(name)
})

it('cola a grade HTML do Office com medidas absolutas, mesclas e o conteúdo da seleção', async () => {
  const { editor, media, importImage } = open()
  paste(editor, {
    'text/html': '<p>Início</p><table><caption>Resumo</caption><colgroup><col style="width:1in"><col width="140"></colgroup>' +
      '<tr style="height:30pt"><th colspan="2"><b>Total</b></th></tr>' +
      '<tr><td align="right"><p><img src="https://exemplo.org/dado.png" alt="Dado"></p></td><td rowspan="2">B</td></tr>' +
      '<tr><td>C</td></tr></table><p>Fim</p>',
  })
  await media.flush()
  const grid = editor.view.dom.querySelector('table')!
  expect(grid.querySelector('th strong')?.textContent).toBe('Total')
  expect(grid.querySelector('td img[alt="Dado"]'), grid.outerHTML).toBeTruthy()
  expect(importImage).toHaveBeenCalledOnce()
  expect(editor.state.doc.textContent).toContain('Resumo')
  expect(editor.state.doc.textContent).toMatch(/Início.*Fim/s)
  const md = serializeMarkdown(editor.state.doc)
  expect(md).toContain('data-row-height="40"')
  expect(md).toContain('data-colwidth="96,140"')
  expect(md).toContain('colspan="2"')
  expect(md).toContain('rowspan="2"')
  expect(md).toContain(asset.src)
  expect(editor.state.schema.nodeFromJSON(parseMarkdown(md)).eq(editor.state.doc)).toBe(true)
})

it('preserva como texto a grade HTML que ultrapassa os limites do editor', async () => {
  const { editor, media } = open()
  paste(editor, { 'text/html': '<table><tr><td colspan="9999">Antes</td><td>Depois</td></tr></table>' })
  await media.flush()
  expect(editor.view.dom.querySelector('table')).toBeNull()
  expect(editor.state.doc.textContent, editor.view.dom.outerHTML).toContain('Antes\tDepois')
})

it('reconhece a tabela de um editor Markdown incluindo as mídias e formatações de suas células', async () => {
  const { editor, media, importImage } = open(undefined, false)
  const resource = 'a'.repeat(32)
  paste(editor, {
    'text/markdown': '| Mapa | Rótulo |\n| --- | --- |\n| ![Figura](:/' + resource + ') | **Oeste** |\n' +
      '| [Outro.png](:/' + resource + ') | Leste |',
    'text/html': '<div class="cm-line">| Mapa | Rótulo |</div>',
  })
  await media.flush()
  expect(importImage).toHaveBeenCalledExactlyOnceWith({ kind: 'joplin', id: resource })
  expect(editor.view.dom.querySelector('td img[alt="Figura"]'), editor.view.dom.outerHTML).toBeTruthy()
  expect(editor.view.dom.querySelector('td img[alt="Outro.png"]')).toBeTruthy()
  expect(editor.view.dom.querySelector('td strong')?.textContent).toBe('Oeste')
})

it.each(['markdown', 'editor', 'linhas achatadas'])('cola a grade do Obsidian por %s com alinhamentos, aliases e barras escapadas', async format => {
  const { editor, media, importImage } = open()
  editor.commands.setContent('<p></p>')
  const lines = ['Nota | Detalhe | Valor', ':-- | :--: | --:', '[[Mapa\\|Região]] | **A \\| B** | [Ficha](Pasta/Ficha.md#Resumo)']
  const highlighted = '<div class="markdown-source-view"><div class="cm-content">' +
    lines.map(line => '<div class="cm-line"><span>' + line + '</span></div>').join('') + '</div></div>'
  const data = format === 'markdown' ? { 'text/markdown': lines.join('\n'), 'text/plain': 'Grade', 'text/html': '<span>Grade</span>' } :
    { 'text/plain': format === 'editor' ? '' : lines.join(' '), 'text/markdown': '', 'text/html': highlighted }
  paste(editor, data)
  await media.flush()
  const row = [...editor.view.dom.querySelectorAll('td')]
  expect(row.map(c => c.textContent)).toEqual(['[[Mapa|Região]]', 'A | B', '[Ficha](Pasta/Ficha.md#Resumo)'])
  expect(row.map(c => c.getAttribute('align'))).toEqual(['left', 'center', 'right'])
  expect(row[1].querySelector('strong')?.textContent).toBe('A | B')
  expect(editor.view.dom.querySelector('a[href]')).toBeNull()
  expect(importImage).not.toHaveBeenCalled()
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(editor.state.doc))).eq(editor.state.doc)).toBe(true)
})

it('prioriza a tabela renderizada do Obsidian sobre o Markdown alternativo no Live Preview', async () => {
  const { editor, media } = open()
  editor.commands.setContent('<p></p>')
  paste(editor, {
    'text/markdown': '| Fonte |\n| --- |\n| [Página](https://example.org/) |',
    'text/html': '<div class="markdown-source-view"><div class="cm-line"><table><tr><th>Fonte</th></tr>' +
      '<tr style="background:#f0dcbc"><td><a href="https://example.org/">Página</a></td></tr></table></div></div>',
  })
  await media.flush()
  expect(editor.view.dom.querySelector('td a')?.getAttribute('href')).toBe('https://example.org/')
  expect(editor.state.doc.firstChild!.lastChild!.firstChild!.attrs.backgroundColor).toBe('#f0dcbc')
})

it.each(['text/markdown', 'text/plain'])('cola caixas GFM em %s com seus itens mistos, sem interpretar exemplos de código', async format => {
  const { editor, media } = open()
  editor.commands.setContent('<p></p>')
  const source = 'Antes\n\n- [x] **Resolvida**\n- Comum\n  - [ ] Revisar\n\n```\n- [ ] Literal\n```\n\nDepois'
  const colourised = '<pre class="CodeMirror-code"><span class="cm-checkbox">[x]</span></pre>'
  paste(editor, { [format]: source, 'text/html': colourised })
  await media.flush()
  expect(editor.state.doc.firstChild!.textContent).toBe('Antes')
  expect(editor.state.doc.lastChild!.textContent).toBe('Depois')
  expect([...editor.view.dom.querySelectorAll('li[data-checked]')].map(item => item.getAttribute('data-checked'))).toEqual(['true', 'false'])
  expect(editor.view.dom.querySelector('li strong')?.textContent).toBe('Resolvida')
  expect(editor.view.dom.querySelector('pre code')?.textContent).toBe('- [ ] Literal')
})

it('importa uma tabela HTML de checklist embutida na fonte Markdown e reabre os estados', async () => {
  const { editor, media } = open()
  editor.commands.setContent('<p></p>')
  paste(editor, { 'text/plain': '## Resumo\n\n<div class="joplin-table-wrapper"><table><tr><td>' +
    '<ul class="joplin-checklist"><li>Aberta</li><li class="checked"><strong>Feita</strong></li></ul>' +
    '</td></tr></table></div>\n\nDepois' })
  await media.flush()
  expect(editor.view.dom.querySelector('h2')?.textContent).toBe('Resumo')
  const tasks = editor.state.doc.child(1).firstChild!.firstChild!.firstChild!
  expect(tasks.content.content.map(item => item.attrs.checked)).toEqual([false, true])
  expect(editor.state.doc.lastChild!.textContent).toBe('Depois')
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(editor.state.doc))).eq(editor.state.doc)).toBe(true)
})

it.each(['text/plain', 'text/markdown'])('preserva o texto ao redor de tabela HTML em %s e ajusta suas dimensões', async format => {
  const { editor, media } = open()
  editor.commands.setContent('<p></p>')
  Object.defineProperty(editor.view.dom, 'clientWidth', { value: 300 })
  const source = '## Resumo\n\n<div><table style="width:600px"><tr><td width="450">A</td><td width="150">B</td></tr></table></div>' +
    '\n\n```html\n<table><tr><td>Literal</td></tr></table>\n```\n\nDepois'
  paste(editor, { [format]: source })
  await media.flush()
  const doc = editor.state.doc
  expect(doc.content.content.map(n => n.type.name)).toEqual(['heading', 'table', 'codeBlock', 'paragraph'])
  expect(doc.child(1).firstChild!.content.content.map(c => c.attrs.colwidth)).toEqual([[225], [75]])
  expect(doc.child(2).textContent).toContain('<td>Literal</td>')
  expect(doc.lastChild!.textContent).toBe('Depois')
  expect(editor.schema.nodeFromJSON(parseMarkdown(serializeMarkdown(doc))).eq(doc)).toBe(true)
})

it('cola linhas HTML avulsas e não carrega imagens externas encontradas em HTML dentro de Markdown', async () => {
  const { editor, media, importImage } = open()
  editor.commands.setContent('<p></p>')
  paste(editor, { 'text/markdown': '<tr><td>Linha A</td></tr>\n<tr><td>Linha B</td></tr>\n\n' +
    '<div><table><tr><td><img src="https://example.org/item.png"></td></tr></table></div>' })
  await media.flush()
  expect(editor.state.doc.firstChild!.type.name).toBe('table')
  expect(editor.state.doc.firstChild!.childCount).toBe(2)
  expect(editor.state.doc.lastChild!.type.name).toBe('rawMarkdown')
  expect(importImage).not.toHaveBeenCalled()
})

it.each([false, true])('cola alturas explícitas só nas linhas inteiras e desfaz tudo em um passo, com mídia %s', async withMedia => {
  const { editor, media } = open(undefined, false)
  editor.commands.setContent('<table><tr data-row-height="32"><td>A</td><td>B</td></tr>' +
    '<tr data-row-height="48"><td>C</td><td>D</td></tr></table>')
  const initial = editor.state.doc
  const cells = () => [...editor.view.dom.querySelectorAll('td')]
  const heights = () => editor.state.doc.firstChild!.content.content.map(row => row.attrs.rowHeight)
  const place = (index: number) => editor.commands.setTextSelection(editor.view.posAtDOM(cells()[index], 0) + 1)
  const picture = withMedia ? '<img alt="Imagem" src="https://example.org/item.png">' : ''
  place(0)
  paste(editor, { 'text/html': '<table><tr height="90"><td>Nova' + picture + '</td><td>Completa</td></tr>' +
    '<tr><td>Sem altura</td><td>Outra</td></tr></table>' })
  await media.flush()
  expect(heights()).toEqual([90, 48])
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(initial)).toBe(true)
  place(1)
  paste(editor, { 'text/html': '<table><tr height="120"><td>Parcial' + picture + '</td></tr></table>' })
  await media.flush()
  expect(heights()).toEqual([32, 48])
  expect(cells()[0].textContent).toBe('A')
  expect(cells()[1].textContent).toContain('Parcial')
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(initial)).toBe(true)
})

it('cola valores separados por tabulação em células existentes e deixa o texto com recuo como texto', async () => {
  const { editor, media } = open()
  editor.commands.setContent('<p></p>')
  paste(editor, { 'text/plain': 'A\tB\nC\tD' })
  await media.flush()
  expect(editor.view.dom.querySelectorAll('td')).toHaveLength(4)
  editor.commands.setTextSelection(4)
  paste(editor, { 'text/plain': '| X | Y |\n| - | - |\n| 2 | 3 |' })
  expect(editor.view.dom.querySelectorAll('table')).toHaveLength(1)
  expect(editor.state.doc.textContent).toBe('XY23')
  editor.commands.setContent('<p></p>')
  paste(editor, { 'text/plain': '\tprimeiro\n\tsegundo' })
  expect(editor.view.dom.querySelector('table')).toBeNull()
})

it('preenche a célula de destino quando o conteúdo da tabela externa inclui uma imagem', async () => {
  const { editor, media } = open(undefined, false)
  editor.commands.setContent('<table><tr><td><p>Antigo</p></td></tr></table>')
  editor.commands.setTextSelection(4)
  paste(editor, { 'text/html': '<table><tr><td><img src="https://exemplo.org/dado.png" alt="Cópia"></td><td>Onde</td></tr></table>' })
  await media.flush()
  expect(editor.view.dom.querySelectorAll('table')).toHaveLength(1)
  expect(editor.view.dom.querySelector('td img[alt="Cópia"]')).toBeTruthy()
  expect(editor.state.doc.textContent).toBe('Onde')
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.textContent).toBe('Antigo')
})


it('cancelar o lote da área de transferência também descarta a imagem e o texto alternativos', async () => {
  const { editor } = open()
  const fallback = vi.fn(async () => null)
  const read = importedFilesSlice(async () => null, 'arquivo.xcf', fallback)
  expect(await read(editor.state.selection.$from)).toBeNull()
  expect(fallback).not.toHaveBeenCalled()
  const empty = importedFilesSlice(async () => [], 'arquivo.xcf', fallback)
  await empty(editor.state.selection.$from)
  expect(fallback).toHaveBeenCalledOnce()
})
