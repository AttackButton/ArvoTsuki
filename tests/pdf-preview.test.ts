import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openPDF } from '../src/editor/pdf-preview'
import type { Reading } from '../src/editor/attachment-reading'

const marks = vi.hoisted(() => ({
  load: vi.fn(async () => 6), page: vi.fn(), paint: vi.fn(), destroy: vi.fn(),
  find: vi.fn((id: string) => id === 'gone' ? undefined : { id, page: Number(id), boxes: [[.1, .45, .4, .1]] }), pulse: vi.fn(),
}))
vi.mock('../src/editor/pdf-marks', () => ({ pdfMarks: () => marks }))
vi.mock('pdfjs-dist', () => ({
  PDFWorker: { create: () => ({ destroy() {} }) },
  getDocument: () => ({
    async destroy() {},
    promise: Promise.resolve({
      numPages: 100,
      getPage: async (number: number) => ({
        getViewport: () => ({ width: 400, height: 600 }),
        render: () => ({ promise: Promise.resolve(), cancel() {} }),
        cleanup() {}, streamTextContent() { return String(number) },
      }),
    }),
  }),
  TextLayer: class { async render() {} cancel() {} },
}))

let host: HTMLElement
let pdf: ReturnType<typeof openPDF>
const reading = (resume = true) => ({ preferences: () => ({ pdfResume: resume }) }) as unknown as Reading
beforeEach(() => {
  vi.stubGlobal('Worker', class { terminate() {} })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.body.appendChild(document.createElement('section'))
  Object.defineProperties(host, { clientWidth: { value: 400 }, clientHeight: { value: 440 } })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function(this: HTMLElement) {
    return this.classList.contains('document-pdf-nav') ? 40 : 600
  })
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function(this: HTMLElement) {
    return this.dataset.page && !this.parentElement?.hasAttribute('data-single') ? (Number(this.dataset.page) - 1) * 608 : 0
  })
})
afterEach(() => {
  pdf.destroy()
  host.remove()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it('monta só as páginas próximas, retoma e preserva o ponto durante a troca de modo', async () => {
  pdf = openPDF(host, new Uint8Array(), reading())
  await pdf.ready
  const mounted = () => [...host.querySelectorAll<HTMLElement>('.document-pdf-page')].map(el => Number(el.dataset.page))
  expect(mounted()).toEqual([5, 6, 7])
  expect(marks.page).toHaveBeenCalledWith(6, false)
  expect(host.scrollTop).toBe(5 * 608)
  host.scrollTop = 45 * 608 + 125
  host.dispatchEvent(new Event('scroll'))
  await new Promise(resolve => requestAnimationFrame(resolve))
  expect(mounted()).toEqual([45, 46, 47])
  expect(marks.page).toHaveBeenLastCalledWith(46, true)
  const toggle = host.querySelector<HTMLButtonElement>('[aria-label="Rolagem contínua"]')!
  toggle.click()
  expect(mounted()).toEqual([46])
  expect(host.scrollTop).toBe(125)
  toggle.click()
  expect(host.scrollTop).toBe(45 * 608 + 125)
})

it('aceita o destino explícito antes e depois da abertura, sem gravá-lo como progresso', async () => {
  pdf = openPDF(host, new Uint8Array(), reading(), { pinned: 3, onPage() {} })
  const jump = (page: number) => pdf.showPoint({ id: String(page), page })
  jump(52)
  await pdf.ready
  await new Promise(resolve => requestAnimationFrame(resolve))
  expect(marks.page).toHaveBeenCalledWith(52, false)
  expect(host.scrollTop).toBe(51 * 608 + 100)
  expect(marks.pulse).toHaveBeenCalledWith('52')
  await jump(13)
  await new Promise(resolve => requestAnimationFrame(resolve))
  expect(marks.page).toHaveBeenLastCalledWith(13, false)
  expect(host.scrollTop).toBe(12 * 608 + 100)
  expect(marks.pulse).toHaveBeenLastCalledWith('13')
})

it('respeita a preferência de iniciar na primeira página', async () => {
  pdf = openPDF(host, new Uint8Array(), reading(false))
  await pdf.ready
  expect(marks.page).toHaveBeenCalledWith(1, false)
  expect(host.querySelector('input')?.value).toBe('1')
})

it('apenas o último salto realça a marcação, usando a página atual em vez da página gravada no link', async () => {
  pdf = openPDF(host, new Uint8Array(), reading())
  await pdf.ready
  pdf.showPoint({ id: '22', page: 22 })
  await pdf.showPoint({ id: '54', page: 12 })
  await new Promise(resolve => requestAnimationFrame(resolve))
  expect(marks.page).toHaveBeenLastCalledWith(54, false)
  expect(marks.pulse.mock.calls).toEqual([['54']])
  await pdf.showPoint({ id: 'gone', page: 2 })
  await new Promise(resolve => requestAnimationFrame(resolve))
  expect(marks.page).toHaveBeenLastCalledWith(2, false)
  expect(host.scrollTop).toBe(608)
  expect(marks.pulse).toHaveBeenCalledTimes(1)
})

it('renderiza somente a página pedida pela miniatura, sem barra nem texto', async () => {
  pdf = openPDF(host, new Uint8Array(), undefined, { thumbnail: true, pinned: 30, onPage() {} })
  await pdf.ready
  expect(host.querySelectorAll('canvas')).toHaveLength(1)
  expect(host.querySelector('canvas')?.getAttribute('aria-label')).toBe('Página 30')
  expect(host.querySelector('button, .pdf-text-layer')).toBeNull()
})
