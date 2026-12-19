import { Editor } from '@tiptap/core'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { DesktopAPI, PageSearchResponse } from '../src/shared/api'
import type { HeaderIndex, HeaderSearch } from '../src/shared/header-index'
import { FindBar } from '../src/ui/FindBar'
import { FindApplyPanel } from '../src/ui/FindApplyPanel'
import { notifyOcrRescan } from '../src/editor/ocr-events'
import { editorExtensions } from '../src/editor/schema'

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
async function open(searchPages: DesktopAPI['searchPages'], openPageIds: string[] = [], enableImageOCR = false,
  headers?: HeaderIndex, openResult = vi.fn()) {
  const openFindApply = vi.fn()
  await act(() => root.render(<FindBar editor={null} items={[]} pageId={null} dirtyPage={false} openPageIds={openPageIds}
    request={{ scope: 'library', serial: 1 }} searchPages={searchPages} enableImageOCR={enableImageOCR}
    headers={headers} openResult={openResult} openFindApply={openFindApply} close={vi.fn()} />))
  await act(() => host.querySelector<HTMLButtonElement>('[aria-label="Filtros"]')!.click())
  return openFindApply
}
async function typeTerm(term: string, selector = '[data-find-input]') {
  const input = host.querySelector<HTMLInputElement>(selector)!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, term)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function write(term: string, selector = '[data-find-input]') {
  await typeTerm(term, selector)
  await act(() => vi.advanceTimersByTimeAsync(200))
}
async function select(selector: string, value: string) {
  const field = host.querySelector<HTMLSelectElement>(selector)!
  await act(() => {
    field.value = value
    field.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await act(() => vi.advanceTimersByTimeAsync(200))
}
function found(name: string): PageSearchResponse {
  return { results: [{ id: name, name, path: '/' + name, createdAt: '2026-01-01T12:00:00Z', snippet: '' }], unreadable: 0 }
}

test('só a última ocorrência aberta fica marcada, mesmo ao mover o foco ou recolher os resultados', async () => {
  const note = found('Apostila').results[0]
  const search = vi.fn<DesktopAPI['searchPages']>().mockResolvedValue({
    results: [0, 1].map(occurrence => ({ ...note, kind: 'text', occurrence, snippet: 'Revisão' })), unreadable: 0,
  })
  const openResult = vi.fn()
  await open(search, [], false, undefined, openResult)
  await act(() => host.querySelector<HTMLInputElement>('.search-types input')!.click())
  await write('Revisão')
  const [first, second] = host.querySelectorAll<HTMLButtonElement>('.search-results button')
  const current = () => [first, second].map(button => button.getAttribute('aria-current'))
  expect(current()).toEqual([null, null])
  await act(() => second.click())
  expect(openResult).toHaveBeenCalledWith(note.id, 'Revisão', undefined, { kinds: ['text'], occurrence: 1 })
  await act(() => {
    second.focus()
    second.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
  })
  expect(document.activeElement).toBe(first)
  expect(current()).toEqual([null, 'true'])
  await act(() => document.body.click())
  await act(() => host.querySelector<HTMLElement>('.search-count')!.click())
  expect(current()).toEqual([null, 'true'])
  const input = host.querySelector<HTMLInputElement>('[data-find-input]')!
  await act(() => {
    input.focus()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  expect(openResult).toHaveBeenLastCalledWith(note.id, 'Revisão', undefined, { kinds: ['text'], occurrence: 0 })
  expect(current()).toEqual(['true', null])
})

test('o destaque se perde ao mudar termo, filtro ou escopo, mesmo que a mesma nota volte a aparecer', async () => {
  const search = vi.fn<DesktopAPI['searchPages']>().mockResolvedValue(found('Revisão'))
  await open(search, ['Revisão'])
  await write('Rev')
  const current = () => host.querySelector('.search-results button[aria-current]')
  const activate = async () => {
    const button = host.querySelector<HTMLButtonElement>('.search-results button')!
    expect(current()).toBeNull()
    await act(() => button.click())
    expect(current()).toBe(button)
  }
  await activate()
  await typeTerm('Revi')
  expect(host.querySelector('.search-results button:disabled')).not.toBeNull()
  expect(current()).toBeNull()
  await write('Rev')
  await activate()
  await select('.search-filters select', 'content')
  await activate()
  await select('[aria-label="Onde buscar"]', 'tabs')
  await activate()
})

test('a busca local marca uma propriedade por vez e limpa a marca ao iniciar outra busca', async () => {
  const editor = new Editor({ extensions: editorExtensions() })
  const index: HeaderIndex = new Map([['A', [
    { key: 'prop:autor', label: 'Autor', value: 'José Silva' },
    { key: 'prop:revisor', label: 'Revisor', value: 'Ana Silva' },
  ]]])
  const openResult = vi.fn()
  const show = (serial: number) => act(() => root.render(<FindBar editor={editor} items={[]} pageId="A" dirtyPage={false}
    openPageIds={['A']} request={{ scope: 'page', serial }} headers={index} searchPages={vi.fn()}
    openResult={openResult} openFindApply={vi.fn()} close={vi.fn()} />))
  try {
    await show(1)
    await write('Silva')
    const [author, reviewer] = host.querySelectorAll<HTMLButtonElement>('.search-property-match')
    await act(() => author.click())
    expect(author.getAttribute('aria-current')).toBe('true')
    await act(() => reviewer.click())
    expect(openResult).toHaveBeenLastCalledWith('A', '', undefined, { property: 'prop:revisor' })
    expect(reviewer.getAttribute('aria-current')).toBe('true')
    expect(author.hasAttribute('aria-current')).toBe(false)
    await show(2)
    expect(host.querySelectorAll('.search-property-match')).toHaveLength(2)
    expect(host.querySelector('.search-property-match[aria-current]')).toBeNull()
  } finally { editor.destroy() }
})

test('a consulta em andamento termina com a lista recolhida e clicar na barra reaproveita os resultados', async () => {
  let complete!: (data: PageSearchResponse) => void
  const search = vi.fn<DesktopAPI['searchPages']>(() => new Promise(resolve => { complete = resolve }))
  await open(search)
  await write('Rascunho')
  const panel = host.querySelector<HTMLElement>('.search-library')!
  const status = host.querySelector<HTMLElement>('.search-count')!
  await act(() => document.body.click())
  expect(panel.hidden).toBe(true)
  await act(() => complete(found('Rascunho')))
  expect(status.textContent).toBe('1 nota')
  expect(panel.hidden).toBe(true)
  await act(() => status.click())
  expect(panel.hidden).toBe(false)
  expect(panel.querySelector('.search-results')?.textContent).toContain('Rascunho')
  await act(() => vi.advanceTimersByTimeAsync(200))
  expect(search).toHaveBeenCalledTimes(1)
})

test('transfere o termo e as abas abertas na mesma ordem para a busca avançada', async () => {
  const search = vi.fn<DesktopAPI['searchPages']>().mockResolvedValue(found('Aba'))
  const ids = ['segunda', 'primeira']
  const openFindApply = await open(search, ids)
  const scope = host.querySelector<HTMLSelectElement>('[aria-label="Onde buscar"]')!
  await act(() => {
    scope.value = 'tabs'
    scope.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await write('alvo')
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ scope: { kind: 'tabs', ids } }))
  await act(() => host.querySelector<HTMLButtonElement>('[aria-label="Localizar e aplicar"]')!.click())
  expect(openFindApply).toHaveBeenCalledWith('alvo', { kind: 'tabs', ids }, { kind: 'all' })
})

const headers: HeaderIndex = new Map([
  ['A', [{ key: 'name', label: 'Nome da nota', value: 'A' }, { key: 'prop:autor', label: 'Autor', value: 'José Silva' }]],
  ['B', [{ key: 'name', label: 'Nome da nota', value: 'B' }, { key: 'prop:autor', label: 'Autor', value: '' }]],
  ['C', [{ key: 'prop:responsavel', label: 'Responsável', value: 'José Silva' }]],
])

test('só oferece pesquisa de cabeçalhos com o índice do plugin', async () => {
  await open(vi.fn())
  expect(host.querySelector('option[value=header]')).toBeNull()
  expect(host.querySelector('.search-header-field')).toBeNull()
})

test('busca o mesmo material sob rótulos diferentes e libera a busca por texto ao digitar', async () => {
  const search = vi.fn<DesktopAPI['searchPages']>().mockResolvedValue(found('A'))
  const material = 'url:https://example.org/a.pdf'
  const index: HeaderIndex = new Map([
    ['A', [{ key: 'prop:aula', label: 'Aula', value: 'Revisão', material }]],
    ['B', [{ key: 'prop:resumo', label: 'Resumo', value: 'Texto', material }]],
    ['C', [{ key: 'prop:aula', label: 'Aula', value: 'Revisão', material: 'url:https://example.org/b.pdf' }]],
  ])
  const request = { scope: 'library' as const, serial: 1, header: { key: '', value: 'Revisão', material } }
  await act(() => root.render(<FindBar editor={null} items={[]} pageId={null} dirtyPage={false} openPageIds={[]}
    request={request} headers={index} searchPages={search} openResult={vi.fn()} openFindApply={vi.fn()} close={vi.fn()} />))
  await act(() => vi.advanceTimersByTimeAsync(200))
  const field = host.querySelector<HTMLSelectElement>('.search-header-field select')!
  expect(field.selectedOptions[0].textContent).toBe('Mesmo material')
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ scope: { kind: 'library', headerPageIds: ['A', 'B'] } }))
  await write('revisao')
  expect(field.value).toBe('')
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ scope: { kind: 'library', headerPageIds: ['A', 'C'] } }))
})

