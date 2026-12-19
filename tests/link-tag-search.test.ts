import { describe, expect, it } from 'vitest'
import { hasChoice, indexLinkTags, linkQuery, matchedChoices, type LinkScope } from '../src/ui/link-search'

const byPage = indexLinkTags([
  { id: 'a', name: 'Estudos', color: '#987070', parentId: null, pageIds: [] },
  { id: 'b', name: 'Direito Civil', color: '#123abc', parentId: 'a', pageIds: ['one', 'two', 'trash'] },
  { id: 'c', name: 'Revisão', color: '#234567', parentId: null, pageIds: ['one'] },
])
const choices = [
  { path: 'Casa › Prazos', names: ['prazos', 'codigos'], tags: byPage.get('one')! },
  { path: 'Trabalho › Prazos', names: ['prazos'], tags: byPage.get('two')! },
  { path: 'Revisão', names: ['revisao'], tags: [] },
]
function paths(text: string, scope: LinkScope = 'both') {
  return matchedChoices(choices, linkQuery(text, scope)).map(choice => choice.path)
}

describe('destinos de links por nome e tags', () => {
  it('ordena a nota com nome exato antes das demais notas com a tag e mantém os modos independentes', () => {
    expect(paths('revisao')).toEqual(['Revisão', 'Casa › Prazos'])
    expect(paths('revisao', 'name')).toEqual(['Revisão'])
    expect(paths('revisao', 'tags')).toEqual(['Casa › Prazos'])
    expect(paths('', 'tags')).toEqual(['Casa › Prazos', 'Trabalho › Prazos'])
    expect(paths('', 'name')).toHaveLength(3)
    expect(paths('prazso', 'name')).toHaveLength(0)
    expect(paths('praos', 'name')).toHaveLength(2)
  })
  it('cruza nome ou alias com um ou vários caminhos, sem duplicar resultados nem incluir a Lixeira', () => {
    expect(paths('prazos #ESTUDOS / direito #revisao')).toEqual(['Casa › Prazos'])
    expect(paths('codigos #"Estudos/Direito Civil"')).toEqual(['Casa › Prazos'])
    expect(paths('revisao #direito')).toEqual([])
    expect(paths('direito #revisao', 'tags')).toEqual(['Casa › Prazos'])
    expect(paths('#“Direito Civil” #revi')).toEqual(['Casa › Prazos'])
    expect(paths('#"Direito Ci')).toEqual(['Casa › Prazos', 'Trabalho › Prazos'])
    const rows = matchedChoices(choices, linkQuery('#Estudos #civil', 'both'))
    expect(rows.map(row => row.matchedTags)).toEqual([
      [{ path: 'Estudos/Direito Civil', folded: 'estudos/direito civil', color: '#123abc' }],
      [{ path: 'Estudos/Direito Civil', folded: 'estudos/direito civil', color: '#123abc' }],
    ])
  })
  it('mantém buscas por títulos e permite distinguir #Título de #tag', () => {
    expect(linkQuery('Página#Seção', 'both').heading).toEqual({ page: 'pagina', term: 'secao' })
    expect(paths('prazos #revisao', 'name')).toEqual(['Casa › Prazos', 'Trabalho › Prazos'])
    expect(paths('outro #revisao', 'tags')).toEqual(['Casa › Prazos'])
    expect(linkQuery('Página #Seção', 'both').heading).toBeUndefined()
    expect(linkQuery('#Revisão', 'both').heading).toEqual({ page: '', term: 'revisao' })
    expect(linkQuery('#Revisão', 'tags').heading).toBeUndefined()
    expect(paths('#Revisão', 'both')).toEqual(['Casa › Prazos'])
    expect(paths('#Revisão', 'name')).toEqual([])
    expect(paths('#', 'both')).toEqual([])
  })
  it('reconhece a prosa nos campos habilitados e continua procurando caminhos da biblioteca na recuperação', () => {
    expect(hasChoice(choices, 'direito civil', 'both')).toBe(true)
    expect(hasChoice(choices, 'Direito', 'name')).toBe(false)
    expect(hasChoice(choices, 'Códigos', 'name')).toBe(true)
    expect(hasChoice(choices, 'Códigos', 'tags')).toBe(false)
    const repair = linkQuery('trabalho #civil', 'both', false)
    expect(matchedChoices(choices, repair, true).map(row => row.path)).toEqual(['Trabalho › Prazos'])
  })
})
