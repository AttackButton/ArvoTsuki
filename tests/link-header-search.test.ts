import { describe, expect, it } from 'vitest'
import { buildHeaderIndex, headerOptions, type HeaderValue } from '../src/shared/header-index'
import { searchable } from '../src/shared/search-text'
import { hasChoice, indexLinkTags, linkQuery, matchedChoices, type LinkFields } from '../src/ui/link-search'

const items = ['Memórias póstumas', 'O Alienista', 'Memórias de um sargento de milícias', 'Machado', 'Estudos'].map((name, i) =>
  ({ id: String(i), kind: 'page' as const, name, parentId: null, position: i }))
const tags = [
  { id: 'a', name: 'Romance', color: '#223344', parentId: null, pageIds: ['0', '2'] },
  { id: 'b', name: 'Machado', color: '#993344', parentId: null, pageIds: ['4'] },
]
const index = buildHeaderIndex(items, tags, {
  revision: 2, templates: [], createdAt: {}, pages: {
    '0': { hidden: true, fields: [{ kind: 'text', name: 'Autor', value: 'Machado de Assis' },
      { kind: 'number', name: 'Ano de publicação', value: '1881' }, { kind: 'checkbox', name: 'Lido', value: 'true' }] },
    '1': { fields: [{ kind: 'text', name: 'Autor', value: 'Machado de Assis' },
      { kind: 'number', name: 'Ano de publicação', value: '1882' }, { kind: 'date', name: 'Prazo', value: '2027-05-20' }] },
    '2': { fields: [{ kind: 'text', name: 'Autor', value: 'Manuel Antônio de Almeida' }] },
    '3': { fields: [{ kind: 'text', name: 'Autor', value: '' }] },
  },
})
const byPage = indexLinkTags(tags)
const choices = items.map(item => ({
  path: 'Livros › ' + item.name, names: [searchable(item.name)], tags: byPage.get(item.id) ?? [],
  id: item.id, headers: index.get(item.id) as HeaderValue[],
}))
const fields: LinkFields = { name: true, tags: true, options: headerOptions(index) }
function ids(term: string, overrides: Partial<LinkFields> = {}) {
  return matchedChoices(choices, linkQuery(term, { ...fields, ...overrides })).map(row => row.id)
}

describe('links por campos do cabeçalho', () => {
  it('encontra propriedades novas, mesmo ocultas, e aceita uma busca por presença', () => {
    expect(ids('Autor: Machado de Assis')).toEqual(['0', '1'])
    expect(ids('autor: antonio')).toEqual(['2'])
    expect(ids('AUTOR:')).toEqual(['0', '1', '2', '3'])
    expect(ids('Ano de publicacao: 1881')).toEqual(['0'])
    expect(ids('Lido: sim')).toEqual(['0'])
    expect(ids('Prazo: 20/05/2027')).toEqual(['1'])
    expect(ids('Nome da nota: alienista')).toEqual(['1'])
    expect(ids('Tags da nota: romance')).toEqual(['0', '2'])
    expect(ids('', { headerKey: 'prop:autor' })).toEqual(['0', '1', '2', '3'])
  })

  it('combina nome, filtros com espaços, tags e vários campos no mesmo destino', () => {
    const query = 'memorias @autor: "Machado de Assis" #romance'
    expect(ids(query)).toEqual(['0'])
    expect(ids('#romance @autor: Almeida')).toEqual(['2'])
    expect(ids('Autor: Machado @Ano de publicação: 1882')).toEqual(['1'])
    expect(ids('memorias #romance @autor: Machado @Lido: não')).toEqual([])
    expect(ids('outra @autor: Machado #romance', { name: false })).toEqual(['0'])
    expect(ids('outra @autor: Machado #romance', { name: false, tags: false })).toEqual(['0', '1'])
    const [row] = matchedChoices(choices, linkQuery(query, fields))
    expect(row.matchedTags?.map(tag => tag.path)).toEqual(['Romance'])
    expect(row.matchedHeaders).toEqual([{ key: 'prop:autor', label: 'Autor', value: 'Machado de Assis' }])
  })

  it('preserva a ordem de nomes e tags e restringe o termo livre ao campo selecionado', () => {
    expect(ids('Machado')).toEqual(['3', '4'])
    expect(ids('Machado', { headerKey: '' })).toEqual(['3', '4', '0', '1'])
    expect(ids('machado', { name: false, tags: false, headerKey: 'prop:autor' })).toEqual(['0', '1'])
    expect(ids('ano de publicação', { headerKey: '' })).toEqual(['0', '1'])
    expect(ids('Machado', { name: false, tags: false, headerKey: 'prop:prazo' })).toEqual([])
    expect(hasChoice(choices, 'Almeida', fields)).toBe(false)
    expect(hasChoice(choices, 'Almeida', { ...fields, headerKey: '' })).toBe(true)
    expect(hasChoice(choices, 'Almeida', { ...fields, headerKey: 'prop:prazo' })).toBe(false)
  })

  it('mantém os títulos, o caso sem plugin e a busca pelo caminho ao reparar links', () => {
    expect(linkQuery('Página#Título', { ...fields, headerKey: '' }).heading).toEqual({ page: 'pagina', term: 'titulo' })
    expect(linkQuery('Autor: Machado', { ...fields, options: [] }).name).toBe('autor: machado')
    expect(linkQuery('Relatório: tarefas', fields).name).toBe('relatorio: tarefas')
    expect(linkQuery('Autor: Machado', fields).explicitHeaders).toBe(true)
    const query = linkQuery('livros @autor: Machado', fields, false)
    expect(matchedChoices(choices, query, true).map(row => row.id)).toEqual(['0', '1'])
  })
})
