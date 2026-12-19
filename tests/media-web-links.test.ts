import { getSchema } from '@tiptap/core'
import { expect, it, vi } from 'vitest'
import { mediaInput } from '../src/editor/media-input'
import type { PasteCards } from '../src/editor/pasted-youtube'
import { editorExtensions } from '../src/editor/schema'

const schema = getSchema(editorExtensions())
const context = schema.topNodeType.createAndFill()!.resolve(1)
const video = 'https://youtu.be/aqz-KE-bpKQ'
const pdf = 'https://example.org/guia.pdf'
const image = 'https://example.org/mapa.gif'
const site = 'https://example.org/guia'
const note = 'arvotsuki://note/1648bcfe-0252-45d7-ad8a-ff3856b469b4'

function input(data: Record<string, string>, prefs: PasteCards = {}) {
  const clipboard = { getData: (format: string) => data[format] ?? '' } as DataTransfer
  return mediaInput(clipboard, {
    importImage: vi.fn(), notify: vi.fn(),
    preferences: () => ({
      includeImageSourceLink: false, autoLinkWebUrls: false, pasteYoutubeCards: false, pastePdfCards: false, ...prefs,
    }),
  }, false)
}

it.each(['text/plain', 'text/uri-list'])('mantém URLs de mídias em %s como texto quando cartões e links estão desativados', async type => {
  const read = input({ [type]: video + '\n' + pdf })
  const result = await read!(context)
  expect(result!.content.content.map(node => [node.type.name, node.textContent, node.firstChild!.marks])).toEqual([
    ['paragraph', video, []], ['paragraph', pdf, []],
  ])
})

it.each([
  ['text/html', '<p>' + video + '</p><img src="' + image + '"><p>' + site + ' <a href="' + pdf + '">Guia</a> ' + note + '</p>'],
  ['text/markdown', video + '\n\n![mapa](' + image + ')\n\n' + site + ' [Guia](' + pdf + ') ' + note],
])('preserva imagens, destinos explícitos e links internos entre endereços avulsos em %s', async (type, data) => {
  const result = await input({ [type]: data })!(context)
  const links: string[] = []
  const images: string[] = []
  result!.content.descendants(node => {
    const link = schema.marks.link.isInSet(node.marks)
    if (link) links.push(link.attrs.href)
    if (node.type === schema.nodes.image) images.push(node.attrs.src)
  })
  expect(links).toEqual([pdf, note])
  expect(images).toEqual([image])
  expect(result!.content.firstChild!.textContent).toBe(video)
})

it('preserva o estilo de um endereço sem âncora em HTML e respeita a escolha de cartão PDF', async () => {
  const data = { 'text/html': '<p><strong>' + pdf + '</strong></p>' }
  const result = await input(data)!(context)
  const text = result!.content.firstChild!.firstChild!
  expect(text.text).toBe(pdf)
  expect(text.marks.map(mark => mark.type.name)).toEqual(['bold'])
  const card = await input(data, { pastePdfCards: true })!(context)
  expect(card!.content.firstChild!.type.name).toBe('documentFile')
})

it('respeita cartões independentes mesmo sem links automáticos', async () => {
  const cards = { pasteWebsiteCards: true, pastePdfCards: true, pasteYoutubeCards: true }
  const website = await input({ 'text/plain': site }, cards)!(context)
  expect(website!.content.firstChild!.type.name).toBe('websiteCard')
  const media = await input({ 'text/plain': 'Antes\n\n' + video + '\n\n' + pdf + '\n\nDepois' }, cards)!(context)
  expect(media!.content.content.map(node => node.type.name)).toEqual(['paragraph', 'youtubeCard', 'documentFile', 'paragraph'])
})

it('preserva a escolha de texto comum ao colar URLs com cartões ativados', async () => {
  const cards = { autoLinkWebUrls: true, pasteWebsiteCards: true, pastePdfCards: true, pasteYoutubeCards: true }
  const preserved = (text: string) => '<p><span data-notarium-no-auto-link="true">' + text + '</span></p>'
  const media = await input({ 'text/html': preserved(video) + preserved(pdf) }, cards)!(context)
  expect(media!.content.content.map(node => [node.textContent, node.firstChild!.marks[0].type.name])).toEqual([
    [video, 'noAutoLink'], [pdf, 'noAutoLink'],
  ])
  // An HTML fragment with a plain-text fallback must stay on the rich paste path.
  expect(input({ 'text/html': preserved(image), 'text/plain': image }, cards)).toBeUndefined()
})
