import { expect, it } from 'vitest'
import { createMoveScroll, createMoveWheel, movePreview } from '../src/editor/move-scroll'

const area = { top: 100, bottom: 900 }

it('mede 5% da altura visível em ambas as bordas e espera 150 ms contínuos', () => {
  const scroll = createMoveScroll()
  expect(scroll(0, area, 141, -30, -1, 180)).toBeUndefined()
  expect(scroll(10, area, 139, -30, -1, 180)).toEqual({ pixels: 0, mode: 'top' })
  expect(scroll(160, area, 139, -30, -1, 180)?.pixels).toBe(0)
  expect(scroll(180, area, 139, -30, -1, 180)?.pixels).toBeLessThan(0)
  expect(scroll(200, area, 880, 30, 1, 890)).toEqual({ pixels: 0, mode: 'bottom' })
  expect(scroll(300, area, 850, 30, 1, 855)).toBeUndefined()
  expect(scroll(350, area, 880, 30, 1, 890)?.pixels).toBe(0)
  expect(scroll(480, area, 880, 30, 1, 890)?.pixels).toBe(0)
  expect(scroll(520, area, 880, 30, 1, 890)?.pixels).toBeGreaterThan(0)
  expect(scroll(530, { top: 600, bottom: 900 }, 880, 30, 1, 880)).toBeUndefined()
})

it('acelera perto da borda sem depender da taxa de atualização', () => {
  function distance(y: number, interval: number) {
    const scroll = createMoveScroll()
    let pixels = 0
    for (let time = 0; time <= 1150; time += interval)
      pixels += scroll(time, area, y, 40, 1, 920)!.pixels
    return pixels
  }
  expect(distance(895, 10)).toBeGreaterThan(distance(865, 10))
  expect(Math.abs(distance(895, 10) - distance(895, 5))).toBeLessThanOrEqual(1)
})

it('revela só a guia da direção ativa e ignora o recuo horizontal junto à borda', () => {
  const scroll = createMoveScroll()
  expect(scroll(0, area, 110, -4, 0, 102)).toBeUndefined()
  expect(scroll(10, area, 400, 50, 0, 901)).toBeUndefined()
  expect(scroll(20, area, 400, -50, 1, 901)).toBeUndefined()
  expect(scroll(30, area, 400, -50, -1, 90)).toEqual({ pixels: 0, mode: 'reveal' })
  expect(scroll(230, area, 400, -50, -1, 90)?.pixels).toBeLessThan(0)
  expect(scroll(270, area, 400, -50, -1, 139)).toEqual({ pixels: -1, mode: 'reveal' })
  expect(scroll(280, area, 400, -50, -1, 140)).toBeUndefined()
})

it('rola progressivamente com o ponteiro parado fora da nota e sem inverter ao revelar um objeto grande', () => {
  const scroll = createMoveScroll()
  expect(scroll(0, area, 80, -50, -2, 90)?.pixels).toBe(0)
  const start = scroll(170, area, 80, -50, -2, 90)!
  expect(start.mode).toBe('top')
  expect(start.pixels).toBeLessThan(0)
  scroll(350, area, 80, -50, -2, 90)
  expect(scroll(370, area, 80, -50, -2, 90)!.pixels).toBeLessThan(start.pixels)
  const tall = { top: 200, height: 860 }
  expect(scroll(390, area, 200, -30, -1, 200, tall)).toBeUndefined()
  expect(scroll(400, area, 200, 30, 1, 1100, tall)?.mode).toBe('reveal')
})

it('revela a base mesmo com a alça no alto e para quando o retângulo cabe', () => {
  const scroll = createMoveScroll()
  const frame = { top: 210, height: 740 }
  expect(scroll(0, area, 190, 0, 0, 210, frame)?.mode).toBe('reveal')
  expect(scroll(200, area, 190, 0, 0, 210, frame)!.pixels).toBeGreaterThan(0)
  expect(scroll(250, area, 190, 0, 0, 135, { ...frame, top: 135 })).toBeUndefined()
  expect(scroll(260, area, 190, 0, 0, 210, { ...frame, height: 900 })).toBeUndefined()
})

it('fixa a prévia na borda ativa mesmo ao inverter a rolagem antes de cruzar a origem', () => {
  const frame = { top: 330, height: 160 }
  for (const guideY of [89, 111, 140, 355, 884, 910]) {
    expect(movePreview(area, -3, guideY, frame, 'top')).toEqual({ y: 125, height: 160, lineY: 106 })
    expect(movePreview(area, 2, guideY, frame, 'bottom')).toEqual({ y: 715, height: 160, lineY: 894 })
    expect(movePreview(area, -1, guideY, frame, 'bottom')).toEqual({ y: 740, height: 160, lineY: 721 })
    expect(movePreview(area, 1, guideY, frame, 'top')).toEqual({ y: 100, height: 160, lineY: 279 })
  }
  expect(movePreview(area, -1, 144, frame)).toEqual({ y: 163, height: 160, lineY: 144 })
})

it('preserva o tamanho do retângulo que cabe e prioriza a guia se faltar altura', () => {
  const frame = { top: 200, height: 775 }
  expect(movePreview(area, -1, 134, frame)).toEqual({ y: 125, height: 775, lineY: 106 })
  const tall = { ...frame, height: 1000 }
  expect(movePreview(area, -1, 270, tall)).toEqual({ y: 289, height: 611, lineY: 270 })
  expect(movePreview(area, 1, 700, tall)).toEqual({ y: 100, height: 581, lineY: 700 })
  expect(movePreview(area, -1, 270, tall, 'top')).toEqual({ y: 125, height: 775, lineY: 106 })
})

it('suaviza a roda, aceita a inversão imediata e devolve o controle à borda', () => {
  const wheel = createMoveWheel()
  wheel.add(0, 300, 1000, 200)
  const first = wheel.step(16, 300)!
  expect(first.pixels).toBeGreaterThan(0)
  expect(first.pixels).toBeLessThanOrEqual(16)
  wheel.add(20, 300 + first.pixels, 1000, -30)
  expect(wheel.step(32, 300 + first.pixels)!.pixels).toBeLessThan(0)
  wheel.reset()
  expect(wheel.step(48, 300)).toBeUndefined()
  wheel.add(60, 997, 1000, 500)
  expect(wheel.step(90, 997)!.pixels).toBeLessThanOrEqual(3)
  expect(wheel.step(110, 1000)).toEqual({ pixels: 0, pending: false })
})
