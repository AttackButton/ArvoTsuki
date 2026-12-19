// @vitest-environment node
import { expect, it, vi } from 'vitest'
import type { Page, Word } from 'tesseract.js'
import { detectRegions, prepareRegion, type Region } from '../electron/ocr-regions'
import { extraReads, reconcileWords, suggestRepeated, type Token } from '../electron/ocr-reconcile'
import { readImageLayout } from '../electron/ocr-recognition'
import type { OcrTranscript } from '../src/shared/ocr'

function phrase(text: string, confidence: number[], x = 10) {
  const tokens: Token[] = text.split(' ').map((word, i) => {
    const left = x + 50 * i
    return { text: word, confidence: confidence[i], bbox: { x0: left, x1: left + 42, y0: 10, y1: 22 } } as Word
  })
  return { text, tokens }
}

it('corrige apenas a palavra fraca, ancorada na mesma posição e no mesmo vizinho', () => {
  const first = phrase('A aglidade ajuda', [95, 29, 96])
  const retry = phrase('A agilidade ajude', [94, 96, 90])
  const original = first.tokens[1].bbox
  expect(reconcileWords(first, retry)).toBe(true)
  expect(first.text).toBe('A agilidade ajuda')
  expect(first.tokens[1]).toMatchObject({ text: 'agilidade', bbox: original, confidence: 96,
    alternative: { text: 'aglidade', confidence: .29 } })
  expect(first.tokens[2].text).toBe('ajuda')
})

it('não troca números, sinais, nomes e acentos automaticamente nem sugere palavras da coluna vizinha', () => {
  for (const [a, b] of [['12,50', '1250'], ['Bia', 'Lia'], ['praça', 'praca'], ['texto,', 'texto.']]) {
    const first = phrase('valor ' + a, [95, 21])
    const other = phrase('valor ' + b, [97, 96], 80)
    expect(reconcileWords(first, other)).toBe(false)
    expect(first.tokens[1].alternative).toBeUndefined()
    expect(reconcileWords(first, phrase('valor ' + b, [97, 96]))).toBe(true)
    expect(first.tokens[1].alternative).toEqual({ text: b, confidence: .96 })
    expect(first.text).toBe('valor ' + a)
  }
})

it('só sugere uma sigla efetivamente lida em outro trecho com o mesmo contexto', () => {
  const text = 'por 1A da IA por IA de 1A por 2026'
  const words = Array.from(text.matchAll(/\S+/g), m => ({ from: m.index, to: m.index + m[0].length,
    x: .1, y: .2, width: .09, height: .1, confidence: /\d/.test(m[0]) ? .82 : .94 }))
  const result: OcrTranscript = { text, words }
  suggestRepeated(result)
  expect(result.text).toBe(text)
  expect(result.words.filter(w => w.alternative)).toEqual([{ ...words[1], alternative: { text: 'IA', confidence: .94 } }])
})

function blockImage() {
  const width = 280, height = 112
  const data = new Uint8Array(width * height).fill(255)
  for (const [x, y] of [[18, 15], [18, 38], [18, 61], [158, 15]]) {
    for (let i = 0; i < 10; i++) for (let j = 0; j < 12; j++) {
      const offset = (y + j) * width + x + 6 * i
      data.fill(0, offset, offset + 3)
    }
  }
  return { data, width, height }
}

it('compara linhas visíveis e caixas, reinsere a linha omitida e mantém as duas ordens sem duplicação', async () => {
  const src = blockImage()
  const rows: Region[] = []
  const [paragraph, label] = detectRegions(src, [], rows)
  expect(rows).toHaveLength(4)
  const line = (text: string, row: Region, group: Region, scale = 2) => {
    const crop = prepareRegion(src, group, scale)
    const x0 = (row.left - crop.left) * scale + crop.border
    const y0 = (row.top - crop.top) * scale + crop.border
    const bbox = { x0, y0, x1: x0 + (row.right - row.left) * scale, y1: y0 + 12 * scale }
    return { text, bbox, confidence: 94, words: [{ text, confidence: 94, bbox }] }
  }
  const page = (...lines: ReturnType<typeof line>[]) => ({
    text: lines.map(l => l.text).join('\n'), blocks: [{ paragraphs: [{ lines }] }], confidence: 94,
  }) as Page
  const read = vi.fn()
    .mockResolvedValueOnce(page(line('Primeira', rows[0], paragraph), line('Terceira', rows[2], paragraph)))
    .mockResolvedValueOnce(page(line('Rótulo', label, label)))
    .mockResolvedValueOnce(page(line('Segunda', rows[1], rows[1])))
  const result = await readImageLayout(src.data, src, src, read)
  if (result === 'too-long') throw Error('Unexpected size')
  expect(read).toHaveBeenCalledTimes(3)
  expect(result.text).toBe('Primeira Segunda Terceira\n\nRótulo')
  const middle = result.words[1]
  expect(result.text.slice(middle.from, middle.to)).toBe('Segunda')
  expect(middle.x * src.width).toBeCloseTo(18)
  expect(middle.y * src.height).toBeCloseTo(38)
})

it('limita as verificações complementares e tolera falhas sem perder a primeira leitura', async () => {
  const read = vi.fn().mockRejectedValue(Error('OCR'))
  const raster = blockImage()
  const crop = prepareRegion(raster, detectRegions(raster)[0])
  const run = extraReads(performance.now(), read)
  await extraReads(performance.now() - 5001, read)(crop)
  await run({ ...crop, image: Buffer.alloc(160001) })
  expect(read).not.toHaveBeenCalled()
  for (let i = 0; i < 4; i++) expect(await run(crop)).toBeUndefined()
  expect(read).toHaveBeenCalledTimes(2)
})
