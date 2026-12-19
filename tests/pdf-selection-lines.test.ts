import { afterEach, expect, it, vi } from 'vitest'
import { selectionMark } from '../src/editor/pdf-annotations'
import { pdfMatchRange } from '../src/editor/pdf-search'
import { restoreSelectionGaps } from '../src/editor/pdf-text-lines'

const texts = ['A tarde chegou', 'todos cantam.', 'Noite de luar', 'cada olhar.']
function page(top = [10, 17.5, 31.5, 39]) {
  const pages = document.body.appendChild(document.createElement('section'))
  const frame = pages.appendChild(document.createElement('div'))
  frame.className = 'document-pdf-page'
  frame.dataset.page = '1'
  const layer = frame.appendChild(document.createElement('div'))
  layer.className = 'pdf-text-layer'
  for (const [i, y] of top.entries()) {
    if (i) layer.append(document.createElement('br'))
    const span = layer.appendChild(document.createElement('span'))
    span.style.top = y + '%'
    span.style.setProperty('--font-height', '11px')
    span.textContent = texts[i]
  }
  return { pages, frame, layer }
}

afterEach(() => {
  document.getSelection()?.removeAllRanges()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

it('mantém a estrofe na seleção e nas marcações sem deslocar a busca da página', () => {
  const { pages, frame, layer } = page()
  const next = layer.children[4].firstChild
  const raw = texts.join('\n')
  restoreSelectionGaps(layer, 200)
  expect(layer.querySelectorAll('br')).toHaveLength(4)
  expect(layer.querySelector('br + br')?.nextElementSibling?.firstChild).toBe(next)
  expect(layer.textContent).toBe(texts.join(''))
  const from = raw.indexOf('Noite')
  expect(pdfMatchRange(layer, raw, { from, to: from + 5 })?.toString()).toBe('Noite')

  const box = new DOMRect(0, 0, 100, 200)
  vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue(box)
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [box] })
  try {
    const selection = document.getSelection()!
    selection.selectAllChildren(layer)
    expect(selectionMark(pages)?.label).toBe('A tarde chegou\ntodos cantam.\n\nNoite de luar\ncada olhar.')
  } finally {
    Reflect.deleteProperty(Range.prototype, 'getClientRects')
  }
})

it('respeita intervalos regulares, quebras já explícitas, rotações e mudanças de fonte', () => {
  for (const positions of [[10, 20, 30, 40], [10, 25, 40, 55]]) {
    const uniform = page(positions).layer
    restoreSelectionGaps(uniform, 200)
    expect(uniform.querySelectorAll('br')).toHaveLength(3)
  }
  const existing = page().layer
  existing.children[3].after(document.createElement('br'))
  restoreSelectionGaps(existing, 200)
  expect(existing.querySelectorAll('br')).toHaveLength(4)
  for (const [property, value] of [['--font-height', '24px'], ['--rotate', '90deg']]) {
    const { layer } = page()
    layer.querySelectorAll('span')[2].style.setProperty(property, value)
    restoreSelectionGaps(layer, 200)
    expect(layer.querySelectorAll('br')).toHaveLength(3)
  }
})
