import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePageZoomInput } from '../src/ui/usePageZoomInput'

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>
let zoom: number

function Page({ shortcuts }: { shortcuts?: Record<string, string> }) {
  const area = useRef<HTMLElement>(null)
  usePageZoomInput(area, 'page', () => zoom, value => { zoom = value }, shortcuts)
  return <><article ref={area}><p>Nota</p></article><input /></>
}

beforeEach(async () => {
  zoom = 100
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(() => root.render(<Page />))
})

afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it('trocar o zoom desativa os atalhos e aliases anteriores sem afetar a roda ou os campos', async () => {
  const page = host.querySelector('p')!
  const key = (key: string, target: Element = page) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }))
  await act(() => root.render(<Page shortcuts={{ zoomIn: 'Ctrl+j', zoomOut: '', zoomReset: 'Ctrl+r' }} />))
  for (const old of ['=', '+', '-', '0']) expect(key(old)).toBe(true)
  expect(key('j', host.querySelector('input')!)).toBe(true)
  expect(zoom).toBe(100)
  expect(key('j')).toBe(false)
  expect(zoom).toBe(110)
  page.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true }))
  expect(zoom).toBe(120)
  expect(key('r')).toBe(false)
  expect(zoom).toBe(100)
  await act(() => root.render(<Page />))
  expect(key('j')).toBe(true)
  expect(key('=')).toBe(false)
  expect(zoom).toBe(110)
})

it('acumula deltas pequenos do touchpad e deixa a rolagem comum e externa seguir normalmente', () => {
  const page = host.querySelector('p')!
  function wheel(target: Element, deltaY: number, ctrlKey = true) {
    return target.dispatchEvent(new WheelEvent('wheel', { deltaY, ctrlKey, bubbles: true, cancelable: true }))
  }
  expect(wheel(page, -2, false)).toBe(true)
  expect(wheel(host, -120)).toBe(true)
  expect(zoom).toBe(100)
  for (let i = 0; i < 6; i++) expect(wheel(page, -3)).toBe(false)
  expect(zoom).toBe(110)
  wheel(page, -60)
  expect(zoom).toBe(120)
  wheel(page, 120)
  expect(zoom).toBe(110)
})

it('reconhece Ctrl+mais no ABNT2 e no numérico e preserva atalhos durante a edição de campos', () => {
  const page = host.querySelector('p')!
  function key(target: Element, key: string, init: KeyboardEventInit = {}) {
    return target.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true, ...init }))
  }
  expect(key(page, '+', { code: 'Equal', shiftKey: true })).toBe(false)
  expect(key(page, '+', { code: 'NumpadAdd' })).toBe(false)
  expect(key(page, '=', { code: 'Equal' })).toBe(false)
  expect(key(page, '-', { code: 'NumpadSubtract' })).toBe(false)
  expect(key(page, 'Unidentified', { code: 'NumpadSubtract' })).toBe(false)
  expect(key(page, 'Unidentified', { code: 'NumpadAdd' })).toBe(false)
  expect(zoom).toBe(120)
  expect(key(page, '=', { altKey: true })).toBe(true)
  expect(key(page, '=', { isComposing: true })).toBe(true)
  expect(key(page, 'Insert', { code: 'Numpad0' })).toBe(true)
  expect(key(host.querySelector('input')!, '-')).toBe(true)
  expect(zoom).toBe(120)
  expect(key(page, '0', { code: 'Numpad0' })).toBe(false)
  expect(zoom).toBe(100)
})
