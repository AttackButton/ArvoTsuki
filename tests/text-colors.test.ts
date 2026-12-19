import { expect, it } from 'vitest'
import { rememberTextColor } from '../src/shared/text-colors'

it('promove a cor de texto escolhida sem duplicar ou alterar a lista anterior', () => {
  const recent = ['#abcdef', '#123456', '#12ab90']
  expect(rememberTextColor(recent, '#ABCDEF')).toBe(recent)
  expect(rememberTextColor(recent, '#12AB90')).toEqual(['#12ab90', '#abcdef', '#123456'])
  expect(recent).toEqual(['#abcdef', '#123456', '#12ab90'])
})

it('lembra as seis cores mais recentes e ignora valores que não representam uma cor RGB', () => {
  const recent = ['#112233', '#223344', '#334455', '#445566', '#556677', '#667788']
  expect(rememberTextColor(recent, '#AABBCC')).toEqual(['#aabbcc', ...recent.slice(0, 5)])
  expect(rememberTextColor(recent, '')).toBe(recent)
  expect(rememberTextColor(recent, 'automatic')).toBe(recent)
})
