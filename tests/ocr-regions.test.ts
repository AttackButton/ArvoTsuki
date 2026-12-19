// @vitest-environment node
import { expect, it } from 'vitest'
import { detectRegions, prepareRegion, type Raster, type Region } from '../electron/ocr-regions'

function canvas(width: number, height: number, gray = 250): Raster {
  return { width, height, data: new Uint8Array(width * height).fill(gray) }
}

function rectangle(src: Raster, x: number, y: number, w: number, h: number, gray: number) {
  for (let i = y; i < y + h; i++) {
    const start = i * src.width + x
    src.data.fill(gray, start, start + w)
  }
}

// Each isolated stroke is one component. Independent of fonts or OCR models.
function label(src: Raster, x: number, y: number, count: number, height = 6, gray = 0) {
  for (let i = 0; i < count; i++) rectangle(src, x + 6 * i, y, 3, height, gray)
}

function pgm(crop: ReturnType<typeof prepareRegion>) {
  const width = crop.scaledWidth + 2 * crop.border, height = crop.scaledHeight + 2 * crop.border
  const header = 'P5\n' + width + ' ' + height + '\n255\n'
  const image = Buffer.from(crop.image)
  expect(image.subarray(0, header.length).toString()).toBe(header)
  expect(image.length).toBe(header.length + width * height)
  return image.subarray(header.length)
}

it('separa controles na mesma faixa, coluna lateral, título e parágrafo com outra altura', () => {
  const src = canvas(300, 180)
  label(src, 3, 3, 6)
  label(src, 55, 3, 5)
  label(src, 195, 3, 4)
  rectangle(src, 237, 0, 56, 16, 67)
  label(src, 246, 4, 7, 6, 250)
  label(src, 12, 40, 15, 16)
  label(src, 12, 63, 18, 16)
  label(src, 12, 90, 19)
  label(src, 12, 103, 12)
  label(src, 12, 116, 22)
  label(src, 187, 71, 10)
  const original = src.data.slice()
  expect(detectRegions(src)).toMatchObject([
    { left: 3, top: 3, right: 36, length: 1 },
    { left: 55, top: 3, right: 82, length: 1 },
    { left: 195, top: 3, right: 216, length: 1 },
    { left: 246, top: 4, light: true, length: 1 },
    { left: 12, top: 40, height: 16, length: 2, bottom: 79 },
    { left: 187, top: 71, height: 6, length: 1 },
    { left: 12, top: 90, height: 6, length: 3, bottom: 122 },
  ])
  expect(src.data.every((value, i) => value === original[i])).toBe(true)
})

it('recorta até as bordas reais, inverte o texto claro e mantém o mapeamento de pixels', () => {
  const src = canvas(48, 20, 20)
  label(src, 0, 14, 6, 6, 250)
  const [line] = detectRegions(src)
  const crop = prepareRegion(src, line, 1)
  expect(crop).toMatchObject({ left: 0, top: 10, width: 37, height: 10, border: 10, scaledWidth: 37, scaledHeight: 10 })
  const pixels = pgm(crop)
  expect(pixels[0]).toBe(255)
  expect(pixels[10 * 57 + 10]).toBe(235)
  expect(pixels[14 * 57 + 10]).toBe(5)
  expect(pixels.at(-1)).toBe(255)
  expect(prepareRegion(src, line).scale).toBe(2.5)
  expect(prepareRegion(src, line, 3, true).image).toEqual(prepareRegion(src, line, 3).image)
})

it('amplia blocos pequenos e conserva tons intermediários na segunda tentativa', () => {
  const src = canvas(60, 30, 235)
  label(src, 8, 4, 7, 6, 180)
  label(src, 8, 16, 5, 6, 180)
  const [paragraph] = detectRegions(src)
  const crop = prepareRegion(src, paragraph)
  expect(crop).toMatchObject({ scale: 2.5, width: 47, scaledWidth: 118, border: 0 })
  expect(new Set(pgm(crop))).toEqual(new Set([0, 255]))
  const alt = pgm(prepareRegion(src, paragraph, undefined, true))
  expect(new Set(alt).size).toBeGreaterThan(3)
  expect(alt.some(value => value < 40)).toBe(true)
  expect(alt.some(value => value > 235)).toBe(true)
})

it('detecta um rótulo curto de baixo contraste nas duas polaridades', () => {
  for (const [paper, ink] of [[190, 170], [170, 190]]) {
    const src = canvas(42, 24, paper)
    label(src, 10, 7, 2, 8, ink)
    const regions = detectRegions(src)
    expect(regions).toMatchObject([{ n: 2, light: paper < ink, top: 7, left: 10 }])
    const pixels = pgm(prepareRegion(src, regions[0], 1, true))
    const stride = 9 + 2 * 5 + 2 * 10
    expect(pixels[15 * stride + 15]).toBeLessThan(pixels[15 * stride + 14] - 40)
  }
})

