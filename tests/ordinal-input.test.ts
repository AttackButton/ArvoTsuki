import { describe, expect, it } from 'vitest'
import { numberMarker, parseOrdinalInput } from '../src/editor/number-marker'

describe('entrada de contagem da lista', () => {
  it.each([['1', 1], [' 08 ', 8], ['3999', 3999], ['999999999', 999999999]])(
    'mantém o estilo para %s', (input, value) => {
      expect(parseOrdinalInput(String(input))).toEqual({ value })
    },
  )

  it('reconhece a forma canônica de cada romano nas duas caixas', () => {
    for (let value = 1; value <= 3999; value++) {
      for (const style of ['upper-roman', 'lower-roman'] as const) {
        const label = numberMarker(style, value).slice(0, -1)
        expect(parseOrdinalInput(label)).toEqual({ value, style })
      }
    }
  })

  it.each([
    ['a', 1, 'lower-alpha'], ['B.', 2, 'upper-alpha'], ['aa', 27, 'lower-alpha'],
    ['az)', 52, 'alpha-paren'], ['AAA.', 703, 'upper-alpha'], ['c)', 3, 'alpha-paren'],
    ['III.', 3, 'upper-roman'], ['vii', 7, 'lower-roman'], ['IV -', 4, 'roman-dash'],
    ['8.', 8, 'decimal'], ['08.', 8, 'decimal-leading-zero'], ['8º', 8, 'ordinal'],
  ])('reconhece o formato e a posição de %s', (input, value, style) => {
    expect(parseOrdinalInput(String(input))).toEqual({ value, style })
  })

  it('distingue a letra ambígua e os romanos compostos usando o formato da linha ou o escolhido', () => {
    expect(parseOrdinalInput('c')).toEqual({ value: 100, style: 'lower-roman' })
    expect(parseOrdinalInput('c', 'lower-alpha')).toEqual({ value: 3, style: 'lower-alpha' })
    expect(parseOrdinalInput('III', 'upper-alpha')).toEqual({ value: 3, style: 'upper-roman' })
    expect(parseOrdinalInput('vii', 'lower-alpha')).toEqual({ value: 7, style: 'lower-roman' })
    expect(parseOrdinalInput('III', 'upper-alpha', true)).toEqual({ value: 6327, style: 'upper-alpha' })
  })

  it.each(['', '0', '-1', '1.5', '+8', '1e3', '1000000000', '1 000', 'IIII', 'IIV', 'IL',
    'IC', 'VX', 'MMMM', 'Xx', 'ViiI', 'A -', 'a.1', 'oito', 'ZZZZZZZ.'])('rejeita %j', (input) => {
    expect(parseOrdinalInput(input)).toBeNull()
  })
})
