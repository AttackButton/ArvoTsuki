// @vitest-environment node
import type { Page } from 'tesseract.js'
import { expect, it, vi } from 'vitest'
import { readRuledPaper } from '../electron/ocr-ruled'

// Four lines with a blank space before the third, a faint margin and
// horizontal rulings. No system fonts or OCR engine needed.
function sheet(kind = 'paper') {
  const width = 240, height = 190
  const data = new Uint8Array(width * height).fill(255)
  for (let y = 0; y < height; y++) {
    if (kind !== 'plain' && y % 30 === 5 && !(kind === 'irregular' && y === 65))
      data.fill(201, y * width, (y + 1) * width)
    data[y * width + 6] = 195
    if (kind === 'grid') data[y * width + 120] = 190
  }
  for (const top of [14, 44, 104, 134]) {
    for (let y = top; y < top + 11; y++) {
      for (let x = 20; x < 222; x += 6) {
        if (kind === 'columns' && x > 90 && x < 150) continue
        data.fill(22, y * width + x, y * width + x + 2)
      }
    }
  }
  if (kind === 'extra') data.fill(38, 78 * width + 21, 78 * width + 27)
  if (kind === 'accent') data.fill(30, 11 * width + 21, 11 * width + 23)
  return { width, height, data }
}

function page(text: string, confidence = 92, weak = -1) {
  const bbox = { x0: 50, x1: 70, y0: 22, y1: 44 }
  const words = text.split(' ').map((value, i) => ({
    text: value, bbox, confidence: weak === i ? 35 : confidence,
    symbols: Array.from(value, text => ({ text, bbox })),
  }))
  return { confidence, text, blocks: [{ paragraphs: [{ lines: [{ text, words }] }] }] } as Page
}

it.each(['plain', 'irregular', 'grid', 'columns', 'extra'])('evita o tratamento de pautas em %s', async kind => {
  const read = vi.fn(async () => page('Texto'))
  expect(await readRuledPaper(sheet(kind), read)).toBeUndefined()
  expect(read).not.toHaveBeenCalled()
})

it('mantém a página intacta e preserva a separação dos parágrafos e marcadores', async () => {
  const src = sheet()
  const original = src.data.slice()
  const lines = ['A primeira frase', 'termina aqui.', '1. Anotar', '2. Conferir']
  const result = await readRuledPaper(src, async () => page(lines.shift()!))
  expect(result?.map(p => p.before + p.block.text).join('')).toBe('A primeira frase termina aqui.\n\n1. Anotar\n2. Conferir')
  expect(result?.map(p => p.block.crop.top)).toEqual([8, 38, 98, 128])
  expect(src.data).toEqual(original)
})

it('descarta uma leitura parcial quando uma linha não é confiável', async () => {
  const read = vi.fn(async () => page('Falhou', 42)).mockResolvedValueOnce(page('Começou'))
  expect(await readRuledPaper(sheet(), read)).toBeUndefined()
  expect(read).toHaveBeenCalledTimes(2)
})

it('repete uma linha incerta e rejeita alterações em palavras seguras ou números', async () => {
  const lines = [page('Estdo do solo', 81, 0), page('Estudo do solo', 95),
    page('Tempo de observação', 80, 0), page('Tempo da observação', 95),
    page('Total 151', 71, 1), page('Total 157', 95), page('Fim.')]
  const result = await readRuledPaper(sheet(), async () => lines.shift()!)
  expect(result?.map(p => p.block.text)).toEqual(['Estudo do solo', 'Tempo de observação', 'Total 151', 'Fim.'])
})

it('exige ausência de traço e confirmação da letra isolada antes de remover um acento', async () => {
  const line = 'à casa amarela'
  for (const [kind, answer, expected] of [['accent', 'a', line], ['paper', 'à', line],
    ['paper', 'e', line], ['paper', 'a', 'a casa amarela']]) {
    const read = vi.fn(async (_: Uint8Array, mode: string) => mode === '8' ? page(answer) : page(line))
    const result = await readRuledPaper(sheet(kind), read)
    expect(result?.[0].block.text).toBe(expected)
    expect(result?.[0].block.tokens[0].text).toBe(expected[0])
    expect(read.mock.calls[1][1]).toBe(kind === 'accent' ? '7' : '8')
  }
})

it('reconstrói palavras na margem da pauta e guarda a quebra sem eliminar um hífen lexical', async () => {
  const lines = ['A leitura do docu-', 'mento', 'Usar um guarda-', 'chuva.']
  const result = await readRuledPaper(sheet(), async () => page(lines.shift()!))
  expect(result!.map(({ before, block }) => before + block.text).join('')).toBe('A leitura do documento\n\nUsar um guarda-chuva.')
  expect(result![1].block.tokens[0].breakBefore).toBe('-\n')
  expect(result![3].block.tokens[0].breakBefore).toBe('\n')
})