test('o menu de uma propriedade limpa filtros anteriores, diferencia presença de vazio e permite refinar a busca', async () => {
  const search = vi.fn<DesktopAPI['searchPages']>().mockResolvedValue(found('A'))
  const openFindApply = vi.fn()
  const index: HeaderIndex = new Map(headers)
  index.set('D', [{ key: 'prop:autor', label: 'Autor', value: 'José Silva Júnior' }])
  const key = 'prop:autor'
  const show = async (serial: number, header?: HeaderSearch) => {
    await act(() => root.render(<FindBar editor={null} items={[]} pageId={null} dirtyPage={false} openPageIds={['C']}
      request={{ scope: 'library', serial, tagId: header ? undefined : 'tag', header }}
      headers={index} searchPages={search} openFindApply={openFindApply} openResult={vi.fn()} close={vi.fn()} />))
    await act(() => vi.advanceTimersByTimeAsync(200))
  }
  const query = () => host.querySelector<HTMLInputElement>('[data-find-input]')!
  const exact = () => host.querySelector<HTMLInputElement>('.search-header-exact input')!
  const expectIds = (...headerPageIds: string[]) => expect(search).toHaveBeenLastCalledWith({
    text: '', field: 'name', scope: { kind: 'library', headerPageIds }, period: { kind: 'all' },
  })
  await show(1)
  await select('[aria-label="Onde buscar"]', 'tabs')
  await select('.search-filters label:last-child select', 'before')
  await write('algo')
  await show(2, { key, value: 'JOSE SILVA' })
  expect(host.querySelector<HTMLSelectElement>('.search-filters select')!.value).toBe('header')
  expect(host.querySelector<HTMLSelectElement>('.search-header-field select')!.value).toBe(key)
  expect(query().value).toBe('JOSE SILVA')
  expect(exact().checked).toBe(true)
  expectIds('A')
  await act(() => host.querySelector<HTMLButtonElement>('[aria-label="Localizar e aplicar"]')!.click())
  expect(openFindApply).toHaveBeenCalledWith('', { kind: 'library', headerPageIds: ['A'] }, { kind: 'all' })
  await act(() => exact().click())
  await act(() => vi.advanceTimersByTimeAsync(200))
  expectIds('A', 'D')
  await show(3, { key, value: '' })
  expect(query().value).toBe('')
  expect(exact().checked).toBe(true)
  expectIds('B')
  await show(4, { key })
  expect(exact().checked).toBe(false)
  expectIds('A', 'B', 'D')
  await select('.search-header-field select', '')
  expect(exact()).toBeNull()
})

