import { afterEach, expect, it, vi } from 'vitest'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { chapterTarget, pdfOutline } from '../src/editor/pdf-outline'

const pageRef = { num: 39, gen: 0 }
const file = {
  numPages: 4,
  getPageIndex: async () => 1,
  getDestination: async (name: string) => name === 'intro' ? [pageRef, { name: 'XYZ' }, null, 600, null] : null,
  getPage: async (n: number) => ({
    getViewport: () => n === 3
      ? { rotation: 90, height: 400, convertToViewportPoint: (x: number, y: number) => [y, x] }
      : { rotation: 0, height: 800, convertToViewportPoint: (x: number, y: number) => [x, 800 - y] },
  }),
} as unknown as PDFDocumentProxy

afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('resolve destinos por nome e coordenadas, inclusive em página girada, sem navegar para fora do PDF', async () => {
  expect(await chapterTarget(file, 'intro')).toEqual({ page: 2, y: .25 })
  expect(await chapterTarget(file, [pageRef, { name: 'FitH' }, 200])).toEqual({ page: 2, y: .75 })
  expect(await chapterTarget(file, [2, { name: 'XYZ' }, 200, 0, 1])).toEqual({ page: 3, y: .5 })
  expect(await chapterTarget(file, [0, { name: 'FitR' }, 100, 50, 200, 400])).toEqual({ page: 1, y: .5 })
  expect(await chapterTarget(file, [3, { name: 'Fit' }])).toEqual({ page: 4 })
  expect(await chapterTarget(file, [4, { name: 'Fit' }])).toBeUndefined()
  expect(await chapterTarget(file, 'https://example.org')).toBeUndefined()
})

function reader(outline: unknown) {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const root = document.body.appendChild(document.createElement('section'))
  const nav = root.appendChild(document.createElement('div'))
  const mode = nav.appendChild(document.createElement('button'))
  const go = vi.fn()
  const controller = new AbortController()
  const view = pdfOutline(root, nav, mode, go, controller.signal)
  const getOutline = vi.fn(async () => outline)
  view.ready({ ...file, getOutline } as unknown as PDFDocumentProxy)
  const toggle = nav.querySelector<HTMLButtonElement>('button[aria-label="Sumário do PDF"]')!
  const panel = nav.querySelector<HTMLElement>('.pdf-outline')!
  return { nav, go, controller, toggle, panel, getOutline }
}

it('monta os subtítulos sob demanda e alterna os painéis sem perder a expansão', async () => {
  const { nav, go, toggle, panel, controller, getOutline } = reader([{
    title: 'Parte I', items: [{ title: 'Introdução', dest: 'intro', items: [] }],
  }])
  const close = vi.fn()
  nav.addEventListener('pdf-close-panel', close)
  expect(getOutline).not.toHaveBeenCalled()
  toggle.click()
  await Promise.resolve()
  expect(close).toHaveBeenCalledOnce()
  expect(panel.hidden).toBe(false)
  expect(panel.textContent).not.toContain('Introdução')
  panel.querySelector<HTMLButtonElement>('[aria-expanded=false]')!.click()
  expect(panel.textContent).toContain('Introdução')
  nav.dispatchEvent(new Event('pdf-close-outline'))
  expect(panel.hidden).toBe(true)
  toggle.click()
  expect(getOutline).toHaveBeenCalledOnce()
  panel.querySelector<HTMLButtonElement>('li li .pdf-chapter')!.click()
  await vi.waitFor(() => expect(go).toHaveBeenCalledWith(2, .25))
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  controller.abort()
})

it('explica quando não há sumário incorporado', async () => {
  const { toggle, panel, controller } = reader(null)
  toggle.click()
  await Promise.resolve()
  expect(panel.textContent).toContain('Este PDF não tem sumário.')
  controller.abort()
})
