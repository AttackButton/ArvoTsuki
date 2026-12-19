import { getSchema } from '@tiptap/core'
import { expect, it, vi } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { markdownMediaInput } from '../src/editor/markdown-media-paste'
import { editorExtensions } from '../src/editor/schema'
import type { ImageImportSource } from '../src/shared/api'

const schema = getSchema(editorExtensions())
const resource = 'a'.repeat(32)
const label = 'b'.repeat(32) + '.png'
const local = '../assets/11111111-1111-1111-1111-111111111111.png'
const video = 'https://youtu.be/aqz-KE-bpKQ'

async function read(source: string, cards = true, captions = false) {
  const importImage = vi.fn(async (image: ImageImportSource) => {
    if (image.kind === 'joplin' && image.id !== resource) throw Error('Anexo ausente')
    return { src: local, alt: 'Anexo' }
  })
  const notify = vi.fn()
  const paste = markdownMediaInput(source, { importImage, notify,
    preferences: () => ({ pasteYoutubeCards: cards, includeImageSourceLink: captions }) })
  const slice = await paste!(parseDocument('', schema).resolve(1))
  const doc = schema.topNodeType.create(null, slice!.content)
  doc.check()
  expect(parseDocument(serializeMarkdown(doc), schema).eq(doc)).toBe(true)
  return { doc, importImage, notify }
}

it('conserva uma imagem animada da web em HTML dimensionado e em Markdown com referência', async () => {
  const url = 'https://cdn.example/exemplo.gif?x=1'
  const { doc, importImage } = await read('<img src="' + url + '" height="150" alt="Passos">\n\n' +
    'Veja também ![Sequência][a].\n\n[a]: ' + url)
  expect(importImage).not.toHaveBeenCalled()
  expect(doc.child(0).firstChild?.attrs).toMatchObject({ src: url, height: 150, alt: 'Passos' })
  expect(doc.child(1).child(1).attrs).toMatchObject({ src: url, alt: 'Sequência' })
})

it('preserva a origem de uma imagem guardada ao colar seu Markdown sem dimensões', async () => {
  const sourceUrl = 'https://example.org/mapa.png?tema=claro&v=3'
  const { doc, importImage } = await read('<img src="' + local + '" data-source-url="' +
    sourceUrl.replace('&', '&amp;') + '" alt="Mapa">')
  expect(importImage).not.toHaveBeenCalled()
  expect(doc.firstChild?.firstChild?.attrs).toMatchObject({ src: local, sourceUrl, alt: 'Mapa' })
})

it('preserva a largura relativa ao colar a fonte de uma imagem ou de um cartão do YouTube', async () => {
  const image = await read('<img src="' + local + '" data-width-percent="75">')
  expect(image.doc.firstChild?.firstChild?.attrs.widthPercent).toBe(75)
  const card = serializeMarkdown({ type: 'doc', content: [
    { type: 'youtubeCard', attrs: { videoId: 'aqz-KE-bpKQ', title: 'Aula', widthPercent: 50, start: 191, resume: false } },
  ] })
  const youtube = await read(card)
  expect(youtube.doc.firstChild?.attrs).toMatchObject({ widthPercent: 50, start: 191, resume: false })
  expect(youtube.importImage).not.toHaveBeenCalled()
})

it('cola um link interno com rótulo formatado e destino por referência', async () => {
  const href = 'arvotsuki://note/1648bcfe-0252-45d7-ad8a-ff3856b469b4'
  const { doc, importImage } = await read('Consulte [**o mapa**][mapa].\n\n[mapa]: ' + href)
  expect(doc.firstChild!.child(1).text).toBe('o mapa')
  expect(doc.firstChild!.child(1).marks.map(mark => mark.type.name)).toEqual(expect.arrayContaining(['bold', 'link']))
  expect(doc.type.schema.marks.link.isInSet(doc.firstChild!.child(1).marks)?.attrs.href).toBe(href)
  expect(importImage).not.toHaveBeenCalled()
})

it('converte as referências Markdown e usa o ID de origem mesmo quando nomes e IDs diferem', async () => {
  const source = '![' + label + '][fig]\n\n[Outra.png](:/' + resource + ')\n\n[Vídeo][video]\n\n' +
    '[fig]: :/' + resource + '\n[video]: ' + video + '#t=3m11s'
  const { doc, importImage } = await read(source)
  expect(importImage.mock.calls).toEqual([[{ kind: 'joplin', id: resource }]])
  expect(doc.child(0).firstChild?.attrs).toMatchObject({ src: local, alt: label })
  expect(doc.child(1).firstChild?.attrs).toMatchObject({ src: local, alt: 'Outra.png' })
  expect(doc.child(2).type.name).toBe('youtubeCard')
  expect(doc.child(2).attrs.start).toBe(191)
  expect(doc.childCount).toBe(3)
})

