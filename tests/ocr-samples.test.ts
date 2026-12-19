// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from 'tesseract.js'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { TesseractEngine } from '../electron/ocr-engine'
import { confirmMeasurements } from '../electron/ocr-measurements'
import { readImageLayout } from '../electron/ocr-recognition'
import { columns, display, ticket } from './synthetic/ocr-unit/pages'
import { buildOcr } from '../scripts/build-ocr.mjs'
import { imageTextTable } from '../src/editor/image-text-table'

let root: string
let engine: TesseractEngine
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'arvotsuki-samples-'))
  await buildOcr(root)
  engine = new TesseractEngine(root, root)
})
afterAll(async () => {
  engine.close()
  await rm(root, { recursive: true, force: true })
})

function read(bytes: Buffer) {
  return engine.recognize(bytes, ['por', 'eng'], new AbortController().signal, 'image')
}

it('mantém as colunas vizinhas separadas da leitura de prosa corrida', async () => {
  const result = await read(columns())
  const parts = result.text.split('\n\n')
  expect(parts).toEqual([
    'Barcos de madeira', 'A madeira suporta o vento.', 'Os remos ficam na praia.',
    'Navios de papel', 'O papel permite dobras.', 'As velas recebem cores.',
  ])
  expect(result.byRow?.text.split('\n\n')).toEqual([parts[0], parts[3], parts[1], parts[4], parts[2], parts[5]])
}, 20000)

it('alinha cada ingresso e o respectivo preço por linha e na tabela', async () => {
  const result = await read(ticket())
  const rows = [
    ['BILHETERIA DO PARQUE'], ['Cinema', '18,50'], ['Teatro', '25,50'], ['Museu', '12,00'], ['TOTAL', '56,00'],
  ]
  expect(result.byRow?.text.split('\n\n')).toEqual(rows.flat())
  expect(imageTextTable(result, [])?.rows.map(row => row.map(cell => cell.text))).toEqual(rows)
}, 20000)

it('mantém rótulos curtos, texto de baixo contraste e medidas com vírgula em fundo escuro', async () => {
  const result = await read(display())
  expect(result.byRow?.text.split('\n\n')).toEqual([
    'Painel de sinais', 'Rádio central', 'FM', 'Antena externa', 'Entrada de áudio', 'USB',
    '240 Hz 1,25 m', '120 Hz 2,50 m',
  ])
  for (const label of ['FM', 'USB']) {
    const word = result.words.find(w => result.text.slice(w.from, w.to) === label)
    expect(word?.x).toBeGreaterThan(.8)
  }
}, 20000)

it('mantém o número se faltar confirmação da pontuação, dos dígitos ou da unidade', async () => {
  const raster = { width: 100, height: 100, data: new Uint8Array(10000) }
  const group = { left: 20, right: 60, top: 20, bottom: 31, length: 1, height: 10, n: 4, light: false }
  const word = { from: 0, to: 4, x: .2, y: .2, width: .4, height: .13, confidence: .96 }
  for (const second of ['120 m', '1.20 m', '1,20 kg', '1,25 m', '']) {
    const result = { text: '120m', words: [{ ...word }] }
    const raw = vi.fn().mockResolvedValueOnce({ text: '1,20 m', confidence: 92 } as Page)
      .mockResolvedValueOnce({ text: second, confidence: 97 } as Page)
    await confirmMeasurements(result, raster, [group], raw, performance.now())
    expect(raw).toHaveBeenCalledTimes(2)
    expect(result).toEqual({ text: '120m', words: [word] })
  }
})

// Script the ambiguous readings so these checks are independent of small
// changes to a model's confidence in an individual word.
function caption(text: string, x: number, y: number, confidence: number) {
  const bbox = { x0: x, y0: y, x1: x + text.length * 9, y1: y + 16 }
  const words = text.split(' ').map((word, i) => ({
    text: word, bbox, confidence: i === 0 && text.includes(' ') ? 95 : confidence,
  }))
  return { text, confidence, bbox, lines: [{ text, words, bbox, confidence }] }
}

it('uma segunda leitura separa os fragmentos sem perder a posição nas duas ordens', async () => {
  const width = 480, height = 280
  const data = Uint8Array.from({ length: width * height }, (_, i) => i % 2 ? 225 : 30)
  const raster = { width, height, data }
  const blocks = [{ paragraphs: [
    caption('Encadernação', 20, 24, 95), caption('uv', 380, 86, 60),
    caption('Catalogação', 20, 140, 95), caption('zz', 380, 200, 55),
  ] }]
  const result = await readImageLayout(data, raster, raster, async (_, mode) => {
    if (mode === '3') return { text: 'Encadernação\nCatalogação', confidence: 96 } as Page
    return { blocks, confidence: 88, text: 'Encadernação uv Catalogação zz' } as Page
  })
  if (result === 'too-long') throw Error('Unexpected size')
  expect(result.text).toBe('Encadernação\n\nCatalogação')
  expect(result.noise?.map(n => n.text)).toEqual(['uv', 'zz'])
  const original = result.unfiltered!
  expect(original.text).toBe('Encadernação\n\nCatalogação\n\nuv\n\nzz')
  expect(original.byRow?.text).toBe('Encadernação\n\nuv\n\nCatalogação\n\nzz')
  for (const order of [original, original.byRow!]) {
    for (const fragment of result.noise!) {
      const { from, to, ...position } = order.words.find(w => order.text.slice(w.from, w.to) === fragment.text)!
      expect(fragment).toEqual({ ...position, text: order.text.slice(from, to) })
    }
  }
})

it('sugere a leitura mais confiável em ambas as ordens sem alterar um código ambíguo', async () => {
  const size = { width: 480, height: 280 }
  const blocks = [{ paragraphs: [
    caption('Setor R1O', 20, 24, 71), caption('Depósito', 320, 86, 95),
    caption('Oficina', 20, 140, 95), caption('Setor RIO', 320, 200, 97),
  ] }]
  const result = await readImageLayout(new Uint8Array(), size, undefined, async () =>
    ({ blocks, confidence: 93, text: 'Setor R1O Depósito Oficina Setor RIO' } as Page))
  if (result === 'too-long') throw Error('Unexpected size')
  for (const order of [result, result.byRow!]) {
    const ambiguous = order.words.find(w => order.text.slice(w.from, w.to) === 'R1O')
    expect(ambiguous?.alternative).toEqual({ text: 'RIO', confidence: .97 })
  }
})
