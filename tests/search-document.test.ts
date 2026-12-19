import { expect, test } from 'vitest'
import { readSearchDocument } from '../electron/search-document'
import { parseDocument } from '../src/editor/codec'
import { editorSearchEntries } from '../src/editor/search-content'

const id = '11111111-2222-3333-4444-555555555555'
const youtube = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
const poster = 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'

test('o arquivo salvo e a nota aberta enumeram os mesmos objetos na mesma ordem', () => {
  const body = [
    '# Apresentação', 'Olá, **mundo**. [Abrir **nota**](folio-local://note/' + id + ') e $x^2$',
    '[![Aula](' + poster + ')](' + youtube + '&t=3s)',
    '<figure data-video-id="dQw4w9WgXcQ"><a href="' + youtube + '"><img src="' + poster + '" alt="Revisão"></a></figure>',
    '<figure data-notarium="media"><a href="../assets/' + id + '.mkv">Vídeo local</a></figure>',
    '<figure data-notarium="website"><a href="https://example.com">Um site</a></figure>',
    '<figure data-notarium="document"><a href="https://example.com/livro.pdf">Livro</a></figure>',
    '![Arte](../assets/' + id + '.gif) e [rádio](https://open.spotify.com/episode/abcdefghijk12345678901)',
    'Coluna 1 | Coluna 2\n---|---\nTabela | $x+y$\n[Um MP3](https://example.com/voz.mp3) | Outro',
    '<table><tbody><tr><td><p>Célula</p></td><td><p><a href="https://example.com/abc">Teste</a></p></td></tr></tbody></table>',
    '$$\n\\frac{1}{2}\n$$',
    '<div data-notarium-math="block" data-tex="y=x">y=x</div>',
    'Também <span data-notarium-math="inline" data-tex="a+b">a+b</span>.',
    '`https://example.com/codigo.pdf`',
    'folio-local://note/' + id,
  ].join('\n\n')
  const doc = parseDocument(body)
  const disk = readSearchDocument(body)
  expect(disk.entries).toEqual(editorSearchEntries(doc))
  expect(disk.entries.filter(entry => entry.kinds.includes('youtube'))).toHaveLength(2)
  expect(disk.entries.filter(entry => entry.kinds.includes('image'))).toHaveLength(1)
  expect(disk.entries.filter(entry => entry.kinds.includes('table'))).toHaveLength(2)
  expect(disk.entries.filter(entry => entry.kinds.includes('formula'))).toHaveLength(5)
  expect(disk.entries.filter(entry => entry.kinds.includes('note'))).toHaveLength(2)
  expect(disk.entries.filter(entry => entry.kinds.includes('pdf'))).toHaveLength(1)
})

test('imagens, fórmulas e links com formatação não duplicam a entrada de destino', () => {
  const body = [
    'Revise [$x^2$](https://example.org/prova) e [![Sinal](../assets/' + id + '.png)](https://example.org/bandeira)',
    'Acesse [No**ta**](folio-local://note/' + id + ')',
    'Nota[^1] de rodapé.', '[^1]: Observação de rodapé.',
    '<p>Complemento</p>',
  ].join('\n\n')
  const disk = readSearchDocument(body)
  expect(disk.entries).toEqual(editorSearchEntries(parseDocument(body)))
  expect(disk.images).toEqual(['../assets/' + id + '.png'])
  expect(disk.text).toContain('Observação de rodapé.')
})

test('mantém quebras entre os parágrafos da célula e reconhece URLs divididas por formatação HTML', () => {
  const body = [
    '<p>Na página https://example.<strong>org/caderno.pdf</strong> há informações.</p>',
    '<table><tbody><tr><td><p>Primeira parte</p><p>Continuação</p></td></tr></tbody></table>',
    '<p><strong>https://example.org/</strong>outro.mp4</p>',
  ].join('\n\n')
  const disk = readSearchDocument(body)
  expect(disk.entries).toEqual(editorSearchEntries(parseDocument(body)))
  expect(disk.entries.filter(entry => entry.kinds.includes('pdf'))).toHaveLength(1)
})
