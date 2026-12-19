// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from 'tesseract.js'
import { expect, it, vi } from 'vitest'
import { TesseractEngine } from '../electron/ocr-engine'
import { readScannedPage } from '../electron/ocr-page'
import { columns, fieldPage } from './synthetic/ocr-unit/pages'
import { buildOcr } from '../scripts/build-ocr.mjs'

it('prefere uma passagem automática na folha densa e um bloco simples no título isolado', async () => {
  const width = 1000, height = 1500
  const data = new Uint8Array(width * height).fill(255)
  const page = { width, height, data }
  const read = vi.fn(async () => ({ text: 'Texto' } as Page))
  const image = new Uint8Array()
  for (let i = 0; i < 30; i++) {
    for (let y = 150 + 38 * i; y < 165 + 38 * i; y++) data.fill(0, y * width + 20, y * width + 900)
    if (!i) {
      await readScannedPage(image, page, page, read)
      expect(read).toHaveBeenCalledExactlyOnceWith(image, '6')
      read.mockClear()
    }
  }
  await readScannedPage(image, page, page, read)
  expect(read).toHaveBeenCalledExactlyOnceWith(image, '3')
})

it('lê a página digitalizada por colunas e reconhece os parágrafos pautados com o mesmo motor das imagens', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arvotsuki-ocr-page-'))
  const engine = new TesseractEngine(dir, dir)
  try {
    await buildOcr(dir)
    const scan = (bytes: Buffer) => engine.recognize(bytes, ['por', 'eng'], new AbortController().signal, 'page')
    const result = await scan(columns())
    const blocks = result.text.split('\n\n')
    expect(blocks).toHaveLength(6)
    expect(blocks[0]).toBe('Barcos de madeira')
    expect(blocks[3]).toBe('Navios de papel')
    const second = result.words.find(w => result.text.slice(w.from, w.to) === 'Navios')
    expect(second?.x).toBeGreaterThan(.49)
    expect(result.byRow).toBeUndefined()
    const ruled = await scan(fieldPage())
    expect(ruled.text.split('\n\n').map(p => p.split(' ')[0])).toEqual(['No', 'Cada', 'O'])
    expect(ruled.byRow).toBeUndefined()
  } finally {
    engine.close()
    await rm(dir, { recursive: true, force: true })
  }
}, 30000)
