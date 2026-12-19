import { afterEach, expect, it, vi } from 'vitest'
import { watchPdfNightMode } from '../src/editor/pdf-night'

const root = document.documentElement
afterEach(() => {
  vi.unstubAllGlobals()
  for (const key of ['nightMode', 'nightPdf', 'nightPreserveImages', 'nightMonochrome']) delete root.dataset[key]
})

function setup(images?: number[]) {
  const canvas = document.createElement('canvas')
  canvas.width = 200
  canvas.height = 100
  const source = { drawImage: vi.fn() }
  vi.stubGlobal('OffscreenCanvas', class { getContext() { return source } })
  const paints: string[] = []
  const points: number[][] = []
  vi.stubGlobal('Path2D', class {
    moveTo(x: number, y: number) { points.push([x, y]) }
    lineTo(x: number, y: number) { points.push([x, y]) }
    closePath() {}
  })
  const ctx = {
    filter: 'none', clip: vi.fn(), resetTransform() {}, save() {}, restore() { this.filter = 'none' },
    drawImage() { paints.push(this.filter) },
  }
  vi.spyOn(canvas, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
  const stop = watchPdfNightMode(canvas, images)
  return { source, paints, points, stop }
}

it('conserva a mesma página original entre opções e para de observar ao trocar de página', async () => {
  const { source, paints, stop } = setup()
  root.dataset.nightMode = 'true'
  await Promise.resolve()
  expect(source.drawImage).not.toHaveBeenCalled()
  root.dataset.nightPdf = 'true'
  await Promise.resolve()
  root.dataset.nightMonochrome = 'true'
  await Promise.resolve()
  delete root.dataset.nightMode
  await Promise.resolve()
  expect(source.drawImage).toHaveBeenCalledTimes(1)
  expect(paints).toEqual(['invert(90%) hue-rotate(180deg)', 'grayscale(1) invert(90%)', 'none'])
  stop()
  root.dataset.nightMode = 'true'
  await Promise.resolve()
  expect(source.drawImage).toHaveBeenCalledTimes(1)
})

it('preserva as quatro pontas de imagens giradas e espelhadas sem restaurar o texto ao redor', () => {
  Object.assign(root.dataset, { nightMode: 'true', nightPdf: 'true', nightPreserveImages: 'true' })
  const { paints, points, stop } = setup([.5, 0, .25, .5, .75, .5, .5, 0, .75, .5, .25, .5])
  stop()
  const corners = [[100, 0], [150, 50], [100, 100], [50, 50]]
  expect(points).toEqual([...corners, ...corners])
  expect(paints).toEqual(['invert(90%) hue-rotate(180deg)', 'none'])
})
