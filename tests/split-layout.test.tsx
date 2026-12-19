import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { canIsolate, initialLayout, isolatedLayout, leafIds, MAX_PANES, paneDivider, removeLeaf, resizeSplit, rotateSplit, splitGeometry, splitLeaf, swapSplit,
  type SplitLayout } from '../src/ui/split-layout'
import { SplitWorkspace } from '../src/ui/SplitWorkspace'

test('isolar mantém as abas, as proporções dos pares visíveis e a árvore completa intacta', () => {
  const pair = splitLeaf(splitLeaf(initialLayout, 0, 1, 'right'), 1, 2, 'down')
  const sized = resizeSplit(pair, paneDivider(pair, 2)!.branch, .35)
  const all = splitLeaf(splitLeaf(sized, 0, 3, 'left'), 1, 4, 'up')
  const panels = [1, 2, 3, 4].map(id => ({ id, pageId: id <= 2 ? 'a' : 'b' }))
  expect(canIsolate(panels, 'a')).toBe(true)
  expect(canIsolate(panels.slice(0, 2), 'a')).toBe(false)
  expect(canIsolate(panels, 'c')).toBe(false)
  expect(isolatedLayout(all, panels, 'a')).toEqual(sized)
  expect(leafIds(isolatedLayout(all, panels, 'b'))).toEqual([3, 0, 4])
  expect(leafIds(all)).toEqual([3, 0, 4, 1, 2])
})

test('inverter e girar usam a divisória local e conservam as proporções e os grupos vizinhos', () => {
  const columns = splitLeaf(initialLayout, 0, 1, 'left')
  const nested = splitLeaf(splitLeaf(columns, 0, 2, 'down'), 1, 3, 'right')
  const layout = resizeSplit(nested, paneDivider(nested, 1)!.branch, .375)
  const { branch, direction } = paneDivider(layout, 1)!
  expect(direction).toBe('right')
  expect(paneDivider(layout, 3)?.direction).toBe('left')
  expect(paneDivider(layout, 7)).toBeUndefined()
  expect(paneDivider(initialLayout, 0)).toBeUndefined()
  const moved = swapSplit(layout, branch)
  expect(leafIds(moved)).toEqual([3, 1, 0, 2])
  expect(paneDivider(moved, 1)?.branch.ratio).toBe(.625)
  expect(paneDivider(moved, 1)?.direction).toBe('left')
  const rotated = rotateSplit(moved, paneDivider(moved, 1)!.branch)
  expect(leafIds(rotated)).toEqual(leafIds(moved))
  expect(paneDivider(rotated, 1)?.direction).toBe('up')
  expect(paneDivider(rotated, 3)?.direction).toBe('down')
  expect(paneDivider(rotated, 1)?.branch.ratio).toBe(.625)
  expect(paneDivider(rotated, 2)?.branch).toBe(paneDivider(layout, 2)?.branch)
  expect(rotateSplit(rotated, paneDivider(rotated, 1)!.branch)).toEqual(moved)
  expect(swapSplit(moved, paneDivider(moved, 1)!.branch)).toEqual(layout)
  expect(swapSplit(rotated, branch)).toBe(rotated)
})

test('mistura os dois eixos e fecha só o painel escolhido, preservando as demais proporções', () => {
  const left = splitLeaf(initialLayout, 0, 1, 'left')
  const up = splitLeaf(left, 1, 2, 'up')
  const down = splitLeaf(up, 0, 3, 'down')
  const layout = splitLeaf(down, 3, 4, 'right')
  expect(leafIds(layout)).toEqual([2, 1, 0, 3, 4])
  const bars = splitGeometry(layout, 1207, 807).dividers
  expect(bars.map(bar => bar.branch.axis)).toEqual(['x', 'y', 'y', 'x'])
  const resized = resizeSplit(layout, bars[3].branch, .6)
  const closed = removeLeaf(resized, 1)
  expect(leafIds(closed)).toEqual([2, 0, 3, 4])
  const { panes, dividers } = splitGeometry(closed, 1207, 807)
  expect(panes.get(2)).toEqual({ left: 0, top: 0, width: 600, height: 807 })
  expect(panes.get(0)).toEqual({ left: 607, top: 0, width: 600, height: 400 })
  expect(panes.get(3)).toMatchObject({ top: 407, left: 607, width: 356, height: 400 })
  expect(dividers.map(bar => bar.branch.ratio)).toEqual([.5, .5, .6])
  expect(removeLeaf(closed, 0)).toBe(closed)
  expect(removeLeaf(closed, 1)).toBe(closed)
  expect([2, 3, 4].reduce(removeLeaf, closed)).toBe(initialLayout)
})

