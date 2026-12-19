import { describe, expect, it } from 'vitest'
import { fieldLines, fillBody, mergeFields, parseFields } from '../src/plugins/properties/fields'
import {
  buildHeaderIndex, headerOptions, matchingHeaders, materialGlyph, materialSearch, propertyDisplay, type PropertyField,
} from '../src/shared/header-index'
import { materialMarkKind, validateHeaderLayout, type HeaderField } from '../src/shared/headers'
import { hasChoice, linkQuery, matchedChoices } from '../src/ui/link-search'

const a = '6fe2bcae-eb82-4041-9f2a-b95ce16ffb75'
const b = '2cbdd838-6354-445f-b416-6ff10264986c'
const c = '29ecb6ce-968a-4d42-96ba-7854b9677083'
const asset = '../assets/697218de-7990-4a82-8ee3-e698d9b62d0b'
const youtube = 'https://youtu.be/01234abcDEF?t=35'
const spotify = 'https://open.spotify.com/episode/0123456789ABCDEFGHIJKL'
const pdf = 'https://example.org/Pasta/Aula.PDF?lang=pt#page=7'
const documentField: PropertyField = {
  name: 'Apostila', kind: 'file', value: asset + '.pdf', title: 'Caderno: Civil.pdf',
  referenceId: c, documentId: b, mark: 1, display: 'thumbnail',
}
const lecture: PropertyField = { name: 'Aula', kind: 'url', value: youtube, display: 'link', title: 'Revisão', mark: 0 }

describe('materiais dos cabeçalhos e modelos', () => {
  it('preserva opções e linhas de TeX na edição em texto, inclusive vazias e com recuo', () => {
    const fields: HeaderField[] = [
      { kind: 'name' }, documentField, lecture, { kind: 'note', name: 'Ver também', value: a },
      { kind: 'formula', name: 'Área', value: '  \\begin{aligned}\n\n  a &= b : c \\\\\n|x| \n@nome\n\\end{aligned}\n' },
      { kind: 'text', name: 'ID [nota]', value: 'texto' },
    ]
    const text = fieldLines(fields)
    expect(text).toContain('Apostila [arquivo]: ' + documentField.value + '\n  @título: Caderno: Civil.pdf\n  @exibição: miniatura')
    expect(text).toContain('Aula [link]: ' + youtube + '\n  @título: Revisão\n  @exibição: link\n  @marca: 0')
    expect(text).toContain('  | |x| \n  | @nome')
    expect(parseFields(text)).toStrictEqual(fields)
    expect(parseFields(text.replaceAll('\n', '\r\n'))).toStrictEqual(fields)
    expect(mergeFields([documentField], parseFields('APOSTILA [arquivo]:\n@nome'))).toEqual([documentField, { kind: 'name' }])
  })

  it('aceita campos vazios em modelos e nomes de opções sem acento', () => {
    const fields = parseFields('Fonte [ARQUIVO]:\nSite [link]:\nSoma [formula]:\nOrigem [nota]:')
    expect(fields.map(field => field.kind)).toEqual(['file', 'url', 'formula', 'note'])
    expect(parseFields(fieldLines(fields))).toEqual(fields)
    expect(parseFields('Origem [nota]: ' + a + '\n  @exibicao: LINK\n  @titulo: Autor\n  @referencia: ' + b))
      .toEqual([{ name: 'Origem', kind: 'note', value: a, display: 'link', title: 'Autor', referenceId: b }])
  })

  it.each([
    '  @título: Sem campo', 'Autor: Ana\n  @exibição: link', 'Site [link]:\n  @exibição: outra',
    'Site [link]:\n  @título: A\n  @TITULO: B', 'Site [link]:\n  @outro: x', 'Site [link]:\n  | y',
    'Aula [link]: ' + youtube + '\n  @marca: 1.2', 'Aula [link]: ' + youtube + '\n  @marca: ',
  ])('recusa opções inválidas em %s', text => {
    expect(() => parseFields(text)).toThrow()
  })

  it('distingue página de PDF e segundo de mídia em arquivos, URLs e serviços reconhecidos', () => {
    const fields: PropertyField[] = [
      documentField, lecture, { name: 'PDF', kind: 'url', value: pdf, mark: 2 },
      { name: 'Podcast', kind: 'url', value: spotify, mark: 0 },
      { name: 'Som', kind: 'file', value: asset + '.m4a', mark: 5 },
      { name: 'Vídeo', kind: 'file', value: 'http://example.org/arquivo.MP4?token=xyz', mark: 0 },
      { name: 'Texto', kind: 'file', value: 'https://example.org/file.txt' },
      { name: 'Código', kind: 'file', value: asset + '.txt', title: 'utils.js' },
      { name: 'Foto', kind: 'file', value: asset + '.jpg' },
      { name: 'Matemática', kind: 'formula', value: 'x'.repeat(8000) },
    ]
    expect(() => validateHeaderLayout({ fields })).not.toThrow()
    expect(fields.map(materialMarkKind)).toEqual(['page', 'time', 'page', 'time', 'time', 'time',
      undefined, undefined, undefined, undefined])
    expect(fields.map(materialGlyph)).toEqual(['file', 'video', 'file', 'audio', 'audio', 'video', 'file', 'code', 'image', 'formula'])
    expect(materialGlyph({ name: 'Origem', kind: 'url', value: 'https://example.org' })).toBe('link')
    expect(materialGlyph({ name: 'Prazo', kind: 'date', value: '' })).toBe('date')
  })

  it('rejeita caminhos arbitrários, código executável, identificadores inválidos e marcas incompatíveis', () => {
    const invalid = [
      ...['../assets/a.pdf', '../../assets/' + a + '.pdf', asset + '.js', 'file:///tmp/arquivo.txt',
        'https://example.org/script.js', 'https://example.org/site?x=.pdf', 'https://me:senha@example.org/site.pdf']
        .map(value => ({ kind: 'file', value })),
      ...['javascript:alert(1)', 'data:text/html,abc', 'https://example.org\n', 'https://example.org/' + 'x'.repeat(8192)]
        .map(value => ({ kind: 'url', value })),
      { kind: 'text', value: 'Sim', title: 'Inválido' }, { kind: 'note', value: 'Nota' },
      { kind: 'formula', value: 'x'.repeat(8001) }, { kind: 'formula', value: 'y\0' },
      { ...lecture, display: 'image' }, { ...lecture, referenceId: 'a' }, { ...lecture, documentId: c },
      { ...lecture, title: 'x'.repeat(1001) }, { ...lecture, title: 'a\nb' }, { ...lecture, option: 'extra' },
      { ...documentField, documentId: 'id' }, { ...documentField, mark: 0 }, { ...lecture, mark: -1 },
      { ...lecture, mark: 1.2 }, { ...lecture, mark: Number.MAX_SAFE_INTEGER + 1 },
      ...['', youtube.replace('youtu.be', 'youtu.be.example.org'), spotify.replace('episode', 'track'),
        'https://example.org/doc.txt', 'https://example.org'].map(value => ({ ...lecture, value })),
    ]
    for (const field of invalid) {
      expect(() => validateHeaderLayout({ fields: [{ name: 'Campo', ...field } as HeaderField] })).toThrow()
    }
  })
})

