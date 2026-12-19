import { expect, it } from 'vitest'
import { searchMatches } from '../src/shared/search-text'

it('retorna os offsets originais, inclusive de acentos decompostos depois de um emoji', () => {
  const text = '📚 AÇÃO e ac\u0327a\u0303o. Café e CAFE\u0301.'
  const found = (term: string) => [...searchMatches(text, term)].map(hit => text.slice(hit.from, hit.to))
  expect(found('ação')).toEqual(['AÇÃO', 'ac\u0327a\u0303o'])
  expect(found('cafe')).toEqual(['Café', 'CAFE\u0301'])
})

it('procura pontuação literalmente, sem gerar ocorrências para uma consulta vazia', () => {
  expect([...searchMatches('a.b a*b A.B', 'a.b')]).toEqual([{ from: 0, to: 3 }, { from: 8, to: 11 }])
  expect([...searchMatches('Texto', '')]).toEqual([])
})

it('preserva vogais e sinais em devanágari e os intervalos em chinês', () => {
  const text = '📚 किताब 写作 किताब कताब'
  const found = (term: string) => [...searchMatches(text, term)].map(hit => text.slice(hit.from, hit.to))
  expect(found('किताब')).toEqual(['किताब', 'किताब'])
  expect(found('写作')).toEqual(['写作'])
})
