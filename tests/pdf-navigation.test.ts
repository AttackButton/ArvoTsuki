import { afterEach, expect, it, vi } from 'vitest'
import { pdfNavigation } from '../src/editor/pdf-navigation'
import { markCenter } from '../src/editor/pdf-point'
import { pdfAppearance } from '../src/editor/pdf-night'
import { pdfMatchRange, pdfSearch } from '../src/editor/pdf-search'
import { documentSearch } from '../src/editor/document-search'
import type { PDFDocumentProxy } from 'pdfjs-dist'

const controllers: AbortController[] = []
afterEach(() => {
  controllers.splice(0).forEach(c => c.abort())
  document.body.replaceChildren()
  delete document.documentElement.dataset.nightMode
  delete document.documentElement.dataset.nightPdf
  vi.useRealTimers()
})

function reader() {
  const controller = new AbortController()
  controllers.push(controller)
  const root = document.body.appendChild(document.createElement('section'))
  const nav = root.appendChild(document.createElement('div'))
  const pages = root.appendChild(document.createElement('div'))
  const actions = { jump: vi.fn(), zoom: vi.fn(), mode: vi.fn(), search: vi.fn(), dismiss: () => false }
  const navigation = pdfNavigation(root, nav, pages, false, actions, controller.signal)
  navigation.page(3, 6)
  function press(key: string, ctrlKey = false, target: HTMLElement = root) {
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key, ctrlKey, cancelable: true }))
  }
  function button(label: string) {
    return root.querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]')!
  }
  return { root, nav, pages, actions, press, button, signal: controller.signal }
}

it('começa pela primeira linha quando a seleção não cabe e limita um alfinete à borda da página', () => {
  const mark = { id: 'trecho', page: 4, label: 'Trecho' }
  expect(markCenter({ ...mark, boxes: [[.2, .1, .4, .02], [.2, .9, .2, .02]] }, 500, 800, 300).y).toBe(88)
  expect(markCenter({ ...mark, boxes: [], point: [1, 1] }, 500, 800, 300)).toEqual({ x: 486, y: 786 })
})

it('usa a mão comutável e temporária e devolve a ferramenta sem outro evento', () => {
  const { root, nav, pages, press, button } = reader()
  const toggles: boolean[] = []
  nav.addEventListener('pdf-hand', event => toggles.push((event as CustomEvent).detail))
  button('Mover').click()
  expect(pages.hasAttribute('data-hand')).toBe(true)
  nav.dispatchEvent(new Event('pdf-select-tool'))
  expect(pages.hasAttribute('data-hand')).toBe(false)
  press(' ')
  expect(pages.hasAttribute('data-hand')).toBe(true)
  root.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' }))
  expect(pages.hasAttribute('data-hand')).toBe(false)
  expect(toggles).toEqual([true])
})

it('limita busca, zoom e navegação ao PDF com foco sem interceptar campos de texto', () => {
  const a = reader(), b = reader()
  a.press('f', true)
  expect(a.actions.search).toHaveBeenCalledOnce()
  expect(b.actions.search).not.toHaveBeenCalled()
  a.press('+', true)
  expect(a.actions.zoom).toHaveBeenCalledWith(110, undefined)
  a.press('-', true, a.root.querySelector('input')!)
  expect(a.actions.zoom).toHaveBeenCalledOnce()
  expect(b.actions.zoom).not.toHaveBeenCalled()
  a.press('PageDown')
  expect(a.root.scrollTop).toBeGreaterThan(0)
  expect(a.actions.jump).not.toHaveBeenCalled()
  a.button('Rolagem contínua').click()
  a.press('PageDown')
  expect(a.actions.jump).toHaveBeenCalledWith(4)
  a.press('PageUp', false, a.root.querySelector('input')!)
  expect(a.actions.jump).toHaveBeenCalledOnce()
})

