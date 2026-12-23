import { expect, it } from 'vitest'
import { windowPlacement } from '../electron/window-placement'

const primary = { x: 0, y: 24, width: 1440, height: 860 }
const left = { x: -1200, y: -100, width: 1200, height: 800 }
const size = { width: 954, height: 650 }

it('preserva a posição no segundo monitor e respeita a barra do sistema após mudar a escala', () => {
  const bounds = { x: -1010, y: -60, ...size }
  expect(windowPlacement(bounds, primary, [primary, left])).toEqual(bounds)
  expect(windowPlacement({ ...bounds, y: -120, width: 1380 }, primary, [primary, left]))
    .toEqual({ x: left.x, y: left.y, width: left.width, height: size.height })
})

it('centraliza na tela principal quando falta o monitor ou a posição anterior', () => {
  const centered = { x: 243, y: 129, ...size }
  expect(windowPlacement({ x: -1010, y: -60, ...size }, primary, [primary])).toEqual(centered)
  expect(windowPlacement(size, primary, [left, primary])).toEqual(centered)
})

it('mantém a janela visível na tela com a maior interseção, mesmo se só uma parte estiver visível', () => {
  expect(windowPlacement({ x: -100, y: 400, ...size }, primary, [left, primary]))
    .toEqual({ x: 0, y: 234, ...size })
  expect(windowPlacement({ x: 1390, y: 870, ...size }, primary, [primary]))
    .toEqual({ x: 486, y: 234, ...size })
})
