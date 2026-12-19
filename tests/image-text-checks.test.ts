// @vitest-environment node
import { expect, it } from 'vitest'
import { reviewWords } from '../src/editor/image-text-checks'
import { reviewScan } from '../src/editor/image-text-review'
import { compactImageTable } from '../src/editor/image-text-table'

function scan(text: string) {
  const words = Array.from(text.matchAll(/\S+/gu), ({ index: from, 0: value }, i) => ({
    x: i % 2 ? .6 : .1, y: i < 2 ? .1 : .7, width: .2, height: .1, confidence: .55,
    from, to: from + value.length,
  }))
  return { text, words }
}

it('revisa palavras de baixa confiança ou com sugestões sem modificar a fonte', () => {
  const { text, words } = scan('Texto 1A antigo')
  const candidate = { ...words[1], confidence: .82, alternative: { text: 'IA', confidence: .91 } }
  const original = [{ ...words[0], confidence: .95 }, candidate, words[2]]
  expect(reviewWords(text, original, text)).toEqual([candidate, words[2]])
  const value = '🧾 Título\n\nTexto 1A corrigido'
  expect(reviewWords(text, original, value)).toEqual([{ ...candidate, from: value.indexOf('1A'), to: value.indexOf('1A') + 2 }])
  expect(candidate.from).toBe(6)
})

it('não atribui um recorte a outro termo após apagar palavras repetidas ou mudar parte de uma palavra', () => {
  const { text, words } = scan('A 1A 1A 2B R$')
  const value = 'A 1A 2B R$'
  expect(reviewWords(text, words, value).map(w => value.slice(w.from, w.to))).toEqual(['A', '2B', 'R$'])
  const edited = 'A 1A 1A2 2B R$'
  expect(reviewWords(text, words, edited).map(w => edited.slice(w.from, w.to))).toEqual(['A', '1A', '2B', 'R$'])
  expect(reviewWords(text, words, '')).toEqual([])
})

it('omite caixas vazias ou fora da imagem e não troca um trecho já editado', () => {
  const { text, words } = scan('Termo antigo')
  const first = words[0]
  expect(reviewWords(text, [{ ...first, height: 0 }, { ...first, x: .85 }], text)).toEqual([])
  expect(reviewWords(text, [{ ...first, to: text.length }], 'Termo atual')).toEqual([])
})

it('traduz a posição na grade e nas colunas compactas sem confundir palavras idênticas', () => {
  const result = reviewScan(scan('Início\n\nTeste\n\nTeste\n\nTeste'), [])
  const table = result.table!
  const cell = table.rows[1][0]
  expect(cell.checks).toEqual([{ ...result.columns.words[2], from: 0, to: 5 }])
  const grid = compactImageTable(table)
  const { text, checks } = grid.rows[0][0]
  expect(text).toBe('Início\nTeste')
  expect(checks?.[1]).toEqual({ ...result.columns.words[2], from: 7, to: 12 })
  expect(reviewWords(text, checks, 'Aula\nTeste')).toEqual([{ ...result.columns.words[2], from: 5, to: 10 }])
})