test('rejeita identificadores repetidos, alvos ausentes e a sétima área', () => {
  let layout: SplitLayout = initialLayout
  for (let id = 1; id < MAX_PANES; id++) layout = splitLeaf(layout, id - 1, id, 'right')
  expect(leafIds(layout)).toEqual([0, 1, 2, 3, 4, 5])
  expect(splitLeaf(layout, 0, 6, 'up')).toBe(layout)
  layout = removeLeaf(layout, 3)
  expect(splitLeaf(layout, 3, 6, 'left')).toBe(layout)
  expect(splitLeaf(layout, 2, 1, 'down')).toBe(layout)
  expect(leafIds(splitLeaf(layout, 2, 3, 'right'))).toEqual([0, 1, 2, 3, 4, 5])
})

test('janelas estreitas preservam o mínimo de cada ramo e recuperam o ajuste ao ampliar', () => {
  const group = splitLeaf(splitLeaf(initialLayout, 0, 1, 'right'), 1, 2, 'right')
  const layout = resizeSplit(group, splitGeometry(group, 1000, 500).dividers[0].branch, .7)
  const narrow = splitGeometry(layout, 320, 100)
  expect(narrow.minWidth).toBeGreaterThan(320)
  const widths = [...narrow.panes.values()].map(pane => pane.width)
  expect(widths).toEqual([208, 208, 208])
  for (const bar of narrow.dividers) expect(bar.value).toBe(bar.max)
  expect(splitGeometry(layout, 1507, 500).panes.get(0)?.width).toBe(1050)
})

test('preserva o DOM ao dividir, redimensionar pelo teclado ou ponteiro e fechar tudo', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class {
    observe(node: HTMLElement) {
      Object.defineProperties(node, { clientWidth: { value: 807 }, clientHeight: { value: 600 } })
    }
    disconnect() {}
  })
  const host = document.createElement('div')
  const root = createRoot(host)
  const render = (layout: SplitLayout) => root.render(<SplitWorkspace layout={layout} onLayout={render}>
    {leafIds(layout).map(id => <article key={id} data-pane={id}><video /></article>)}
    <article key="cached" hidden />
  </SplitWorkspace>)
  try {
    await act(() => render(initialLayout))
    const video = host.querySelector('video')!
    const article = video.parentElement!
    const parent = article.parentElement
    await act(() => render(splitLeaf(initialLayout, 0, 1, 'left')))
    expect(host.querySelector('[data-pane="0"] video')).toBe(video)
    expect(article.parentElement).toBe(parent)
    expect(article.style.left).toBe('407px')
    const separator = host.querySelector<HTMLElement>('[role=separator]')!
    await act(() => { separator.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' })) })
    expect(article.style.left).toBe('419px')
    await act(() => { separator.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })
    expect(article.style.left).toBe('407px')
    await act(() => render(splitLeaf(initialLayout, 0, 1, 'down')))
    expect(separator.getAttribute('aria-orientation')).toBe('horizontal')
    separator.setPointerCapture = vi.fn()
    const pointer = (type: string, y: number) => act(() => {
      separator.dispatchEvent(new PointerEvent(type, { isPrimary: true, pointerId: 5, clientY: y, bubbles: true }))
    })
    await pointer('pointerdown', 300)
    await pointer('pointermove', 345)
    expect(article.style.height).toBe('342px')
    await pointer('lostpointercapture', 345)
    expect(article.style.height).toBe('297px')
    await pointer('pointerdown', 300)
    await pointer('pointerup', 270)
    expect(article.style.height).toBe('267px')
    await act(() => render(initialLayout))
    expect(host.querySelector('video')).toBe(video)
    expect(article.parentElement).toBe(parent)
    expect(article.style.left).toBe('')
    expect(host.querySelector('[role=separator]')).toBeNull()
  } finally {
    await act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
