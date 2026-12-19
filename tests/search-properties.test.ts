import { expect, test } from 'vitest'
import type { HeaderIndex } from '../src/shared/header-index'
import { linkKinds } from '../src/shared/search-content'
import { includeProperties, propertyMatches } from '../src/ui/search-properties'

const pages = ['A', 'B', 'C'].map(id => ({ id, name: id, path: '/' + id, createdAt: '2026-01-01', snippet: '' }))
const headers: HeaderIndex = new Map([
  ['A', [{ key: 'prop:video', label: 'Gravação', value: 'Introdução', kinds: ['web', 'video', 'youtube'] }]],
  ['B', [{ key: 'path', label: 'Caminho', value: 'Introdução › B' }]],
  ['C', [{ key: 'prop:link', label: 'Aula', value: 'Introdução', kinds: ['web', 'video', 'youtube'] }]],
])

test('mantém a ordem das candidatas e agrupa o corpo e as propriedades de cada nota sem repetir a busca comum', () => {
  const body = [pages[1], pages[2]]
  const ordinary = propertyMatches(headers, 'introducao', [])
  expect([...ordinary.keys()]).toEqual(['A', 'C'])
  expect(includeProperties(body, pages, ordinary, false).map(hit => hit.id)).toEqual(['A', 'B', 'C'])
  const videos = propertyMatches(headers, '', ['video', 'youtube'])
  const grouped = includeProperties(body, pages, videos, true)
  expect(grouped.map(hit => [hit.id, hit.property?.label])).toEqual([
    ['A', 'Gravação'], ['B', undefined], ['C', undefined], ['C', 'Aula'],
  ])
  expect(includeProperties(body, [pages[0]], videos, true).map(hit => hit.id)).toEqual(['A'])
  expect([...propertyMatches(headers, 'gravacao', ['youtube'], 'C')]).toEqual([])
})

test('classifica links e arquivos sem interpretar extensões soltas em consultas ou esquemas desconhecidos', () => {
  expect(linkKinds('https://example.org/aula.PDF?versao=2')).toEqual(['web', 'file', 'pdf'])
  expect(linkKinds('https://example.org/?titulo=aula.mp4')).toEqual(['web'])
  expect(linkKinds('javascript:arquivo.pdf')).toEqual([])
  expect(linkKinds('arvotsuki://tag/arquivo.pdf')).toEqual([])
  expect(linkKinds('../assets/11111111-1111-1111-1111-111111111111.mkv')).toEqual(['file', 'video'])
})