it('cola SVG em data URL no Markdown, preservando bytes UTF-8, percentuais e o rótulo', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text x="50%">Café + chá</text></svg>'
  const uri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg).replace('%25', '%')
  const { doc, importImage } = await read('Antes ![Legenda](' + uri + ') depois.')
  expect(importImage.mock.calls).toEqual([[{ kind: 'bytes', bytes: new TextEncoder().encode(svg) }]])
  expect(doc.firstChild!.child(1).attrs).toMatchObject({ src: local, alt: 'Legenda' })
})

it.each(['\n', ''])('cola um bloco SVG completo e conserva o exemplo em bloco de código (%j)', async separator => {
  const svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8">', '<title>Mapa</title>', '<path d="M1 1L4 4"/>', '</svg>'].join(separator)
  const { doc, importImage } = await read('Figura\n\n' + svg + '\n\n```svg\n' + svg + '\n```')
  expect(importImage).toHaveBeenCalledOnce()
  expect(doc.child(1).firstChild?.attrs).toMatchObject({ alt: 'Mapa', src: local })
  expect(doc.lastChild?.textContent).toBe(svg)
})

it('conserva exemplos de código e converte a linha avulsa pelo nome do anexo', async () => {
  const file = resource + '.png'
  const source = 'Antes\n' + file + '\nDepois\n\n**Observe** ' + file + '\n\n`![' + file + '](:/' + resource + ')`'
  const { doc, importImage } = await read(source)
  expect(importImage.mock.calls).toEqual([[{ kind: 'joplin', id: resource, filename: file }]])
  expect(doc.firstChild!.content.content.map(n => n.type.name)).toEqual(['text', 'image', 'text'])
  expect(doc.child(1).textContent).toBe('Observe ' + file)
  expect(doc.lastChild!.firstChild!.marks[0].type.name).toBe('code')
})

it('conserva texto e imagens disponíveis quando outro recurso fica inacessível', async () => {
  const { doc, importImage, notify } = await read('Antes\n' + label + '\nDepois\n\n' +
    '<img src=":/' + resource + '" width="200" height="100"><img src="file:///tmp/particular.png" alt="Figura ausente">')
  expect(importImage.mock.calls).toEqual([[{ kind: 'joplin', id: 'b'.repeat(32), filename: label }], [{ kind: 'joplin', id: resource }]])
  expect(doc.firstChild!.textContent).toBe('Antes\n' + label + '\nDepois')
  expect(doc.lastChild!.textContent).toBe('Figura ausente')
  expect(doc.lastChild!.firstChild?.attrs).toMatchObject({ src: local, width: 200, height: null })
  expect(notify).toHaveBeenCalledTimes(1)
})

it('importa a miniatura Markdown enviada quando os cartões estão desligados e a transforma em vídeo quando ligados', async () => {
  const poster = 'https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg'
  const source = '[![Aula](' + poster + ')](' + video + ')'
  const { doc, importImage } = await read(source, false)
  expect(importImage.mock.calls).toEqual([[{ kind: 'url', url: poster }]])
  expect(doc.firstChild!.firstChild?.attrs.src).toBe(local)
  expect(doc.firstChild!.firstChild?.marks[0].attrs.href).toBe(video)
  const enabled = await read(source)
  expect(enabled.doc.firstChild?.type.name).toBe('youtubeCard')
  expect(enabled.importImage).not.toHaveBeenCalled()
})

it('identifica a miniatura avulsa oficial e usa a legenda de um link vizinho para o mesmo vídeo', async () => {
  const poster = 'https://img.youtube.com/vi_webp/aqz-KE-bpKQ/mqdefault.webp'
  const source = 'Antes\n\n![Miniatura](' + poster + ')\n\n[![Prévia][fig]](' + video + ') [**Aula de desenho**](' + video + '?t=191)\n\n'
    + '[fig]: https://imagens.exemplo.org/temporaria.png'
  const { doc, importImage } = await read(source)
  expect(importImage).not.toHaveBeenCalled()
  expect(doc.child(1).type.name).toBe('youtubeCard')
  expect(doc.child(1).attrs.videoId).toBe('aqz-KE-bpKQ')
  expect(doc.child(2).attrs).toMatchObject({ title: 'Aula de desenho', start: 191 })
})

it('mantém foto, destino e citação do CDN distintos em parágrafo e título com texto adjacente', async () => {
  const src = 'https://imagens.exemplo.org/mapa.png'
  const article = 'https://leitura.exemplo.org/artigo'
  const source = 'Antes [![mapa](' + src + ')](' + article + ') depois.\n\n'
    + '## Minha [![foto](' + src + ')](' + video + ') da aula'
  const { doc, importImage } = await read(source, true, true)
  expect(importImage).not.toHaveBeenCalled()
  for (const [i, href] of [article, video].entries()) {
    const line = doc.child(i)
    expect(line.type.name).toBe(i ? 'heading' : 'paragraph')
    const pic = line.content.content.find(node => node.type.name === 'image')!
    expect(pic.attrs.src).toBe(src)
    expect(pic.marks[0].attrs.href).toBe(href)
    expect(line.content.content.find(node => node.text === src)?.marks[0].attrs.href).toBe(src)
  }
})
