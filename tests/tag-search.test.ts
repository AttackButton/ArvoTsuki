import { expect, it } from 'vitest'
import { similarTagGroups, tagFilter, tagRows } from '../src/ui/tag-search'
import type { Tag } from '../src/shared/tags'

function tag(id: string, name: string, parentId: string | null = null, uses = 0): Tag {
  return { id, name, parentId, color: '#4282ba', pageIds: Array.from({ length: uses }, (_, index) => String(index)) }
}

const tags = [
  tag('a', 'Ciência'), tag('b', 'Ciências'), tag('c', 'Projetos', 'a', 3),
  tag('d', 'Ciência', 'b'), tag('e', 'Projeto', 'b', 1), tag('f', 'Projeto', 'a', 2),
]

it('pesquisa caminhos e palavras em qualquer ordem, ignorando acentos, e mantém a ordem hierárquica', () => {
  const rows = tagRows(tags, 'tree')
  expect(rows.map(row => row.tag.id)).toEqual(['a', 'f', 'c', 'b', 'd', 'e'])
  expect(rows.filter(tagFilter('PROJ ciência')).map(row => row.tag.id)).toEqual(['f', 'c', 'e'])
  expect(rows.filter(tagFilter('#ciencias / PROJ')).map(row => row.tag.id)).toEqual(['e'])
  expect(tagRows(tags, 'most').slice(0, 3).map(row => row.tag.id)).toEqual(['c', 'f', 'e'])
  expect(tagRows(tags, 'least').slice(-3).map(row => row.tag.id)).toEqual(['e', 'f', 'c'])
})

it('agrupa nomes iguais ou próximos de ramos diferentes sem repetir a tag em vários grupos', () => {
  const groups = similarTagGroups(tagRows(tags, 'tree')).map(group => group.map(row => row.tag.id))
  expect(groups).toEqual([['a', 'b', 'd'], ['f', 'c', 'e']])
})

it('encontra trocas de letras, acentos, espaços e pequenos erros sem juntar siglas diferentes', () => {
  const rows = tagRows(['pt', 'pt2', 'pdf', 'pdt', 'revisão', 'revisao', 'revi-sao', 'revsiao', 'introdução', 'introdusaõ']
    .map((name, index) => tag(String(index), name)), 'tree')
  const groups = similarTagGroups(rows).map(group => group.map(row => row.tag.name).sort())
  expect(groups).toEqual([['introdução', 'introdusaõ'].sort(), ['revisão', 'revisao', 'revi-sao', 'revsiao'].sort()])
})

it.each([
  ['livro', 'livros', true],
  ['2025 edital', '2026 editao', true],
  ['anotacao', 'anotao', true],
  ['revisão', 'revisoes', true],
  ['resumos', 'resma', false],
  ['𐐀abc', '𐐀adc', true],
  ['AABBCCDD', 'AACCBBEE', false],
])('compara %s e %s com limites por tamanho e sem confundir assinaturas iguais', (a, b, expected) => {
  const rows = tagRows([tag('a', a), tag('b', b)], 'tree')
  expect(similarTagGroups(rows)).toHaveLength(expected ? 1 : 0)
  expect(similarTagGroups(rows.reverse())).toHaveLength(expected ? 1 : 0)
})