describe('busca por materiais', () => {
  const items = [a, b, c].map((id, position) => ({
    id, position, parentId: null, name: ['Primeira', 'Segunda', 'Código Civil'][position], kind: 'page' as const,
  }))
  const index = buildHeaderIndex(items, [], { revision: 0, templates: [], createdAt: {}, pages: {
    [a]: { hidden: true, fields: [lecture, documentField, { kind: 'note', name: 'Origem', value: c, title: 'Livro' }] },
    [b]: { fields: [
      { ...lecture, name: 'Vídeo', title: 'Outra legenda', value: 'https://youtube.com/watch?v=01234abcDEF', mark: 30 },
      { kind: 'url', name: 'Leitura', value: pdf, title: 'Prova' }, { kind: 'note', name: 'Norma', value: c },
    ] },
    [c]: { fields: [{ ...lecture, value: 'https://youtu.be/01234abcdef' }] },
  } })
  const options = { name: true, tags: true, headerKey: '', options: headerOptions(index) }
  const choices = items.map(item => ({ id: item.id, names: [], path: '', tags: [], headers: index.get(item.id) }))
  const links = (query: string) => matchedChoices(choices, linkQuery(query, options)).map(choice => choice.id)

  it('combina tipo, nome da nota e URL mesmo em campos ocultos ou com legenda', () => {
    expect(links('@Origem: codigo civil')).toEqual([a])
    expect(links('@Apostila: codigo civil @aula: VIDEO')).toEqual([a])
    expect(links('@Leitura: pdf')).toEqual([b])
    expect(links(pdf)).toEqual([b])
    expect(links('@Leitura: ' + pdf)).toEqual([b])
    expect(hasChoice(choices, 'Código civil', { ...options, headerKey: 'prop:apostila' })).toBe(true)
    expect([...matchingHeaders(index, 'prop:leitura', 'pasta', false).keys()]).toEqual([b])
    expect([...matchingHeaders(index, 'prop:aula', 'revisao', true).keys()]).toEqual([a, c])
    expect(fillBody('{{Norma}} / {{Leitura}}', index.get(b)!)).toBe('Código Civil / Prova')
    expect(propertyDisplay(documentField)).toBe('Caderno: Civil.pdf')
  })

  it('localiza o mesmo destino entre campos, distinguindo IDs e cópias independentes', () => {
    const request = materialSearch(lecture)
    expect([...matchingHeaders(index, request.key, request.value!, true, request.material).keys()]).toEqual([a, b])
    expect(materialSearch({ ...documentField, mark: 5 }).material).toBe(materialSearch(documentField).material)
    expect(materialSearch({ ...documentField, documentId: c }).material).not.toBe(materialSearch(documentField).material)
    expect(materialSearch({ kind: 'file', name: 'Livro', value: pdf }).material)
      .toBe(materialSearch({ kind: 'url', name: 'Leitura', value: pdf }).material)
    expect(materialSearch({ ...lecture, value: '', mark: undefined, title: undefined })).toEqual({ key: 'prop:aula', value: '' })
  })
})