it('completa a mesma linha através de painéis cinza com texto escuro ou claro e de uma área escura', () => {
  const src = canvas(300, 100, 255)
  rectangle(src, 8, 8, 80, 32, 184)
  label(src, 18, 17, 9, 12, 22)
  rectangle(src, 112, 8, 80, 32, 176)
  label(src, 122, 17, 8, 12, 255)
  rectangle(src, 202, 8, 80, 32, 20)
  label(src, 214, 17, 7, 12, 160)
  // Two components with slightly different heights on the same baseline.
  rectangle(src, 16, 64, 2, 12, 20)
  rectangle(src, 21, 67, 3, 9, 20)
  expect(detectRegions(src)).toMatchObject([
    { left: 18, light: false, top: 17, n: 9 },
    { left: 122, light: true, top: 17, n: 8 },
    { left: 214, light: true, top: 17, n: 7 },
    { left: 16, light: false, top: 64, n: 2 },
  ])
})

it('inclui marcadores pequenos à esquerda de várias linhas, sem capturar divisórias', () => {
  const src = canvas(120, 80)
  for (const y of [10, 31, 52]) {
    label(src, 30, y, 9, 10)
    rectangle(src, 17, y + 4, 3, 3, 0)
  }
  const [list] = detectRegions(src)
  expect(list).toMatchObject({ left: 30, length: 3 })
  const crop = prepareRegion(src, list, 1)
  expect(crop.left).toBeLessThan(17)
  expect(pgm(crop)[(14 - crop.top) * crop.width + 17 - crop.left]).toBe(0)
  rectangle(src, 17, 0, 3, src.height, 0)
  expect(prepareRegion(src, list).left).toBe(24)
})

it('limita dimensões e área do PGM, inclusive as margens', () => {
  for (const [width, height] of [[1800, 32], [32, 1800], [600, 600]]) {
    const src = canvas(width, height)
    const region: Region = { left: 0, right: width, top: 0, bottom: height, n: 10, height: 6, length: 1, light: false }
    const crop = prepareRegion(src, region, 10)
    expect(pgm(crop).length).toBeLessThanOrEqual(3_000_000)
    expect(Math.max(crop.scaledWidth, crop.scaledHeight) + 2 * crop.border).toBeLessThanOrEqual(4096)
    expect(() => prepareRegion(src, region, NaN)).toThrow(RangeError)
    expect(() => prepareRegion(src, { ...region, left: -1 })).toThrow(RangeError)
  }
})

it('delega texturas densas, dados inválidos e fundos uniformes à leitura da imagem inteira', () => {
  const src = canvas(600, 600)
  expect(detectRegions(src)).toEqual([])
  expect(detectRegions({ ...src, width: 601 })).toEqual([])
  for (let y = 0; y < 600; y += 6) label(src, 0, y, 100, 4)
  expect(detectRegions(src)).toEqual([])
})

it('completa o traço cortado pela margem nos quatro lados sem cruzar a faixa vazia', () => {
  for (const light of [false, true]) {
    const [paper, ink] = light ? [22, 141] : [246, 128]
    const src = canvas(110, 80, paper)
    rectangle(src, 22, 35, 65, 3, ink)
    rectangle(src, 52, 13, 3, 51, ink)
    rectangle(src, 18, 20, 3, 38, ink)
    rectangle(src, 88, 20, 3, 38, ink)
    const before = src.data.slice()
    const g = { left: 32, right: 78, top: 24, bottom: 54, length: 1, n: 6, light, height: 12 }
    const crop = prepareRegion(src, g, 1)
    expect(crop).toMatchObject({ left: 21, width: 67, top: 12, height: 53, border: 10 })
    expect(src.data).toEqual(before)
    const pixels = pgm(crop)
    expect(pixels[(35 - crop.top + 10) * (crop.width + 20) + 10]).toBeGreaterThan(230)
    expect(pixels[(35 - crop.top + 10) * (crop.width + 20) + 11]).toBeLessThan(150)
  }
})

it('não expande o recorte por uma divisória ou texto desconectado dentro da margem', () => {
  const src = canvas(120, 70)
  const g = { left: 32, right: 78, top: 24, bottom: 46, length: 1, n: 6, light: false, height: 12 }
  rectangle(src, 0, 30, 40, 2, 0)
  rectangle(src, 77, 35, 2, 3, 0)
  rectangle(src, 80, 35, 12, 3, 0)
  expect(prepareRegion(src, g, 1)).toMatchObject({ left: 25, width: 60 })
})
