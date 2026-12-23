import { afterEach, expect, test, vi } from 'vitest'
import { configurePrecision, registerPrecision, type PrecisionController } from '../src/editor/precision'
import { adjacentSpeed } from '../src/editor/precision-model'
import { frameCommand } from '../src/shared/media-keys'
import { formatBookmarkTime, parseBookmarkTime } from '../src/shared/web-media'

const defaults = { mediaFrameKeys: 'brackets', mediaFrameWheel: 'off' } as const
afterEach(() => { configurePrecision(defaults); document.body.replaceChildren() })

test('aceita marcadores de milissegundos nos arquivos, preservando segundos inteiros nos serviços', () => {
  for (const value of ['1:03:11.125', '63:11,125', '3791.125'])
    expect(parseBookmarkTime(value, true)).toBe(3791.125)
  expect(formatBookmarkTime(3791.125)).toBe('1:03:11.125')
  expect(formatBookmarkTime(59.9998)).toBe('1:00')
  expect(parseBookmarkTime('0,1', true)).toBe(.1)
  expect(parseBookmarkTime('0:01.234', false)).toBeUndefined()
  for (const value of ['0:60.1', '1.2345', '1.', '1.2.3', '0,', '1:2.5', '-0.1'])
    expect(parseBookmarkTime(value, true)).toBeUndefined()
})

test('a opção de teclado determina quais comandos ficam com o player', () => {
  expect(frameCommand('brackets', '[', false)).toEqual({ direction: -1, pausedOnly: false })
  expect(frameCommand('brackets', ']', false)).toEqual({ direction: 1, pausedOnly: false })
  expect(frameCommand('brackets', 'ArrowLeft', true)).toBeUndefined()
  expect(frameCommand('auto', 'ArrowLeft', false)).toEqual({ direction: -1, pausedOnly: true })
  expect(frameCommand('auto', 'ArrowRight', true)).toEqual({ direction: 1, pausedOnly: false })
  expect(frameCommand('punctuation', ',', false)?.direction).toBe(-1)
  expect(frameCommand('punctuation', '.', false)?.direction).toBe(1)
  expect(frameCommand('punctuation', 'ArrowLeft', true)).toBeUndefined()
  expect(frameCommand('shift', 'ArrowLeft', false)).toBeUndefined()
  expect(frameCommand('off', ']', false)).toBeUndefined()
})

test('os colchetes na seleção respeitam o atalho e não abrem um player remoto', () => {
  const state = { rate: 1, paused: true, seconds: 0, requiresRemoteLoad: true, unavailable: false }
  const step = vi.fn()
  const player = registerPrecision(document.createElement('figure'), {
    kind: 'video', src: 'https://example.org/clip.mp4', state: () => state, step, toggle() {}, setRate() {},
  })
  try {
    player.stepFromSelection(']')
    state.requiresRemoteLoad = false
    state.unavailable = true
    player.stepFromSelection('[')
    state.unavailable = false
    configurePrecision({ ...defaults, mediaFrameKeys: 'off' })
    player.stepFromSelection(']')
    configurePrecision({ ...defaults, mediaFrameKeys: 'punctuation' })
    player.stepFromSelection('[')
    expect(step).not.toHaveBeenCalled()
    configurePrecision(defaults)
    player.stepFromSelection(']')
    player.stepFromSelection('[')
    expect(step.mock.calls).toEqual([[1], [-1]])
  } finally { player.destroy() }
})

test('o menu e a barra aberta acompanham a troca e a desativação dos atalhos de quadro', () => {
  const card = document.body.appendChild(document.createElement('figure'))
  const player = registerPrecision(card, { kind: 'animation', src: 'clip.gif', step() {}, toggle() {}, setRate() {},
    state: () => ({ rate: 1, paused: true, seconds: 0 }) })
  try {
    player.actions().find(item => item.icon === 'controls')!.run({ x: 0, y: 0 })
    const next = card.querySelector<HTMLButtonElement>('button[aria-label="Próximo quadro"]')!
    expect(next.title).toBe('Próximo quadro · ]')
    configurePrecision({ ...defaults, mediaFrameKeys: 'punctuation' })
    player.changed()
    expect(player.actions().find(item => item.icon === 'previous')?.shortcut).toBe(',')
    expect(next.title).toBe('Próximo quadro · .')
    expect(next.getAttribute('aria-keyshortcuts')).toBe('.')
    configurePrecision({ ...defaults, mediaFrameKeys: 'off' })
    player.changed()
    expect(player.actions().some(item => item.shortcut)).toBe(false)
    expect(next.title).toBe('Próximo quadro')
    expect(next.hasAttribute('aria-keyshortcuts')).toBe(false)
  } finally { player.destroy() }
})

test('o ajuste fino respeita os extremos e usa só as velocidades oferecidas pelo player', () => {
  const state = { rate: 1, paused: true, seconds: 0 }
  expect(adjacentSpeed(state, -1)).toBe(.9)
  expect(adjacentSpeed(state, 1)).toBe(1.1)
  expect(adjacentSpeed({ ...state, rate: .1 }, -1)).toBeUndefined()
  expect(adjacentSpeed({ ...state, rate: 4 }, 1)).toBeUndefined()
  expect(adjacentSpeed({ ...state, rates: [.25, 1, 2] }, 1)).toBe(2)
  expect(adjacentSpeed({ ...state, rates: [] }, 1)).toBeUndefined()
})

test('apenas o player em foco recebe a roda e o teclado preserva comandos de edição e zoom', () => {
  const card = document.body.appendChild(document.createElement('figure'))
  const video = card.appendChild(document.createElement('video'))
  video.tabIndex = 0
  const player: PrecisionController = { kind: 'video', src: 'example', step: vi.fn(), toggle() {}, setRate() {},
    state: () => ({ rate: 1, paused: false, seconds: 0 }) }
  const registration = registerPrecision(card, player)
  const scroll = (init = {}) => video.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -1, ...init }))
  expect(scroll()).toBe(true)
  configurePrecision({ ...defaults, mediaFrameWheel: 'inverted' })
  expect(scroll()).toBe(true)
  video.focus()
  expect(scroll({ ctrlKey: true })).toBe(true)
  expect(scroll()).toBe(false)
  expect(player.step).toHaveBeenCalledExactlyOnceWith(1)
  for (const init of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }])
    expect(video.dispatchEvent(new KeyboardEvent('keydown', { key: ']', bubbles: true, cancelable: true, ...init }))).toBe(true)
  registration.destroy()
  expect(scroll()).toBe(true)
  expect(player.step).toHaveBeenCalledTimes(1)
})
