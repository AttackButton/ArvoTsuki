import { expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { indexPage } from '../src/ui/use-link-index'
import { parseDocument } from '../src/editor/codec'
import { documentLinks, LinkCountBadges, linkCountEvent, setLinkCount } from '../src/editor/link-occurrences'
import { editorExtensions } from '../src/editor/schema'
import { type LibraryOccurrence, resolveOccurrence } from '../src/shared/link-occurrences'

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

it('indexa uma nota legível maior que o limite da busca avançada', async () => {
  const markdown = '```\n' + 'x'.repeat(4 * 1024 * 1024) + '\n```\n\n[Referência](' + href + ')'
  const readPage = vi.fn().mockResolvedValue({ markdown, revision: 'grande' })
  const result = await indexPage({ readPage }, { id: 'teste', stamp: '1' })
  expect(result.page?.links.map(link => link.label)).toEqual(['Referência'])
})
