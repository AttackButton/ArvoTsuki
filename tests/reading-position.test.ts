import { Editor } from '@tiptap/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editorExtensions } from '../src/editor/schema'
import { captureReadingPosition, restoreReadingPosition } from '../src/ui/reading-position'

const revision = 'a'.repeat(64)
const saved = { top: 1200, left: 36, anchor: { pos: 0, offset: -125, revision } }
let area: HTMLElement
let editor: Editor
let resize: () => void
let stop: (() => void) | undefined
let cardHeight: number
let cardStart: number

beforeEach(() => {
  area = document.body.appendChild(document.createElement('article'))
  const video = '<figure data-notarium="media"><a href="https://example.org/aula.mp4">Aula</a></figure>'
  editor = new Editor({ element: area.appendChild(document.createElement('div')),
    extensions: editorExtensions(), content: video + video + '<p>Fim</p>' })
  const view = editor.view
  cardHeight = 35
  cardStart = 500
  Object.defineProperty(area, 'scrollHeight', { get: () => cardStart + cardHeight + 1000 })
  area.getBoundingClientRect = () => new DOMRect(0, 100, 900, 600)
  view.dom.getBoundingClientRect = () => new DOMRect(0, 100 - area.scrollTop, 900, area.scrollHeight)
  const cards = view.dom.querySelectorAll('figure')
  expect(cards).toHaveLength(2)
  cards.forEach((card, i) => {
    card.getBoundingClientRect = () => new DOMRect(0, 100 + cardStart + i * cardHeight - area.scrollTop, 260, cardHeight)
  })
  // Both narrow cards can resolve to the same boundary at the pane midpoint.
  vi.spyOn(view, 'posAtCoords').mockReturnValue({ pos: 1, inside: -1, affinity: -1 })
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback }
    observe() {}
    disconnect() {}
  })
})

afterEach(() => {
  stop?.()
  stop = undefined
  editor.destroy()
  area.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('a borda entre vídeos adjacentes identifica o cartão que cruza o topo da leitura', () => {
  cardHeight = 230
  for (const pos of [0, 1]) {
    area.scrollTop = cardStart + pos * cardHeight + 133
    expect(captureReadingPosition(area, editor.view, revision).anchor).toEqual({ pos, offset: -133, revision })
  }
})

it('uma rolagem automática antes do redimensionamento mantém a referência até a miniatura aparecer', () => {
  stop = restoreReadingPosition(area, editor.view, revision, saved)
  expect(area.scrollTop).toBeLessThan(cardStart + cardHeight)
  expect(captureReadingPosition(area, editor.view, revision).anchor).toEqual(saved.anchor)
  cardStart += 24
  area.scrollTop += 24
  area.dispatchEvent(new Event('scroll'))
  cardHeight = 230
  resize()
  expect(area.scrollTop).toBe(cardStart + 125)
  expect(editor.view.dom.scrollLeft).toBe(36)
})

it.each(['wheel', 'pointerdown', 'keydown', 'beforeinput', 'scroll'])(
  'a ação %s interrompe o ajuste e uma nova posição substitui a provisória', event => {
    stop = restoreReadingPosition(area, editor.view, revision, saved)
    area.scrollTop = cardStart + 12
    area.dispatchEvent(new Event(event, { bubbles: true }))
    cardHeight = 230
    resize()
    expect(area.scrollTop).toBe(cardStart + 12)
    expect(captureReadingPosition(area, editor.view, revision).anchor?.offset).toBe(-12)
  })

it('ignora a referência de outra revisão e conserva as duas rolagens', () => {
  stop = restoreReadingPosition(area, editor.view, 'b'.repeat(64), saved)
  expect(area.scrollTop).toBe(saved.top)
  expect(editor.view.dom.scrollLeft).toBe(saved.left)
})
