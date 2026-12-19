// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from 'tesseract.js'
import { expect, it, vi } from 'vitest'
import { TesseractEngine } from '../electron/ocr-engine'
import { originalLines } from '../src/shared/ocr-line-breaks'
import { lighthouse, report } from './synthetic/ocr-unit/pages'
import { readProse } from '../electron/ocr-prose'
import { buildOcr } from '../scripts/build-ocr.mjs'

const raster = { width: 240, height: 120, data: new Uint8Array(240 * 120).fill(224) }
const band = { left: 6, top: 10, right: 234, bottom: 92, height: 8, length: 6, n: 122, light: false }

function page(confidence = 90, first = 'O Clube de astro-') {
  const lines = [first, 'nomia abriu a feira.', 'O grupo trouxe', 'um telescópio.', 'Setor RIO-', 'sul da estação.']
    .map((text, i) => {
      const bbox = { x0: 12, y0: 12 + 30 * i, x1: i === 3 ? 100 : 518, y1: 34 + 30 * i }
      const words = text.split(' ').map(text => ({ text, bbox, confidence }))
      return { text, bbox, confidence, words }
    })
  return { blocks: [{ paragraphs: [{ lines }] }], confidence } as Page
}

it('lê a faixa na largura da página, reúne a palavra quebrada e conserva os trechos de um código', async () => {
  const p = page()
  const read = vi.fn(async () => p)
  const [block] = (await readProse(raster, [band], read))!
  expect(read).toHaveBeenCalledOnce()
  expect(block.text).toBe('O Clube de astronomia abriu a feira. O grupo trouxe um telescópio. Setor RIO- sul da estação.')
  expect(block.tokens.slice(3, 5).map(t => t.text)).toEqual(['astro', 'nomia'])
  expect(p.blocks![0].paragraphs[0].lines[0].words.at(-1)!.text).toBe('astro-')
  expect(block.crop.width).toBe(raster.width)
  expect(block.crop.scaledWidth).toBeGreaterThan(raster.width)
  expect(raster.data.every(x => x === 224)).toBe(true)
})

it('reserva o fluxo comum para colunas, listas, leituras fracas ou que perderam linhas', async () => {
  const read = vi.fn(async () => page())
  expect(await readProse(raster, [{ ...band, right: 100 }, { ...band, left: 135 }], read)).toBeUndefined()
  expect(await readProse(raster, [{ ...band, length: 2 }], read)).toBeUndefined()
  expect(await readProse(raster, [{ ...band, height: 20 }], read)).toBeUndefined()
  expect(read).not.toHaveBeenCalled()
  expect(await readProse(raster, [band], async () => page(92, '1. Fazer a tarefa'))).toBeUndefined()
  expect(await readProse(raster, [band], async () => page(35))).toBeUndefined()
  expect(await readProse(raster, [{ ...band, length: 7 }], read)).toBeUndefined()
})

it('reconstrói a prosa da captura pequena com acentos, parágrafos e caixas até a última linha', async () => {
  const root = await mkdtemp(join(tmpdir(), 'arvotsuki-prose-'))
  const engine = new TesseractEngine(root, root)
  try {
    await buildOcr(root)
    const result = await engine.recognize(lighthouse(), ['por', 'eng'], new AbortController().signal, 'image')
    expect(result.byRow).toBeUndefined()
    expect(result.noise).toBeUndefined()
    const paragraphs = result.text.split('\n\n')
    expect(paragraphs).toHaveLength(8)
    expect(paragraphs).toEqual(report.map(lines => lines.join(' ').replace('obser- vações.', 'observações.')))
    const [start, end] = result.words.slice(-2)
    expect(result.text.slice(start.from, end.to)).toBe('observações.')
    expect(start.to).toBe(end.from)
    expect(start.x).toBeGreaterThan(.8)
    expect(end.x).toBeLessThan(.1)
    expect(end.y).toBeGreaterThan(.94)
    expect(end.y).toBeGreaterThan(start.y)
    expect(end.breakBefore).toBe('-\n')
    const original = originalLines(result)
    expect(original.text.split('\n').filter(Boolean)).toHaveLength(35)
    expect(original.text).toBe(report.map(p => p.join('\n')).join('\n\n'))
  } finally {
    engine.close()
    await rm(root, { recursive: true, force: true })
  }
}, 30000)
