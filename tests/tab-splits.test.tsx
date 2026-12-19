import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { TabStrip } from '../src/ui/TabStrip'
import type { TabSplit } from '../src/ui/TabMenu'
import { splitColor } from '../src/ui/split-color'

const ids = ['a', 'b']
const items = ids.map((id, position) => ({ id, name: id, position, parentId: null, kind: 'page' as const }))
const panels = [{ id: 1, pageId: 'b' }, { id: 3, pageId: 'b' }]
let root: Root
let host: HTMLDivElement
const scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  if (scroll) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', scroll)
  else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
  vi.unstubAllGlobals()
})

async function render(options: Partial<TabSplit> = {}) {
  const split = { panels, open: vi.fn(), isolate: vi.fn(), closeNote: vi.fn(), closeAll: vi.fn(), limit: false, glyphs: true, colors: true, ...options }
  const select = vi.fn()
  const onCloseTabs = vi.fn()
  await act(() => root.render(<TabStrip ids={ids} items={items} activeId="a" split={split} select={select}
    media={{ sessions: new Map(), open: vi.fn() }} recentlyClosed={[]} tabGroupBasis="parent" colorTabGroups
    tabCountMode="auto" onTabCountMode={vi.fn()} onCloseTabs={onCloseTabs} onReopen={vi.fn()} onReveal={vi.fn()}
    onRename={vi.fn()} onShowInFolder={vi.fn()} onCopyLink={vi.fn()} onOrganize={vi.fn()} onToggleTabColors={vi.fn()} />))
  return { ...split, select, onCloseTabs }
}

async function menu(selector: string) {
  const target = host.querySelector(selector)!
  await act(() => { target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })) })
}

const button = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('[role=menuitem]'))
  .find(item => item.textContent === label)!

test('dividir usa a aba clicada e preserva a navegação na aba ativa', async () => {
  const { open, select, closeAll } = await render({ panels: [] })
  for (const [direction, label] of [
    ['right', 'Dividir à direita'], ['left', 'Dividir à esquerda'], ['up', 'Dividir acima'], ['down', 'Dividir abaixo'],
  ]) {
    await menu('#page-tab-b')
    expect(button('Fechar todas as divisões').disabled).toBe(true)
    await act(() => button('Dividir aba').click())
    expect(document.activeElement).toBe(button('Dividir à direita'))
    await act(() => button(label).click())
    expect(open).toHaveBeenLastCalledWith('b', direction)
  }
  expect(select).not.toHaveBeenCalled()
  expect(closeAll).not.toHaveBeenCalled()
})

test('isolar só aparece quando a aba clicada tem divisões e há outras para ocultar', async () => {
  const label = 'Isolar divisões desta nota'
  await render()
  expect(host.querySelector('.tab-show-all')).toBeNull()
  for (const selector of ['#page-tab-a', '#page-tab-b', '[role=tablist]']) {
    await menu(selector)
    expect(button(label)).toBeUndefined()
    expect(button('Mostrar todas as divisões')).toBeUndefined()
    await act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  }
  const { isolate, closeAll, select } = await render({ panels: [...panels, { id: 2, pageId: 'a' }], limit: true })
  await menu('#page-tab-b')
  await act(() => button(label).click())
  expect(isolate).toHaveBeenCalledExactlyOnceWith('b')
  expect(select).not.toHaveBeenCalled()
  expect(closeAll).not.toHaveBeenCalled()
})

test('as divisões ocultas continuam identificadas e podem ser exibidas pela faixa, por qualquer aba ou espaço livre', async () => {
  const all = [...panels, { id: 2, pageId: 'a' }]
  const { isolate, closeAll, select } = await render({ panels: all, isolatedPageId: 'a' })
  const restore = 'Mostrar todas as divisões'
  const action = 'Isolar divisões desta nota'
  const showAll = host.querySelector<HTMLButtonElement>('.tab-show-all')!
  expect(showAll.getAttribute('aria-label')).toBe(restore)
  expect(showAll.title).toBe(restore)
  expect(host.querySelectorAll('#page-tab-b .tab-splits[data-hidden] .tab-split')).toHaveLength(2)
  expect(host.querySelector('#page-tab-b')!.getAttribute('aria-description')).toBe('Divisão 1 oculta · Divisão 3 oculta')
  expect(host.querySelector('#page-tab-a .tab-splits')!.hasAttribute('data-hidden')).toBe(false)
  await act(() => showAll.click())
  for (const selector of ['#page-tab-a', '#page-tab-b', '[role=tablist]']) {
    await menu(selector)
    expect(!!button(action)).toBe(selector === '#page-tab-b')
    await act(() => button(restore).click())
  }
  expect(isolate).toHaveBeenCalledTimes(4)
  expect(isolate).toHaveBeenCalledWith()
  await menu('#page-tab-b')
  await act(() => button(action).click())
  expect(isolate).toHaveBeenLastCalledWith('b')
  expect(select).not.toHaveBeenCalled()
  expect(closeAll).not.toHaveBeenCalled()
  await render({ panels: all })
  expect(host.querySelector('.tab-show-all')).toBeNull()
  expect(host.querySelector('.tab-splits[data-hidden]')).toBeNull()
})

test('fechar divisões da nota aparece apenas na aba com divisões, mesmo quando ela está inativa', async () => {
  const { closeNote, closeAll, select, onCloseTabs } = await render()
  const label = 'Fechar divisões desta nota'
  for (const selector of ['#page-tab-a', '[role=tablist]']) {
    await menu(selector)
    expect(button(label)).toBeUndefined()
    await act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  }
  await menu('#page-tab-b')
  await act(() => button(label).click())
  expect(closeNote).toHaveBeenCalledExactlyOnceWith('b')
  expect(closeAll).not.toHaveBeenCalled()
  expect(select).not.toHaveBeenCalled()
  expect(onCloseTabs).not.toHaveBeenCalled()
})

test('fechar as divisões é global e também está disponível em espaço vazio', async () => {
  const { closeAll, select, onCloseTabs } = await render({ limit: true })
  for (const selector of ['#page-tab-a', '#page-tab-b', '[role=tablist]']) {
    await menu(selector)
    if (selector === '[role=tablist]') expect(button('Dividir aba')).toBeUndefined()
    else expect(button('Dividir aba').disabled).toBe(true)
    await act(() => button('Fechar todas as divisões').click())
  }
  expect(closeAll).toHaveBeenCalledTimes(3)
  expect(select).not.toHaveBeenCalled()
  expect(onCloseTabs).not.toHaveBeenCalled()
})

test('as cores e números das divisões respeitam as preferências sem alterar o grupo ou a aba ativa', async () => {
  await render()
  const tab = host.querySelector('#page-tab-b')!
  const chips = () => Array.from(tab.querySelectorAll<HTMLElement>('.tab-split'))
  expect(chips().map(node => node.textContent)).toEqual(['1', '3'])
  expect(chips().map(node => node.style.getPropertyValue('--tab-split-color'))).toEqual([splitColor(1), splitColor(3)])
  expect(tab.parentElement!.getAttribute('data-group-tone')).toBe('0')
  expect(tab.getAttribute('aria-selected')).toBe('false')
  await render({ colors: false })
  expect(chips().map(node => node.style.getPropertyValue('--tab-split-color'))).toEqual(['', ''])
  await render({ glyphs: false })
  expect(chips().map(node => node.textContent)).toEqual(['', ''])
  await render({ glyphs: false, colors: false })
  expect(chips()).toHaveLength(0)
  expect(tab.getAttribute('aria-description')).toBe('Divisão 1 · Divisão 3')
})
