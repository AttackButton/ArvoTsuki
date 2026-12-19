// @vitest-environment node
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Library } from '../electron/storage'
import { importLocalFiles } from '../electron/project-file'
import type { PageSearchQuery, SearchPeriod, SearchScope } from '../src/shared/api'
import { FIND_LIMITS } from '../src/shared/find-apply'
import { searchPageFiles, SearchTextCache } from '../electron/page-search'
import { OCRUnavailableError } from '../electron/image-ocr'

describe('pesquisa local da biblioteca', () => {
  let root: string
  let library: Library
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'folio-search-'))
    library = await Library.open(root)
  })
  afterEach(async () => {
    vi.useRealTimers()
    await library.close()
    await rm(root, { recursive: true, force: true })
  })
  function search(text: string, scope: SearchScope = { kind: 'library' }, options: Partial<PageSearchQuery> = {}) {
    return library.searchPages({ text, scope, field: 'both', period: { kind: 'all' }, ...options })
  }

  it('enumera PDFs locais por página, respeita o escopo e prefere os anexos ainda em edição', async () => {
    const src = '../assets/' + crypto.randomUUID() + '.pdf'
    const changed = '../assets/' + crypto.randomUUID() + '.pdf'
    const figure = (href: string) => '<figure data-notarium="document"><a href="' + href + '">Guia</a></figure>'
    const first = await library.create('page', null, 'Aula', [figure(src), figure(src), figure('https://example.org/guia.pdf'),
      '[Arquivo](' + changed + ')'].join('\n\n'))
    await library.create('page', null, 'Outra aula', figure(changed))
    const scope: SearchScope = { kind: 'page', id: first.id }
    const options = { field: 'pdfs' } as const
    expect((await search('texto', scope, options)).results).toMatchObject([{ id: first.id, pdfSrc: src }])
    expect((await search('texto', scope, { ...options, fileLocation: 'web' })).results).toEqual([])
    const activePage = { id: first.id, text: '', pdfs: [changed] }
    expect((await search('texto', scope, { ...options, activePage })).results).toMatchObject([{ id: first.id, pdfSrc: changed }])
    activePage.pdfs = ['https://example.org/guia.pdf']
    await expect(search('texto', scope, { ...options, activePage })).rejects.toThrow(/Nota atual inválida/)
  })

  it('reconhece a localização ativa e verifica a disponibilidade só quando solicitada', async () => {
    const original = join(root, 'estudo.psd')
    await writeFile(original, 'Teste')
    const [linked] = await importLocalFiles(library, [original], async () => ({ mode: 'link', remember: false }))
    const [copy] = await importLocalFiles(library, [original], async () => ({ mode: 'copy', remember: false }))
    const missing = '../assets/' + crypto.randomUUID() + '.png'
    const page = await library.create('page', null, 'Materiais', [
      '<figure data-notarium="document"><a href="' + copy.src + '">Estudo local</a></figure>',
      '[Estudo online](https://example.org/retrato.pdf)',
      '<figure data-notarium="document"><a href="' + linked.src + '">Estudo vinculado</a></figure>',
      '[![Estudo em miniatura](' + missing + ')](https://example.org/visualizar)',
    ].join('\n\n'))
    const scope: SearchScope = { kind: 'page', id: page.id }
    const sources = vi.spyOn(library, 'linkedProject')
    const filter = async (fileLocation: PageSearchQuery['fileLocation'], kinds?: PageSearchQuery['kinds']) =>
      (await search('estudo', scope, { fileLocation, kinds })).results.map(hit => [hit.occurrence, hit.snippet])
    expect(await filter('external')).toEqual([[2, 'Estudo vinculado']])
    expect(await filter('library')).toEqual([[0, 'Estudo local'], [3, 'Estudo em miniatura']])
    expect(await filter('web')).toEqual([[1, 'Estudo online']])
    expect(await filter('web', ['image'])).toEqual([])
    expect(await filter('web', ['pdf'])).toEqual([[0, 'Estudo online']])
    expect(sources).not.toHaveBeenCalled()
    expect(await filter('missing')).toEqual([[3, 'Estudo em miniatura']])
    expect(sources).toHaveBeenCalledOnce()
    await rename(original, original + '.movido')
    expect(await filter('missing')).toEqual([[2, 'Estudo vinculado'], [3, 'Estudo em miniatura']])
    expect(await filter('external')).toEqual([[2, 'Estudo vinculado']])
    await expect(search('', scope, { fileLocation: 'wrong' as never })).rejects.toThrow('Pesquisa inválida')
  })

  it('reutiliza a verificação por arquivo, preserva as ocorrências e não envia caminhos para a busca', async () => {
    const ids = Array.from({ length: 10 }, () => crypto.randomUUID())
    const refs = Array.from({ length: 78 }, () => 'arvotsuki://project/' + crypto.randomUUID() + '.xls')
    const check = vi.fn(async (batch: string[]) => Object.fromEntries(batch.map(ref =>
      [ref, { available: ref !== refs[5], path: '/caminho/privado.xls' }])))
    const items = ids.map((id, position) => ({ id, kind: 'page' as const, name: 'Aula', position, parentId: null,
      createdAt: '2026-06-01' }))
    const result = await searchPageFiles(items, {
      scope: { kind: 'library' }, period: { kind: 'all' }, field: 'content', text: '', fileLocation: 'missing',
    }, async () => ({ text: '', images: [], entries: [
      ...refs.map(href => ({ href, kinds: ['file' as const], text: 'Item' })),
      { href: refs[5], kinds: ['file'], text: 'Repetido' },
      { href: 'https://example.org/a.pdf', kinds: ['web'], text: 'Internet' },
    ] }), undefined, undefined, undefined, check)
    expect(check.mock.calls.map(([batch]) => batch.length)).toEqual([64, 14])
    expect(check.mock.calls.flat(2)).toEqual(refs)
    expect(result.results.map(hit => hit.occurrence)).toEqual(ids.flatMap(() => [5, 78]))
    expect(JSON.stringify(result)).not.toContain('privado')
  })

  it('restringe previamente por cabeçalho sem ler o Markdown e respeita as abas, a Lixeira e as tags', async () => {
    const a = await library.create('page', null, 'A', 'Conteúdo')
    const b = await library.create('page', null, 'B', 'Conteúdo')
    const c = await library.create('page', null, 'C', 'Conteúdo')
    const d = await library.create('page', null, 'D', 'Conteúdo')
    await library.remove(d.id)
    await rm(join(root, 'pages', c.id + '.md'))
    const ids = [c.id, d.id, b.id, a.id]
    const scope = { kind: 'tabs' as const, ids, headerPageIds: [a.id, c.id, d.id] }
    expect(await search('', scope)).toMatchObject({ results: [{ id: c.id }, { id: a.id }], unreadable: 0 })
    expect(await search('conteudo', { ...scope, headerPageIds: [a.id] })).toMatchObject({ results: [{ id: a.id }], unreadable: 0 })
    const tags = await library.updateTags((await library.tags()).revision, { type: 'create', path: 'Ler', pageId: a.id })
    const tagFilter = { ids: [tags.tags[0].id], mode: 'all' as const, descendants: false }
    expect(await search('', { ...scope, tagFilter })).toMatchObject({ results: [{ id: a.id }] })
    expect(await search('conteudo', { ...scope, headerPageIds: [] })).toEqual({ results: [], unreadable: 0 })
    await expect(search('', { ...scope, headerPageIds: ['../x'] })).rejects.toThrow('Filtro de cabeçalho')
  })

  it('filtra por tags antes da leitura e preserva o escopo, a ordem das abas e os caminhos de homônimos', async () => {
    const book = await library.create('notebook', null, 'Curso')
    const a = await library.create('page', book.id, 'Tema', 'Direito')
    const b = await library.create('page', book.id, 'Tema', 'Direito')
    const c = await library.create('page', null, 'Projeto', 'Direito')
    let state = await library.tags()
    for (const page of [b, c]) state = await library.updateTags(state.revision, { type: 'create', path: 'Prova/Terceira', pageId: page.id })
    state = await library.updateTags(state.revision, { type: 'create', path: 'Revisar', pageId: b.id })
    const filter = { ids: state.tags.filter(t => !t.parentId).map(t => t.id), mode: 'all' as const, descendants: false }
    const folder: SearchScope = { kind: 'folder', id: book.id, tagFilter: filter }
    expect((await search('', folder)).results).toEqual([])
    filter.descendants = true
    expect(await library.listSearchCandidates(folder, { kind: 'all' })).toMatchObject([{ id: b.id, path: '/Curso/Tema (2/2)' }])
    await rm(join(root, 'pages', a.id + '.md'))
    expect(await search('Direito', folder)).toMatchObject({ results: [{ id: b.id }], unreadable: 0 })
    const tabs: SearchScope = { kind: 'tabs', ids: [c.id, a.id, b.id], tagFilter: { ...filter, mode: 'any' } }
    expect((await search('', tabs)).results.map(row => row.id)).toEqual([c.id, b.id])
    await expect(search('', { kind: 'library', tagFilter: { ...filter, ids: [] } })).rejects.toThrow('Filtro de tags')
    await library.updateTags(state.revision, { type: 'delete', ids: [filter.ids[0]] })
    await expect(search('', tabs)).rejects.toThrow('deixou de existir')
  })

  it('delimita filhos diretos, subárvore e combinação sem duplicatas em ordem da árvore', async () => {
    const book = await library.create('notebook', null, 'Curso')
    const direct = await library.create('page', book.id, 'Unidade', 'DISCIPLINA do curso')
    const folder = await library.create('notebook', book.id, 'Direito')
    const child = await library.create('page', folder.id, 'Unidade', 'disciplina da seção')
    const second = await library.create('notebook', null, 'Outro')
    const outside = await library.create('page', second.id, 'Outra disciplina')
    const archived = await library.create('page', book.id, 'Disciplina arquivada')
    await library.remove(archived.id)
    const hits = async (scope: SearchScope) => (await search('disciplina', scope)).results.map(item => item.id)
    expect(await hits({ kind: 'page', id: direct.id })).toEqual([direct.id])
    expect(await hits({ kind: 'folder', id: book.id })).toEqual([direct.id])
    expect(await hits({ kind: 'notebook', id: book.id })).toEqual([direct.id, child.id])
    expect(await hits({ kind: 'custom', ids: [outside.id, child.id, folder.id, book.id] })).toEqual([direct.id, child.id, outside.id])
    expect(await hits({ kind: 'custom', ids: [] })).toEqual([])
    expect(await hits({ kind: 'library' })).toEqual([direct.id, child.id, outside.id])
    const result = await search('unidade', { kind: 'library' }, { field: 'name' })
    expect(result.results.map(row => row.path)).toEqual(['/Curso/Unidade', '/Curso/Direito/Unidade'])
  })

  it('busca apenas nas abas abertas em sua ordem e filtra as candidatas pela data sem abrir os arquivos', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2025, 0, 2, 12))
    const book = await library.create('notebook', null, 'Caderno')
    const early = await library.create('page', book.id, 'Primeira', 'comum')
    await library.create('page', book.id, 'Segunda', 'comum')
    vi.setSystemTime(new Date(2025, 0, 3, 12))
    const late = await library.create('page', book.id, 'Segunda', 'comum')
    const removed = await library.create('page', book.id, 'Excluída', 'comum')
    await library.remove(removed.id)
    const scope: SearchScope = { kind: 'tabs', ids: [late.id, book.id, removed.id, early.id, late.id] }
    expect((await search('comum', scope)).results.map(page => page.id)).toEqual([late.id, early.id])
    expect((await search('comum', { kind: 'tabs', ids: [] })).results).toEqual([])
    await rm(join(root, 'pages', late.id + '.md'))
    const available = await library.listSearchCandidates(scope, { kind: 'after', date: '2025-01-02' })
    expect(available.map(({ id, path }) => [id, path])).toEqual([[late.id, '/Caderno/Segunda (2/2)']])
    await expect(library.listSearchCandidates({ kind: 'tabs', ids: ['invalid'] }, { kind: 'all' })).rejects.toThrow('Escopo')
    await expect(library.listSearchCandidates(scope, { kind: 'before', date: '2025-02-30' })).rejects.toThrow('Período')
  })

  it('valida o UUID e limita a leitura para a prévia antes de decodificar o Markdown', async () => {
    const book = await library.create('notebook', null, 'Caderno')
    const page = await library.create('page', book.id, 'Arquivo', 'Olá!')
    const path = join(root, 'pages', page.id + '.md')
    const { markdown, revision, createdAt } = await library.readPage(page.id)
    expect(await library.readPageForSearch(page.id)).toEqual({ markdown, revision, createdAt })
    await writeFile(path, Buffer.alloc(FIND_LIMITS.pageBytes, 97))
    expect((await library.readPageForSearch(page.id)).markdown.length).toBe(FIND_LIMITS.pageBytes)
    await writeFile(path, Buffer.alloc(FIND_LIMITS.pageBytes + 1, 255))
    await expect(library.readPageForSearch(page.id)).rejects.toThrow('4 MiB')
    await expect(library.readPageForSearch('../preferences.json')).rejects.toThrow('inválido')
  })

  it('encontra texto formatado atravessando marcas, com acentos e HTML, sem expor metadados', async () => {
    const book = await library.create('notebook', null, 'Material')
    const page = await library.create('page', book.id, 'Constituição', [
      '---', 'chaveinterna: metadadosecreto', '---', '',
      'Do **direi**to [civil](https://example.org/enderecosecreto).', '',
      '<ol data-marker-width="3.57"><li><p>Preven<span style="color:#aa3355">ção</span> &amp; saúde</p></li></ol>', '',
      '<figure data-notarium="website"><a href="https://example.org/enderecosecreto">Portal de serviços</a></figure>',
    ].join('\n'))
    const scope: SearchScope = { kind: 'page', id: page.id }
    expect((await search('CONSTITUICAO', scope, { field: 'name' })).results).toHaveLength(1)
    expect((await search('constituição', scope, { field: 'content' })).results).toEqual([])
    expect((await search('direito civil', scope)).results[0].snippet).toContain('direito civil')
    expect((await search('prevencao & saude', scope)).results[0].snippet).toContain('Prevenção & saúde')
    expect((await search('portal de servicos', scope)).results[0].snippet).toContain('Portal de serviços')
    for (const metadata of ['metadadosecreto', 'enderecosecreto', 'aa3355', 'data-marker-width']) {
      expect((await search(metadata, scope)).results).toEqual([])
    }
  })

  it('enumera os objetos da nota em ordem e combina tipos, tags, cabeçalho e termo sem duplicar vídeos', async () => {
    const youtube = '[![Aula de revisão](https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg)](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'
    const first = await library.create('page', null, 'Módulo de álgebra', [
      '---', 'link: https://youtu.be/dQw4w9WgXcQ', '---', '', youtube, '',
      '<figure data-notarium="media"><a href="https://example.org/filme.mp4">Introdução</a></figure>', '',
      '[Podcast](https://open.spotify.com/episode/abcdefghijk12345678901)', '', youtube, '',
      '`https://youtu.be/dQw4w9WgXcQ`',
    ].join('\n'))
    const second = await library.create('page', null, 'Outra aula', youtube)
    const third = await library.create('page', null, 'Outra revisão', youtube)
    let state = await library.updateTags((await library.tags()).revision, { type: 'create', path: 'Curso', pageId: first.id })
    state = await library.updateTags(state.revision, { type: 'create', path: 'Curso', pageId: third.id })
    const scope: SearchScope = { kind: 'library', headerPageIds: [first.id, second.id],
      tagFilter: { ids: [state.tags[0].id], mode: 'all', descendants: false } }
    const kinds: PageSearchQuery['kinds'] = ['video', 'youtube', 'audio']
    expect((await search('', scope, { kinds })).results.map(hit => [hit.id, hit.kind, hit.occurrence, hit.snippet])).toEqual([
      [first.id, 'youtube', 0, 'Aula de revisão'], [first.id, 'video', 1, 'Introdução'],
      [first.id, 'spotify', 2, 'Podcast'], [first.id, 'youtube', 3, 'Aula de revisão'],
    ])
    expect((await search('revisao', scope, { kinds })).results.map(hit => hit.occurrence)).toEqual([0, 1])
    expect((await search('algebra', scope, { kinds })).results).toHaveLength(0)
    expect((await search('algebra', scope, { kinds, field: 'name' })).results).toHaveLength(4)
    expect((await search('filme.mp4', scope)).results).toHaveLength(0)
    expect((await search('filme.mp4', scope, { kinds })).results).toMatchObject([{ kind: 'video', occurrence: 0 }])
    expect((await search('', scope, { kinds: ['image'] })).results).toHaveLength(0)
  })

  it('separa texto comum, tabelas e TeX, inclusive no rascunho e depois de alterar o arquivo fora do aplicativo', async () => {
    const first = await library.create('page', null, 'Caderno', [
      'Introdução fora da tabela.', '| Item | Valor |\n| --- | --- |\n| Área | $x^2$ |', '$$\nx^3\n$$',
    ].join('\n\n'))
    const scope: SearchScope = { kind: 'page', id: first.id }
    expect((await search('area', scope, { kinds: ['table'] })).results).toMatchObject([{ kind: 'table' }])
    expect((await search('area', scope, { kinds: ['text'] })).results).toHaveLength(0)
    expect((await search('fora', scope, { kinds: ['table'] })).results).toHaveLength(0)
    expect((await search('x^', scope, { kinds: ['formula'] })).results.map(hit => hit.snippet)).toEqual(['x^2', 'x^3'])
    expect((await search('x^3', scope)).results).toHaveLength(1)
    expect((await search('', scope, { kinds: ['formula'],
      activePage: { id: first.id, text: 'a+b', entries: [{ kinds: ['formula'], text: 'a+b' }] },
    })).results).toMatchObject([{ snippet: 'a+b' }])
    await writeFile(join(root, 'pages', first.id + '.md'), '[Prova](https://example.org/prova.pdf)')
    expect((await search('', scope, { kinds: ['formula'] })).results).toEqual([])
    expect((await search('', scope, { kinds: ['pdf', 'file', 'web'] })).results).toMatchObject([{ kind: 'pdf', snippet: 'Prova' }])
  })

  it('rejeita tipos e entradas inválidas e cancela a leitura de objetos antes de devolver o resultado', async () => {
    const page = await library.create('page', null, 'Arquivo')
    const query: PageSearchQuery = { text: '', kinds: ['table'], field: 'both', period: { kind: 'all' }, scope: { kind: 'library' } }
    const tree = [{ ...page, createdAt: '2026-01-01' }]
    const ctl = new AbortController()
    const read = vi.fn(async () => {
      ctl.abort()
      return { text: '', images: [] }
    })
    for (const kinds of [['table', 'table'], ['inexistente'], 'video']) {
      await expect(searchPageFiles(tree, { ...query, kinds } as PageSearchQuery, read)).rejects.toThrow('Pesquisa inválida')
    }
    const activePage = { id: page.id, text: '', entries: [{ text: 'bloco', kinds: [], href: 42 }] }
    await expect(searchPageFiles(tree, { ...query, activePage } as unknown as PageSearchQuery, read)).rejects.toThrow('Nota atual inválida')
    expect(read).not.toHaveBeenCalled()
    await expect(searchPageFiles(tree, query, read, ctl.signal)).rejects.toThrow()
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('usa datas civis locais, com limite estrito em um dia e inclusivo no intervalo', async () => {
    const book = await library.create('notebook', null, 'Acervo')
    vi.useFakeTimers({ toFake: ['Date'] })
    for (const [day, hour] of [[1, 23], [2, 0], [2, 23], [3, 0]]) {
      vi.setSystemTime(new Date(2024, 7, day, hour, 30))
      await library.create('page', book.id, day + '-' + hour)
    }
    const names = async (period: SearchPeriod) =>
      (await search('', { kind: 'notebook', id: book.id }, { period })).results.map(item => item.name)
    expect(await names({ kind: 'before', date: '2024-08-02' })).toEqual(['1-23'])
    expect(await names({ kind: 'after', date: '2024-08-02' })).toEqual(['3-0'])
    expect(await names({ kind: 'between', from: '2024-08-02', to: '2024-08-02' })).toEqual(['2-0', '2-23'])
    await expect(names({ kind: 'before', date: '2024-02-30' })).rejects.toThrow('Período')
    await expect(names({ kind: 'between', from: '2024-09-01', to: '2024-08-02' })).rejects.toThrow('Período')
  })

  it('reflete gravação externa, texto ainda em edição e erros de leitura independentes', async () => {
    const book = await library.create('notebook', null, 'Caderno')
    const a = await library.create('page', book.id, 'A', 'original')
    const b = await library.create('page', book.id, 'B', 'editado')
    const path = join(root, 'pages', a.id + '.md')
    const scope: SearchScope = { kind: 'folder', id: book.id }
    expect((await search('original', scope)).results[0].id).toBe(a.id)
    const live = await search('rascunho', scope, { activePage: { id: a.id, text: 'Novo rascunho sem salvar' } })
    expect(live.results[0].snippet).toBe('Novo rascunho sem salvar')
    expect((await library.readPage(a.id)).markdown).toBe('original')
    await writeFile(path + '.new', 'editado')
    await rename(path + '.new', path)
    expect((await search('editado', scope)).results.map(row => row.id)).toEqual([a.id, b.id])
    await writeFile(path, Buffer.from([255]))
    const partial = await search('editado', scope)
    expect(partial.unreadable).toBe(1)
    expect(partial.results.map(row => row.id)).toEqual([b.id])
    expect((await search('A', scope, { field: 'name' })).unreadable).toBe(0)
  })

  it('localiza texto nas imagens do escopo, reaproveita anexos e usa as imagens atuais do rascunho', async () => {
    const book = await library.create('notebook', null, 'Imagens')
    const src = '../assets/' + book.id + '.png'
    const first = await library.create('page', book.id, 'Capturas', [
      '![Captura][tela]', '', '[tela]: ' + src, '',
      '<table><tr><td><img src="' + src + '" alt="Outra"></td></tr></table>',
      '', '`![Código](../assets/12345678-0000-0000-0000-000000000001.png)`',
      '', '![Remota](https://example.org/externa.png)', '', '[Arquivo](' + src.replace('.png', '.jpg') + ')',
    ].join('\n'))
    const second = await library.create('page', book.id, 'Rascunho')
    const closed = await library.create('page', book.id, 'Fechada', '![](' + src + ')')
    const cache = new SearchTextCache()
    const read = vi.fn((id: string) => cache.read(join(root, 'pages', id + '.md')))
    const ocr = vi.fn(async () => 'Atenção\n\nao alinhamento')
    const query: PageSearchQuery = { text: 'atencao ao', field: 'images', period: { kind: 'all' },
      scope: { kind: 'tabs', ids: [second.id, first.id] }, activePage: { id: second.id, text: '', images: [src] } }
    const tree = [{ ...book, createdAt: null }, ...[first, second, closed].map(page => ({ ...page, createdAt: '2026-01-01' }))]
    const found = await searchPageFiles(tree, query, read, undefined, ocr)
    expect(read.mock.calls).toEqual([[first.id]])
    expect(ocr).toHaveBeenCalledTimes(1)
    expect(found.results.map(hit => [hit.name, hit.imageSrc, hit.snippet])).toEqual([
      ['Rascunho', src, 'Atenção ao alinhamento'], ['Capturas', src, 'Atenção ao alinhamento'],
    ])
    const filtered = await searchPageFiles(tree, { ...query, field: 'content' }, read, undefined, ocr)
    expect(filtered.results).toEqual([])
    expect(ocr).toHaveBeenCalledTimes(1)
    expect((await searchPageFiles(tree, query, read)).results).toEqual([])
  })

  it('omite OCR fora do perfil, comunica motor ausente e cancela entre imagens', async () => {
    const page = await library.create('page', null, 'Capturas')
    const query: PageSearchQuery = { text: 'Figura', field: 'images', period: { kind: 'all' }, scope: { kind: 'page', id: page.id } }
    const tree = [{ ...page, createdAt: '2026-01-01' }]
    const images = ['.png', '.jpg'].map(ext => '../assets/' + page.id + ext)
    const read = async () => ({ text: '', images })
    await expect(searchPageFiles(tree, { ...query, activePage: { id: page.id, text: '', images: ['../privado.png'] } }, read))
      .rejects.toThrow('Nota atual inválida')
    const missing = vi.fn(async () => { throw new OCRUnavailableError('Instale o OCR local.') })
    const partial = await searchPageFiles(tree, query, read, undefined, missing)
    expect(partial.imageWarning).toBe('Instale o OCR local.')
    expect(missing).toHaveBeenCalledTimes(1)
    const ctl = new AbortController()
    const cancel = vi.fn(async () => { ctl.abort(); return 'Figura' })
    await expect(searchPageFiles(tree, query, read, ctl.signal, cancel)).rejects.toThrow()
    expect(cancel).toHaveBeenCalledTimes(1)
  })
})