test('pesquisa qualquer campo do cabeçalho ou um campo específico e abre a nota sem buscar no corpo', async () => {
  const openResult = vi.fn()
  const search = vi.fn<DesktopAPI['searchPages']>().mockResolvedValue(found('C'))
  const apply = await open(search, [], true, headers, openResult)
  await select('.search-filters select', 'header')
  await write('JOSE')
  expect(search).toHaveBeenCalledTimes(1)
  expect(search).toHaveBeenLastCalledWith({ field: 'name', text: '', period: { kind: 'all' },
    scope: { kind: 'library', headerPageIds: ['A', 'C'] } })
  expect(host.querySelector('.search-result-header mark')?.textContent).toBe('José')
  await write('responsavel')
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ scope: { kind: 'library', headerPageIds: ['C'] } }))
  expect(host.querySelector('.search-result-header mark')?.textContent).toBe('Responsável')
  await act(() => host.querySelector<HTMLButtonElement>('.search-results button')!.click())
  expect(openResult).toHaveBeenCalledWith('C', '', undefined)
  await act(() => host.querySelector<HTMLButtonElement>('[aria-label="Localizar e aplicar"]')!.click())
  expect(apply).toHaveBeenCalledWith('', { kind: 'library', headerPageIds: ['C'] }, { kind: 'all' })
  await select('.search-header-field select', 'prop:autor')
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ scope: { kind: 'library', headerPageIds: [] } }))
  await write('silva')
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ scope: { kind: 'library', headerPageIds: ['A'] } }))
})