it('a noite local acompanha o app até a escolha manual, sem mexer no segundo leitor', async () => {
  const a = reader(), b = reader()
  for (const view of [a, b]) {
    const settings = pdfAppearance(view.root, view.nav, view.signal)
    view.nav.append(settings.panel)
  }
  a.button('Modo noturno neste PDF').click()
  expect(a.root.hasAttribute('data-pdf-night')).toBe(true)
  expect(b.root.hasAttribute('data-pdf-night')).toBe(false)
  Object.assign(document.documentElement.dataset, { nightMode: 'true', nightPdf: 'true' })
  await Promise.resolve()
  a.button('Modo noturno neste PDF').click()
  expect(a.root.hasAttribute('data-pdf-night')).toBe(false)
  expect(b.root.hasAttribute('data-pdf-night')).toBe(true)
  a.button('Aparência deste PDF').click()
  a.nav.querySelector<HTMLButtonElement>('.pdf-appearance button')!.click()
  expect(a.root.hasAttribute('data-pdf-night')).toBe(true)
})

it('mapeia uma ocorrência em duas linhas até o texto selecionável', () => {
  const layer = document.createElement('div')
  layer.innerHTML = '<span>Leitura</span><br><span>contínua.</span>'
  const range = pdfMatchRange(layer, 'Leitura\ncontínua.', { from: 3, to: 12 })
  expect(range?.toString()).toBe('turacont')
})

it('a nota recebe os trechos disponíveis, cancela saltos antigos e reaproveita páginas na busca interna', async () => {
  const { root, nav, pages, signal } = reader()
  const card = document.body.appendChild(document.createElement('figure'))
  card.className = 'document-file'
  card.append(root)
  const getPage = vi.fn(async (page: number) => {
    if (page === 2) throw Error('página inválida')
    return { getTextContent: async () => ({ items: [{ str: 'Café cafe' }] }) }
  })
  const file = { numPages: 2, getPage } as unknown as PDFDocumentProxy
  const show = vi.fn()
  const search = pdfSearch(root, pages, nav, () => file, show, signal)
  nav.append(search.panel)
  const note = documentSearch(root)!
  const task = new AbortController(), partial = vi.fn()
  const hits = await note.search('cafe', task.signal, partial)
  expect(partial).toHaveBeenCalledOnce()
  expect(hits).toHaveLength(2)
  expect(hits[0].snippet).toContain('Café cafe')
  expect(show).not.toHaveBeenCalled()
  hits[1].show(true)
  expect(show).toHaveBeenCalledWith(1, undefined, false)
  expect(search.panel.hidden).toBe(true)
  task.abort()
  hits[0].show(true)
  expect(show).toHaveBeenCalledOnce()
  search.find('cafe', 1)
  await vi.waitFor(() => expect(search.panel.querySelector('[role=status]')?.textContent).toBe('1 de 2'))
  expect(getPage.mock.calls).toEqual([[1], [2], [2]])
  note.closeLocal()
  expect(search.panel.hidden).toBe(true)
})

it('a busca consulta páginas desmontadas, navega pela lista e descarta a consulta anterior', async () => {
  vi.useFakeTimers()
  const { root, nav, pages, signal } = reader()
  const show = vi.fn()
  const file = { numPages: 4, getPage: async (n: number) => ({
    getTextContent: async () => ({ items: [{ str: n === 2 ? 'Café da manhã' : n === 4 ? 'Cafe cafe' : 'outra coisa' }] }),
  }) } as unknown as PDFDocumentProxy
  const search = pdfSearch(root, pages, nav, () => file, show, signal)
  nav.append(search.panel)
  search.open()
  const input = search.panel.querySelector('input')!
  for (const term of ['outra', 'cafe']) {
    input.value = term
    input.dispatchEvent(new Event('input'))
  }
  await vi.advanceTimersByTimeAsync(250)
  expect(show).toHaveBeenCalledTimes(1)
  expect(show).toHaveBeenCalledWith(2, undefined, false)
  expect(search.panel.querySelector('[role=status]')?.textContent).toBe('1 de 3')
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  expect(show).toHaveBeenLastCalledWith(4, undefined, false)
  input.click()
  const list = search.panel.querySelector<HTMLElement>('.pdf-results')!
  expect(list.childElementCount).toBe(2)
  expect(list.hidden).toBe(false)
  pages.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  expect(list.hidden).toBe(true)
  expect(input.value).toBe('cafe')
  expect(search.close()).toBe(true)
  expect(document.activeElement).toBe(root)
})
