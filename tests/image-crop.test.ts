import { expect, it } from 'vitest'
import { adjustCrop, dragCrop, handles, initialEdit, oriented, transformEdit, type Orientation } from '../src/ui/image-crop'

const size = { width: 101, height: 57 }
const crop = { x: 4, y: 9, width: 23, height: 17 }
const initial = { ...initialEdit(size), crop, contrast: 12 }
const origin = { x: 0, y: 0 }

it('desenha nas duas direções e limita o recorte aos pixels da imagem', () => {
  expect(dragCrop(crop, size, 'draw', { x: 47.7, y: 61 }, { x: -10, y: 9.4 }))
    .toEqual({ x: 0, y: 9, width: 48, height: 48 })
  expect(dragCrop(crop, size, 'draw', { x: 100, y: 56 }, { x: 101, y: 57 }))
    .toEqual({ x: 100, y: 56, width: 1, height: 1 })
  expect(dragCrop(crop, size, 'move', origin, { x: 999, y: -100 }))
    .toEqual({ ...crop, x: size.width - crop.width, y: 0 })
})

it.each(handles)('a alça %s nunca inverte nem apaga a área escolhida', handle => {
  for (const x of [-150, 0, 150]) for (const y of [-100, 0, 100]) {
    const area = dragCrop(crop, size, handle, origin, { x, y })
    expect(area.x).toBeGreaterThanOrEqual(0)
    expect(area.y).toBeGreaterThanOrEqual(0)
    expect(area.width).toBeGreaterThanOrEqual(1)
    expect(area.height).toBeGreaterThanOrEqual(1)
    expect(area.x + area.width).toBeLessThanOrEqual(size.width)
    expect(area.y + area.height).toBeLessThanOrEqual(size.height)
    if (!handle.includes('w')) expect(area.x).toBe(crop.x)
    if (!handle.includes('n')) expect(area.y).toBe(crop.y)
    if (!handle.includes('e')) expect(area.x + area.width).toBe(crop.x + crop.width)
    if (!handle.includes('s')) expect(area.y + area.height).toBe(crop.y + crop.height)
  }
})

it('os campos numéricos aceitam o último pixel e limitam a largura e a altura', () => {
  expect(adjustCrop(crop, size, 'x', 401)).toEqual({ ...crop, x: 100, width: 1 })
  expect(adjustCrop(crop, size, 'y', 57)).toEqual({ ...crop, y: 56, height: 1 })
  expect(adjustCrop(crop, size, 'width', 401).width).toBe(97)
  expect(adjustCrop(crop, size, 'height', -1).height).toBe(1)
})

it('mantém a seleção nos mesmos pixels em rotações e espelhamentos combinados', () => {
  const transform = (...ops: Orientation[]) => ops.reduce((state, op) =>
    transformEdit(state, oriented(size, state.turns), op), initial)
  expect(transform('right').crop).toEqual({ x: 31, y: 4, width: 17, height: 23 })
  expect(transform('left').crop).toEqual({ x: 9, y: 74, width: 17, height: 23 })
  expect(transform('right', 'right', 'right', 'right')).toEqual(initial)
  expect(transform('horizontal', 'right')).toEqual(transform('left', 'horizontal'))
  expect(transform('vertical', 'horizontal')).toEqual(transform('right', 'right'))
  expect(transform('vertical', 'left', 'horizontal', 'left', 'right', 'right')).toEqual(initial)
})
