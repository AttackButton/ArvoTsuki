import { expect, it } from 'vitest'
import { editImageTable } from '../src/editor/image-text-table'
import { changeWrapping, correctionMatch, reviewScan } from '../src/editor/image-text-review'

it('sugere termos inteiros com caixa, acentos, códigos e pontuação literais', () => {
  expect(correctionMatch('A1A e 1A2 e _1A e 1A.', '1A')).toBe(18)
  expect(correctionMatch('REVISÃO', 'revisão')).toBe(-1)
  expect(correctionMatch('nome.antes', 'nome.antes')).toBe(0)
  expect(correctionMatch('a+b', 'a+b')).toBe(0)
  expect(correctionMatch('frase com ḉão', 'ão')).toBe(-1)
  expect(correctionMatch('xyz', '')).toBe(-1)
})

it('a restauração parcial distingue áreas iguais pelo texto e pelas coordenadas nas duas ordens', () => {
  const word = { width: .05, height: .05, confidence: .56, x: .5, y: .1 }
  const other = { ...word, x: .65, y: .6 }
  const valid = { ...word, x: .85, y: .9 }
  const scan = {
    text: 'EE', words: [{ ...valid, from: 0, to: 2 }],
    noise: [{ ...word, text: 'EE' }, { ...other, text: 'xy' }],
    unfiltered: {
      text: 'EE\n\nxy\n\nEE',
      words: [{ ...word, from: 0, to: 2 }, { ...other, from: 4, to: 6 }, { ...valid, from: 8, to: 10 }],
      byRow: { text: 'EE\n\nEE\n\nxy',
        words: [{ ...word, from: 0, to: 2 }, { ...valid, from: 4, to: 6 }, { ...other, from: 8, to: 10 }] },
    },
  }
  const result = reviewScan(scan, [1])
  expect(result.columns.text).toBe('xy\n\nEE')
  expect(result.rows!.text).toBe('EE\n\nxy')
  expect(reviewScan(scan, []).columns.text).toBe('EE')
  expect(reviewScan(scan, [0, 1]).columns.text).toBe(scan.unfiltered.text)
})

it('restaura quebras e hífens sem mover palavras na imagem nem alterar a leitura em cache', () => {
  const word = { x: .15, y: .3, width: .1, height: .1, confidence: .65 }
  const scan = {
    text: '📚 informação útil\n\nFim',
    words: [
      { ...word, from: 3, to: 8 },
      { ...word, from: 8, to: 13, breakBefore: '-\n' as const },
      { ...word, from: 14, to: 18, breakBefore: '\n' as const },
      { ...word, from: 20, to: 23 },
    ],
  }
  const result = reviewScan(scan, [], true).columns
  expect(result.text).toBe('📚 infor-\nmação\nútil\n\nFim')
  expect(result.words.map(w => result.text.slice(w.from, w.to))).toEqual(['infor', 'mação', 'útil', 'Fim'])
  expect(scan.text).toBe('📚 informação útil\n\nFim')
  expect(scan.words[1].from).toBe(8)
  const changed = changeWrapping(scan, [], reviewScan(scan, []), { columns: 'Antes, ' + scan.text }, true)
  expect(changed.edits.columns).toBe('Antes, ' + result.text)
  expect(changeWrapping(scan, [], changed.original, changed.edits, false).edits.columns).toBe('Antes, ' + scan.text)
})

it('mantém o conteúdo em cada célula ao restaurar quebras e respeita uma correção manual', () => {
  const w = { x: .1, y: .1, width: .1, height: .05, confidence: .5 }
  const source = { text: 'Um dois\n\nValor', words: [
    { ...w, from: 0, to: 2 }, { ...w, from: 3, to: 7, y: .2, breakBefore: '\n' as const },
    { ...w, from: 9, to: 14, x: .7 },
  ] }
  const before = reviewScan(source, [])
  const table = editImageTable(before.table!, before.table!, 0, 1, 'Novo valor')
  const next = changeWrapping(source, [], before, { table }, true)
  expect(next.edits.table?.rows.map(row => row.map(c => c.text))).toEqual([['Um\ndois', 'Novo valor']])
  expect(next.edits.table?.rows[0][0].checks?.[1].from).toBe(3)
})