test('um campo sem valor filtra pela presença e pode ser combinado com o nome, o local e o valor', async () => {
  const search = vi.fn<DesktopAPI['searchPages']>().mockResolvedValue(found('B'))
  const apply = await open(search, ['B', 'A'], false, headers)
  await select('[aria-label="Onde buscar"]', 'tabs')
  await select('.search-header-field select', 'prop:autor')
  const tabs = { kind: 'tabs', ids: ['B', 'A'] }
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ text: '', scope: { ...tabs, headerPageIds: ['A', 'B'] } }))
  expect(host.querySelector('.search-result-header')?.textContent).toBe('Autor · Sem valor')
  await select('.search-filters select', 'name')
  await write('jose', '.search-header-field input')
  await write('titulo')
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ field: 'name', text: 'titulo',
    scope: { ...tabs, headerPageIds: ['A'] } }))
  await act(() => host.querySelector<HTMLButtonElement>('[aria-label="Localizar e aplicar"]')!.click())
  expect(apply).toHaveBeenCalledWith('titulo', { ...tabs, headerPageIds: ['A'] }, { kind: 'all' })
  await select('.search-header-field select', '')
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ scope: tabs }))
})

test('Localizar e aplicar mantém as notas filtradas pelo cabeçalho até a remoção explícita desse filtro', async () => {
  const scan = vi.fn()
  const invalidate = vi.fn()
  const scope = { kind: 'library' as const, headerPageIds: ['A'] }
  await act(() => root.render(<FindApplyPanel shortcuts={{}} items={[]} pageId={null} folderId={null}
    openPageIds={[]} initial={{ term: 'livro', scope, period: { kind: 'all' } }} preview={null}
    busy={false} progress="" error="" lastHighlight="" lastTextColor="" scan={scan} invalidate={invalidate}
    cancel={vi.fn()} close={vi.fn()} apply={vi.fn()} reveal={vi.fn()} />))
  const submit = () => act(() => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  await submit()
  expect(scan).toHaveBeenLastCalledWith(expect.objectContaining({ scope }))
  await act(() => [...host.querySelectorAll('button')].find(button => button.textContent === 'Remover filtro de cabeçalho')!.click())
  expect(invalidate).toHaveBeenCalledOnce()
  await submit()
  expect(scan).toHaveBeenLastCalledWith(expect.objectContaining({ scope: { kind: 'library' } }))
})
test('mantém a lista durante a digitação sem abrir ou limpar um resultado antigo', async () => {
  const pending = new Map<string, (data: PageSearchResponse) => void>()
  const search = vi.fn<DesktopAPI['searchPages']>(query => new Promise(resolve => pending.set(query.text, resolve)))
  const openResult = vi.fn(), clearOcr = vi.fn()
  await act(() => root.render(<FindBar editor={null} items={[]} pageId={null} dirtyPage={false} openPageIds={[]}
    request={{ scope: 'library', serial: 1 }} searchPages={search} openResult={openResult} clearOcr={clearOcr}
    openFindApply={vi.fn()} close={vi.fn()} />))
  const input = host.querySelector<HTMLInputElement>('[data-find-input]')!
  const hit = found('Teste')
  hit.results[0].snippet = 'Olha a imagem acima'
  await write('olh')
  await act(() => pending.get('olh')!(hit))
  const list = host.querySelector('.search-results')!
  const button = list.querySelector('button')!
  const clear = host.querySelector<HTMLButtonElement>('[aria-label^="Limpar OCR"]')!
  await typeTerm('olha')
  expect(search).toHaveBeenCalledTimes(1)
  expect(list.isConnected).toBe(true)
  expect(list.getAttribute('aria-busy')).toBe('true')
  expect(button.querySelector('mark')?.textContent).toBe('Olh')
  expect(button.disabled && clear.disabled).toBe(true)
  expect(host.querySelector('.search-count')?.textContent).toBe('1 nota')
  await act(() => {
    for (const key of ['ArrowDown', 'Enter']) input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    button.click()
    clear.click()
  })
  expect(document.activeElement).toBe(input)
  expect(openResult).not.toHaveBeenCalled()
  expect(clearOcr).not.toHaveBeenCalled()
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(host.querySelector('.search-count')?.textContent).toBe('Pesquisando…')
  await act(() => pending.get('olha')!(hit))
  expect(host.querySelector('.search-results button')).toBe(button)
  expect(button.querySelector('mark')?.textContent).toBe('Olha')
  expect(button.disabled || clear.disabled).toBe(false)
  await act(() => button.click())
  expect(openResult).toHaveBeenCalledWith('Teste', 'olha', undefined)
  await typeTerm('olha a')
  await typeTerm('')
  expect(host.querySelector('.search-results')).toBeNull()
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(search).toHaveBeenCalledTimes(2)
})

test('descarta a lista ao mudar de escopo, falhar a leitura ou terminar sem ocorrências', async () => {
  const search = vi.fn<DesktopAPI['searchPages']>().mockResolvedValueOnce(found('Nota'))
    .mockRejectedValueOnce(new Error('Leitura interrompida')).mockResolvedValueOnce(found('Nota'))
    .mockResolvedValueOnce({ results: [], unreadable: 0 }).mockResolvedValueOnce(found('Nota'))
    .mockImplementation(() => new Promise(() => {}))
  await open(search, ['Nota'])
  await write('Nota')
  await write('Nota A')
  expect(host.querySelector('.search-results')).toBeNull()
  expect(host.querySelector('[role=alert]')?.textContent).toBe('Leitura interrompida')
  await write('Nota')
  await write('Nota B')
  expect(host.querySelector('.search-results')).toBeNull()
  expect(host.querySelector('.search-count')?.textContent).toBe('Sem resultados')
  await write('Nota')
  await select('[aria-label="Onde buscar"]', 'tabs')
  expect(host.querySelector('.search-results')).toBeNull()
})

test('conserva a lista se o resultado vier apenas do OCR e o texto da nota já tiver sido consultado', async () => {
  const pending = new Map<string, (data: PageSearchResponse) => void>()
  const search = vi.fn<DesktopAPI['searchPages']>(query => query.field === 'images'
    ? new Promise(resolve => pending.set(query.text, resolve)) : Promise.resolve({ results: [], unreadable: 0 }))
  await open(search, [], true)
  await write('fig')
  await act(() => pending.get('fig')!(found('Figura')))
  const button = host.querySelector<HTMLButtonElement>('.search-results button')!
  await write('figura')
  expect(button.isConnected && button.disabled).toBe(true)
  await act(() => pending.get('figura')!({ results: [], unreadable: 0 }))
  expect(host.querySelector('.search-results')).toBeNull()
  expect(host.querySelector('.search-count')?.textContent).toBe('Sem resultados')
})

test('uma resposta atrasada não substitui os resultados da nova consulta', async () => {
  const pending = new Map<string, (data: PageSearchResponse) => void>()
  const search = vi.fn<DesktopAPI['searchPages']>(query => new Promise(resolve => pending.set(query.text, resolve)))
  await open(search)
  await write('primeiro')
  await write('segundo')
  await act(() => pending.get('segundo')!(found('Resultado atual')))
  await act(() => pending.get('primeiro')!(found('Resultado antigo')))
  expect(host.querySelector('.search-results')?.textContent).toContain('Resultado atual')
  expect(host.querySelector('.search-results')?.textContent).not.toContain('Resultado antigo')
})
test('permite repetir a consulta após uma falha de leitura', async () => {
  const search = vi.fn<DesktopAPI['searchPages']>()
    .mockRejectedValueOnce(new Error('Falha de leitura')).mockResolvedValueOnce(found('Recuperada'))
  await open(search)
  await write('trecho')
  expect(host.querySelector('[role=alert]')?.textContent).toBe('Falha de leitura')
  await act(() => [...host.querySelectorAll('button')].find(button => button.textContent === 'Tentar novamente')!.click())
  await act(() => vi.advanceTimersByTimeAsync(200))
  expect(search).toHaveBeenCalledTimes(2)
  expect(host.querySelector('.search-results')?.textContent).toContain('Recuperada')
})

test('mantém o resultado textual disponível enquanto pesquisa as imagens e descarta OCR atrasado', async () => {
  const images = new Map<string, (response: PageSearchResponse) => void>()
  const search = vi.fn<DesktopAPI['searchPages']>(query => query.field === 'images'
    ? new Promise(resolve => images.set(query.text, resolve)) : Promise.resolve(found(query.text)))
  await open(search, [], true)
  await write('Antigo')
  expect(host.querySelector('.search-results')?.textContent).toContain('Antigo')
  expect(host.textContent).toContain('Pesquisando nas imagens…')
  await write('Novo')
  const attachment = found('Captura de tela')
  Object.assign(attachment.results[0], { snippet: 'Novo valor', imageSrc: '../assets/00000000-1111-2222-3333-444444444444.png' })
  await act(() => images.get('Novo')!(attachment))
  await act(() => images.get('Antigo')!(found('Obsoleto')))
  expect(host.querySelector('.search-results')?.textContent).toContain('Texto da imagem · Novo valor')
  expect(host.querySelector('.search-results')?.textContent).not.toContain('Obsoleto')
})

test('reavalia a busca ativa ao escanear novamente uma imagem ou uma página de PDF', async () => {
  const search = vi.fn<DesktopAPI['searchPages']>().mockResolvedValue({ results: [], unreadable: 0 })
  const pdfOcr = { readDocument: vi.fn(), cancelDocumentRead: vi.fn(), recognizePdfPage: vi.fn(), cancelPdfOcr: vi.fn() }
  await act(() => root.render(<FindBar editor={null} items={[]} pageId={null} dirtyPage={false} openPageIds={[]}
    request={{ scope: 'library', serial: 1 }} searchPages={search} enableImageOCR pdfOcr={pdfOcr}
    openResult={vi.fn()} openFindApply={vi.fn()} close={vi.fn()} />))
  await write('Revisar')
  for (const target of [undefined, { src: '../assets/trabalho.pdf', page: 2 }]) {
    search.mockClear()
    await act(() => notifyOcrRescan(target))
    await act(() => vi.advanceTimersByTimeAsync(200))
    expect(search.mock.calls.map(([q]) => q.field)).toEqual(['both', 'images', 'pdfs'])
    expect(search.mock.calls.every(([q]) => q.text === 'Revisar')).toBe(true)
  }
})

test('a localização no cabeçalho respeita as notas candidatas e reexamina os arquivos ao retornar ao app', async () => {
  const source = (id: string) => '../assets/' + id.repeat(8) + '-0000-0000-0000-000000000000.pdf'
  const index: HeaderIndex = new Map(['a', 'b', 'c'].map(id => [id, [{
    key: 'prop:livro', label: 'Livro', value: 'Livro ' + id, href: source(id), kinds: ['file', 'pdf'],
  }]]))
  const search = vi.fn<DesktopAPI['searchPages']>().mockResolvedValue({
    results: [...found('a').results, ...found('b').results], unreadable: 0,
  })
  const check = vi.fn<DesktopAPI['attachmentLocations']>().mockResolvedValueOnce({
    [source('a')]: { available: true }, [source('b')]: { available: false },
  }).mockResolvedValue({ [source('a')]: { available: true }, [source('b')]: { available: true } })
  const openResult = vi.fn()
  await act(() => root.render(<FindBar editor={null} items={[]} pageId={null} dirtyPage={false} openPageIds={[]}
    request={{ scope: 'library', serial: 1 }} searchPages={search} attachmentLocations={check}
    headers={index} openResult={openResult} openFindApply={vi.fn()} close={vi.fn()} />))
  await act(() => host.querySelector<HTMLButtonElement>('[aria-label="Filtros"]')!.click())
  await select('.search-filters select', 'header')
  await select('.search-filters select:has(option[value=missing])', 'library')
  expect(check).not.toHaveBeenCalled()
  expect(host.querySelectorAll('.search-results li')).toHaveLength(2)
  await select('.search-filters select:has(option[value=missing])', 'missing')
  expect(check).toHaveBeenCalledExactlyOnceWith([source('a'), source('b')])
  expect(host.querySelectorAll('.search-results li')).toHaveLength(1)
  await act(() => host.querySelector<HTMLButtonElement>('.search-results button')!.click())
  expect(openResult).toHaveBeenCalledWith('b', '', undefined, { property: 'prop:livro' })
  await act(() => { window.dispatchEvent(new Event('focus')) })
  await act(() => vi.advanceTimersByTimeAsync(200))
  expect(check).toHaveBeenCalledTimes(2)
  expect(host.querySelectorAll('.search-results li')).toHaveLength(0)
})
