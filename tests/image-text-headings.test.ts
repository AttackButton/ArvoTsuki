import { expect, it } from 'vitest'
import { imageTextTitles, titleLevels } from '../src/editor/image-text-headings'

it('compara alturas de palavras de blocos alinhados, ignorando legendas de outras colunas', () => {
  const text = 'Título\n\nResumo\n\nUma frase de exemplo\n\nFoto'
  const words = Array.from(text.matchAll(/\S+/g), (match, i) => ({
    from: match.index, to: match.index + match[0].length,
    height: [.06, .04, .025, .025, .025, .025, .07][i], width: .05,
    x: i === 6 ? .7 : .1, y: i * .1, confidence: .95,
  }))
  const titles = imageTextTitles({ text, words })
  expect(titles).toEqual([{ line: 0, text: 'Título', level: 1 }, { line: 2, text: 'Resumo', level: 2 }])
  expect(titleLevels(titles, 'Texto\n' + text)).toEqual(new Map([[1, 1], [3, 2]]))
  expect(titleLevels(titles, 'Outra coisa')).toEqual(new Map())
  expect(imageTextTitles({ text, words: [] })).toEqual([])
})
