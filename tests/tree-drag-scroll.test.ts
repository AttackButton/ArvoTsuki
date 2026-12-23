import { afterEach, expect, it, vi } from 'vitest'
import { createTreeDragScroll } from '../src/ui/tree-drag-scroll'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function setup() {
  let time = 0
  let next: FrameRequestCallback | undefined
  vi.spyOn(performance, 'now').mockImplementation(() => time)
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { next = run; return 1 })
  vi.stubGlobal('cancelAnimationFrame', () => { next = undefined })
  function advance(duration: number, interval = 10) {
    const end = time + duration
    while (time < end) {
      time = Math.min(time + interval, end)
      const callback = next
      next = undefined
      callback?.(time)
    }
  }
  function port(top: number, parent?: HTMLElement) {
    const el = document.createElement('div')
    if (parent) {
      el.className = 'tree-branch-scroll'
      parent.append(el)
    }
    Object.defineProperties(el, { scrollHeight: { value: 2048 }, clientHeight: { value: 256 } })
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 200, 256))
    el.scrollTop = 500
    return el
  }
  const root = port(100)
  const scroll = createTreeDragScroll(root)
  return {
    root, port, advance, stop: scroll.stop, scheduled: () => !!next,
    update: (hit: Element, y: number, x = 80) => scroll.update(hit, x, y),
  }
}

it('espera 300 ms, acelera junto à borda, freia ao recuar e para sem inércia', () => {
  const { root, update, advance } = setup()
  update(root, 100)
  advance(300)
  expect(root.scrollTop).toBe(500)
  advance(250)
  expect(500 - root.scrollTop).toBeCloseTo((40 + 192) / 2 * 0.25)
  const full = root.scrollTop
  advance(1000)
  expect(full - root.scrollTop).toBeCloseTo(192)
  update(root, 116)
  const slow = root.scrollTop
  advance(1000)
  expect(slow - root.scrollTop).toBeCloseTo(78)
  expect(update(root, 132)).toBe(false)
  const stopped = root.scrollTop
  advance(1000)
  expect(root.scrollTop).toBe(stopped)
})

it('acumula frações de pixel pelo tempo e limita o salto após um quadro demorado', () => {
  function travel(interval: number) {
    const { root, update, advance, stop } = setup()
    update(root, 103)
    advance(1300, interval)
    const position = root.scrollTop
    advance(500, 500)
    expect(position - root.scrollTop).toBeLessThan(10)
    stop()
    return position
  }
  expect(Math.abs(travel(7) - travel(17))).toBeLessThan(1)
})

it('reavalia a lista durante a espera, mantém a lista em movimento e pausa 350 ms antes de passar ao pai', () => {
  const { root, port, advance, update } = setup()
  const child = port(100, root)
  update(root, 101)
  advance(100)
  update(child, 101)
  advance(400)
  expect(root.scrollTop).toBe(500)
  expect(child.scrollTop).toBeLessThan(500)
  child.scrollTop = 0
  update(child, 101)
  const sibling = port(100, root)
  update(sibling, 101)
  advance(350)
  expect(root.scrollTop).toBe(500)
  advance(100)
  expect(root.scrollTop).toBeLessThan(500)
  expect(sibling.scrollTop).toBe(500)
  update(sibling, 355)
  const atTurn = root.scrollTop
  advance(500)
  expect(root.scrollTop).toBe(atTurn)
  expect(sibling.scrollTop).toBeGreaterThan(500)
})

it('um ramo com apenas 8 px visíveis nunca inverte o sentido da borda externa', () => {
  const { root, port, advance, update } = setup()
  const bottom = port(348, root)
  update(bottom, 349)
  advance(500)
  expect(root.scrollTop).toBeGreaterThan(500)
  expect(bottom.scrollTop).toBe(500)
  const top = port(-148, root)
  const previous = root.scrollTop
  update(top, 107)
  advance(500)
  expect(root.scrollTop).toBeLessThan(previous)
  expect(top.scrollTop).toBe(500)
})

it('acima e abaixo da árvore alcança o limite sem insistir e aceita inverter', () => {
  const { root, update, advance, scheduled } = setup()
  const outside = document.createElement('div')
  for (const [y, limit, start] of [[10, 0, 10], [600, 1792, 1782]]) {
    root.scrollTop = start
    expect(update(outside, y)).toBe(true)
    advance(1000)
    expect(root.scrollTop).toBe(limit)
    expect(scheduled()).toBe(false)
    expect(update(outside, y)).toBe(false)
    expect(scheduled()).toBe(false)
  }
})

it('usa a margem da nota visível e preserva os destinos de Favoritos', () => {
  const { root, update } = setup()
  const workspace = document.createElement('div')
  workspace.className = 'workspace'
  workspace.innerHTML = '<div class="paper-scroll"><div class="paper"></div></div><button class="favorites-toggle"></button>'
  workspace.append(root)
  const paper = workspace.querySelector('.paper')!
  vi.spyOn(paper, 'getBoundingClientRect').mockReturnValue(new DOMRect(350, 130, 500, 500))
  expect(update(workspace, 380, 349)).toBe(true)
  expect(update(workspace, 380, 350)).toBe(false)
  expect(update(workspace, 220, 349)).toBe(false)
  expect(update(workspace.querySelector('button')!, 30)).toBe(false)
})
