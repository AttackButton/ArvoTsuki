// @vitest-environment node
import { expect, it } from 'vitest'
import { imageTextTable } from '../src/editor/image-text-table'
import type { OcrTranscript } from '../src/shared/ocr'
import { TABLE_LIMITS } from '../src/shared/table'

type Box = [text: string, x: number, y: number, width: number, height?: number]

// Each block is separated by an empty line, in OCR reading order. Word
// positions are independent, in percentages of the original image.
function scan(...blocks: Box[]): OcrTranscript {
  const result: OcrTranscript = { text: '', words: [] }
  for (const [text, x, y, width, height = 6] of blocks) {
    if (result.text) result.text += '\n\n'
    for (const token of text.matchAll(/\S+/gu)) {
      const from = result.text.length + token.index
      result.words.push({
        from, to: from + token[0].length, confidence: .96,
        x: (x + token.index * width / text.length) / 100, y: y / 100,
        width: token[0].length * width / text.length / 100, height: height / 100,
      })
    }
    result.text += text
  }
  return result
}

it('reconstrói linhas, mescla o título e reserva espaços vazios mesmo com leitura por colunas', () => {
  const heading: Box = ['Resumo semanal', 4, 2, 91]
  const a: Box = ['Segunda', 5, 22, 20], b: Box = ['Terça', 40, 21, 16], c: Box = ['Quarta', 76, 23, 17]
  const d: Box = ['Ana', 6, 43, 17], e: Box = ['José', 75, 44, 18], f: Box = ['João', 39, 64, 20]
  const titles = [{ text: heading[0], line: 0, level: 1 as const }]
  const grid = imageTextTable(scan(heading, a, d, b, f, c, e), titles)
  expect(grid).toEqual(imageTextTable(scan(heading, a, b, c, d, e, f), titles))
  expect(grid?.columns).toBe(3)
  expect(grid?.rows[0]).toEqual([{ text: heading[0], column: 0, span: 3, level: 1 }])
  expect(grid?.rows.map(row => row.map(cell => cell.text))).toEqual([
    ['Resumo semanal'], ['Segunda', 'Terça', 'Quarta'], ['Ana', '', 'José'], ['', 'João', ''],
  ])
  for (const row of grid!.rows.slice(1)) {
    expect(row.map(cell => cell.column)).toEqual([0, 1, 2])
    expect(row.map(cell => cell.span)).toEqual([1, 1, 1])
  }
})

it('conserva um bloco alto inteiro ao lado de uma legenda e conta as linhas internas antes de um subtítulo', () => {
  const result = scan(['• Café\n• Chá', 4, 6, 32, 35], ['📷 Foto', 62, 33, 25],
    ['Orçamento', 4, 58, 32], ['R$ 10', 56, 59, 18])
  const grid = imageTextTable(result, [{ text: 'Orçamento', line: 5, level: 2 }])
  expect(grid?.rows.map(row => row.map(cell => cell.text))).toEqual([
    ['• Café\n• Chá', '📷 Foto'], ['Orçamento', 'R$ 10'],
  ])
  expect(grid?.rows[1][0].level).toBe(2)
})

it('omite a tabela sem colunas paralelas ou se um bloco perder a geometria', () => {
  expect(imageTextTable(scan(), [])).toBeUndefined()
  expect(imageTextTable(scan(['Único', 1, 4, 30]), [])).toBeUndefined()
  expect(imageTextTable(scan(['Acima', 1, 4, 30], ['Abaixo', 50, 40, 30]), [])).toBeUndefined()
  expect(imageTextTable(scan(['Um', 1, 4, 55], ['Dois', 50, 4, 30]), [])).toBeUndefined()
  const missing = scan(['Um', 1, 4, 20], ['Dois', 50, 4, 30], ['Três', 1, 27, 28])
  missing.words.pop()
  expect(imageTextTable(missing, [])).toBeUndefined()
  const crossing = scan(['Um', 1, 4, 20], ['Dois', 50, 4, 30])
  crossing.words[0].to += 3
  expect(imageTextTable(crossing, [])).toBeUndefined()
})

it('recusa grades grandes em vez de cortar parte da transcrição', () => {
  const wide = Array.from({ length: 9 }, (_, i): Box => [String(i), i * 10, 3, 7])
  expect(imageTextTable(scan(...wide), [])).toBeUndefined()
  const tall = Array.from({ length: TABLE_LIMITS.rows + 1 }, (_, i): Box => [String(i), 1, i * .4, 10, .2])
  expect(imageTextTable(scan(...tall, ['B', 80, 0, 8, .2]), [])).toBeUndefined()
})

it('separa itens de lista com posições verticais distintas antes de alinhar as colunas', () => {
  const result = scan(['• Café\n• Chá', 4, 6, 32], ['a) Pão\nb) Fruta', 62, 6, 25])
  for (const i of [2, 3, 6, 7]) result.words[i].y = .22
  expect(imageTextTable(result, [])?.rows.map(row => row.map(cell => cell.text)))
    .toEqual([['• Café', 'a) Pão'], ['• Chá', 'b) Fruta']])
})
