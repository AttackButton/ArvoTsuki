import { it, expect } from 'vitest'
import { scannedReviewLines } from '../src/editor/pdf-text-lines'

it('recupera as estrofes pelas posições de cada verso nas páginas digitalizadas densas', () => {
  const rows = ['Tarde clara', 'que chega pela janela', 'a cada manhã', 'Um dia', 'em cada palavra', 'e a noite inteira.']
  const text = rows.join('\n\n')
  const words = rows.map((row, i) => ({
    from: text.indexOf(row), to: text.indexOf(row) + row.length,
    x: .1, y: .1 + i * .03 + (i < 3 ? 0 : .02), height: .02, width: row.length * .012, confidence: .9,
  }))
  expect(scannedReviewLines({ text, words })).toBe(rows.slice(0, 3).join('\n') + '\n\n' + rows.slice(3).join('\n'))
  expect(scannedReviewLines({ text, words: words.map(w => ({ ...w, width: .42 })) })).toBe(text)
  expect(scannedReviewLines({ text, words: [] })).toBe(text)
})
