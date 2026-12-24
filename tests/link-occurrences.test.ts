import { expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { indexPage } from '../src/ui/use-link-index'
import { parseDocument } from '../src/editor/codec'
import { documentLinks, documentReferences, LinkCountBadges, linkCountEvent, setLinkCount } from '../src/editor/link-occurrences'
import { editorExtensions } from '../src/editor/schema'
import { type LibraryOccurrence, CARD_HEADING_LIMIT, resolveOccurrence } from '../src/shared/link-occurrences'

const href = 'https://example.org/termo'
it('conta uma ocorrência por trecho mesmo com marcas de fonte e preserva a ordem dentro de células e listas', () => {
  const markdown = [
    '---\nsite: ' + href + '\n---',
    'Antes [um **nome**](' + href + '), depois www.example.org.',
    '- `' + href + '` e [outro](' + href + ')',
    '<table><tr><td><p><a href="' + href + '">Confira</a></p></td></tr></table>',
    '```\n' + href + '\n```',
  ].join('\n\n')
  const doc = parseDocument(markdown)
  const links = documentLinks(doc)
  expect(links.map(link => link.label)).toEqual(['um nome', 'www.example.org', 'outro', 'Confira'])
  for (const link of links) expect(doc.textBetween(link.from, link.to)).toBe(link.label)
})
it('localiza a ocorrência repetida após deslocamento e recusa um trecho ambíguo depois de revisão externa', () => {
  const p = 'Veja [termo](' + href + ')'
  const [first, second] = documentLinks(parseDocument(p + ' na primeira página.\n\n' + p + ' na segunda página.'))
  const row: LibraryOccurrence = { ...second, revision: 'antiga', pageId: '', sourcePath: '', occurrenceNumber: 2, repetitions: 2 }
  const modified = documentLinks(parseDocument('Acrescentado\n\n' + p + ' na primeira página.\n\n' + p + ' na segunda página.'))
  expect(resolveOccurrence(modified, row, 'nova')).toBe(modified[1])
  expect(resolveOccurrence([first, { ...first, from: first.from + 222 }], row, 'nova')).toBeUndefined()
})

it('distingue o arquivo da miniatura, a página que envolve uma imagem e o vídeo do cartão', () => {
  const preview = 'https://cdn.example.org/media/ab1234?size=small'
  const video = 'https://www.youtube.com/watch?v=jQZ12jmwx7w&t=191s'
  const doc = parseDocument([
    '[- YouTube](' + preview + ')',
    '[![Assistir no YouTube](https://i.ytimg.com/vi/jQZ12jmwx7w/hqdefault.jpg)](' + video + ')',
    '[![' + preview + '](' + preview + ')](https://example.org/artigo)[Seguinte](https://example.org/seguinte)',
    '[' + preview + '](https://example.org/fonte)',
    '![Somente uma imagem](' + preview + ')',
  ].join('\n\n'))
  const links = documentLinks(doc)
  expect(links.map(({ href, label }) => [href, label])).toEqual([
    [preview, '- YouTube'], [video, 'Assistir no YouTube'], ['https://example.org/artigo', preview],
    ['https://example.org/seguinte', 'Seguinte'], ['https://example.org/fonte', preview],
  ])
  const card = links[1]
  expect(doc.nodeAt(card.from)?.type.name).toBe('youtubeCard')
  expect(card.to - card.from).toBe(doc.nodeAt(card.from)?.nodeSize)
  const editor = new Editor({ extensions: [...editorExtensions(), LinkCountBadges], content: doc.toJSON() })
  try {
    const onClick = vi.fn()
    editor.view.dom.addEventListener(linkCountEvent, onClick)
    setLinkCount(editor.view, { [video]: 1 })
    const button = editor.view.dom.querySelector<HTMLButtonElement>('.link-card-count')!
    expect(button.dataset.count).toBe('1')
    button.click()
    expect(onClick.mock.calls[0][0].detail).toEqual(card)
    const anchor = button.style.getPropertyValue('position-anchor')
    editor.view.dispatch(editor.state.tr.insertText('Texto anterior ', 1))
    const moved = editor.view.dom.querySelector<HTMLButtonElement>('.link-card-count')!
    expect(moved.style.getPropertyValue('position-anchor')).toBe(anchor)
    moved.click()
    expect(onClick.mock.calls[1][0].detail.from).toBe(card.from + 'Texto anterior '.length)
    setLinkCount(editor.view, null)
    expect(editor.view.dom.querySelector('.link-card-count')).toBeNull()
  } finally { editor.destroy() }
})

it('indexa o destino dos cartões de arquivo remoto e preserva a origem de anexos locais apenas como metadado', () => {
  const doc = parseDocument([
    '<figure data-notarium="media"><a href="https://example.org/aula.mp4">Aula</a></figure>',
    '<figure data-notarium="document"><a href="https://example.org/roteiro.pdf">Roteiro</a></figure>',
    '<figure data-notarium="media" data-source-url="https://example.org/origem.mp3"><a href="../assets/11111111-1111-1111-1111-111111111111.mp3">Cópia</a></figure>',
  ].join('\n\n'))
  expect(documentLinks(doc).map(link => [link.label, link.href])).toEqual([
    ['Aula', 'https://example.org/aula.mp4'], ['Roteiro', 'https://example.org/roteiro.pdf'],
  ])
})

it('preserva o instante de início dos cartões do YouTube no destino e os exclui das mídias locais', () => {
  const url = 'https://www.youtube.com/watch?v=jQZ12jmwx7w'
  const card = (href: string) => '[![Aula](https://i.ytimg.com/vi/jQZ12jmwx7w/hqdefault.jpg)](' + href + ')'
  const doc = parseDocument([url, url + '&t=191s', 'https://youtu.be/jQZ12jmwx7w?t=3m11s', url + '&t=192s'].map(card).join('\n\n'))
  const { links, mediaCards } = documentReferences(doc)
  expect(links.map(link => link.href)).toEqual([url, url + '&t=191s', url + '&t=191s', url + '&t=192s'])
  expect(mediaCards).toEqual([])
})

it('localiza imagens no texto, vídeos e áudios locais sem contar arquivos da web', async () => {
  const image = '11111111-1111-1111-1111-111111111111', video = '22222222-2222-2222-2222-222222222222'
  const copy = '33333333-3333-3333-3333-333333333333', animation = '44444444-4444-4444-4444-444444444444'
  const gif = '../assets/' + animation + '.gif'
  const audio = '55555555-5555-5555-5555-555555555555', recording = '66666666-6666-6666-6666-666666666666'
  const sound = '<figure data-notarium="media"><a href="../assets/' + audio + '.m4a">Áudio</a></figure>'
  const movie = '<figure data-notarium="media"><a href="../assets/' + video + '.webm">Filme</a></figure>'
  const markdown = [
    movie, '# Gráficos', 'Antes [![Mapa](../assets/' + image + '.png)](' + href + ') e ![Fluxo](' + gif + ') depois',
    '<table><tr><td><h3>Detalhe</h3><p><img src="' + gif + '" data-document-id="' + copy + '" alt="Fluxo"></p></td></tr></table>',
    movie, movie.replace('<figure ', '<figure data-document-id="' + copy + '" '),
    sound, sound.replace('<figure ', '<figure data-document-id="' + copy + '" '),
    '<figure data-notarium="media"><a href="../assets/' + recording + '.mp3">Gravação</a></figure>',
    '<figure data-notarium="media"><a href="https://example.org/midia.mp3">Remoto</a></figure>',
    '<figure data-notarium="media"><a href="https://example.org/filme.mp4">Remoto</a></figure>',
    '![Imagem web](https://example.org/fluxo.gif)',
  ].join('\n\n')
  const doc = parseDocument(markdown)
  const { links, mediaCards, pdfCards } = documentReferences(doc)
  expect(pdfCards).toEqual([])
  expect(links.map(link => link.href)).toEqual([href, 'https://example.org/midia.mp3', 'https://example.org/filme.mp4'])
  expect(mediaCards.map(({ file, reading, kind, heading }) => [file, reading, kind, heading])).toEqual([
    [video, video, 'video', ''], [image, image, 'image', 'Gráficos'], [animation, animation, 'image', 'Gráficos'],
    [animation, copy, 'image', 'Detalhe'], [video, video, 'video', 'Gráficos'], [video, copy, 'video', 'Gráficos'],
    [audio, audio, 'audio', 'Gráficos'], [audio, copy, 'audio', 'Gráficos'], [recording, recording, 'audio', 'Gráficos'],
  ])
  expect(mediaCards[0].pos).toBe(0)
  expect(mediaCards[1].pos).toBe(links[0].from)
  for (const card of mediaCards) {
    expect(doc.nodeAt(card.pos)?.type.name).toBe(card.kind === 'image' ? 'image' : 'mediaFile')
  }
  const before = doc.type.schema.nodes.paragraph.create()
  const shifted = doc.copy(doc.content.addToStart(before))
  expect(documentReferences(shifted).mediaCards).toEqual(mediaCards.map(card => ({ ...card, pos: card.pos + before.nodeSize })))
  const readPage = vi.fn().mockResolvedValue({ markdown, revision: 'r' })
  expect((await indexPage({ readPage }, { id: 'teste', stamp: '1' })).page?.mediaCards).toEqual(mediaCards)
})

it('localiza cada cartão de PDF e sua seção tanto no editor quanto na nota fechada', async () => {
  const file = '11111111-1111-1111-1111-111111111111', copy = '22222222-2222-2222-2222-222222222222'
  const card = '<figure data-notarium="document"><a href="../assets/' + file + '.pdf">Aula</a></figure>'
  const markdown = [
    card, '## Transporte **ativo**', card,
    '<table><tr><td><h3>Na célula</h3>' + card + '</td></tr></table>', card,
    '# ' + 'x'.repeat(CARD_HEADING_LIMIT - 2) + '🔖 Aula', card.replace('<figure ', '<figure data-document-id="' + copy + '" '),
  ].join('\n\n')
  const doc = parseDocument(markdown)
  const { links, pdfCards, mediaCards } = documentReferences(doc)
  expect(links).toEqual([])
  expect(mediaCards).toEqual([])
  expect(pdfCards.map(card => card.heading)).toEqual([
    '', 'Transporte ativo', 'Na célula', 'Transporte ativo', 'x'.repeat(CARD_HEADING_LIMIT - 2) + '…',
  ])
  expect(pdfCards.map(card => card.reading)).toEqual([file, file, file, file, copy])
  expect(pdfCards[0].pos).toBe(0)
  for (const [i, card] of pdfCards.entries()) {
    expect(card.file).toBe(file)
    expect(doc.nodeAt(card.pos)?.type.name).toBe('documentFile')
    if (i) expect(card.pos).toBeGreaterThan(pdfCards[i - 1].pos)
  }
  const readPage = vi.fn().mockResolvedValue({ markdown, revision: 'r' })
  const result = await indexPage({ readPage }, { id: 'teste', stamp: '1' })
  expect(result.page?.pdfCards).toEqual(pdfCards)
})

it('indexa uma nota legível maior que o limite da busca avançada', async () => {
  const markdown = '```\n' + 'x'.repeat(4 * 1024 * 1024) + '\n```\n\n[Referência](' + href + ')'
  const readPage = vi.fn().mockResolvedValue({ markdown, revision: 'grande' })
  const result = await indexPage({ readPage }, { id: 'teste', stamp: '1' })
  expect(result.page?.links.map(link => link.label)).toEqual(['Referência'])
})
