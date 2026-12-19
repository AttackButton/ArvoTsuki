import { describe, expect, it } from 'vitest'
import { fieldLines, fillBody, mergeFields, moveField, parseFields } from '../src/plugins/properties/fields'
import type { TreeItem } from '../src/shared/api'
import { buildHeaderIndex, defaultFields, headerKey, headerLabel, headerOptions } from '../src/shared/header-index'
import type { HeaderField, HeaderState } from '../src/shared/headers'
import type { Tag } from '../src/shared/tags'

describe('edição do cabeçalho em texto', () => {
  it('preserva ordem, campos automáticos, tipos, dois-pontos nos valores e espaços do texto', () => {
    const fields: HeaderField[] = [
      { kind: 'tags' },
      { kind: 'text', name: 'Referência', value: 'Acórdão: https://exemplo.org:8080/a' },
      { kind: 'name' },
      { kind: 'number', name: 'Valor', value: '-12,50' },
      { kind: 'date', name: 'Prazo', value: '2028-02-29' },
      { kind: 'created' },
      { kind: 'checkbox', name: 'Revisado', value: 'true' },
      { kind: 'checkbox', name: 'Pago', value: 'false' },
      { kind: 'path' },
      { kind: 'text', name: 'Nota [data]', value: '  09:30  ' },
      { kind: 'text', name: 'Descrição', value: '' },
    ]
    const text = fieldLines(fields)
    expect(text).toBe([
      '@tags', 'Referência: Acórdão: https://exemplo.org:8080/a', '@nome', 'Valor [número]: -12,50',
      'Prazo [data]: 2028-02-29', '@data', 'Revisado [caixa]: sim', 'Pago [caixa]: não', '@caminho',
      'Nota [data] [texto]:   09:30  ', 'Descrição: ',
    ].join('\n'))
    expect(parseFields(text)).toEqual(fields)
    expect(parseFields(fieldLines(defaultFields))).toEqual(defaultFields)
    expect(parseFields('\n   \n')).toEqual([])
  })

  it('aceita linhas do Windows, caixa e acentos variados, datas e números vazios', () => {
    expect(parseFields(' @NOME \r\n\r\nTotal [NUMERO]:   3.5 \r\nFim [data]:\r\nNota [número]:\r\nOK [CAIXA]: NAO')).toEqual([
      { kind: 'name' },
      { kind: 'number', name: 'Total', value: '3.5' },
      { kind: 'date', name: 'Fim', value: '' },
      { kind: 'number', name: 'Nota', value: '' },
      { kind: 'checkbox', name: 'OK', value: 'false' },
    ])
  })

  it.each([
    ['@data\n@DATA', /repetido/],
    ['Média [número]: 8\nMEDIA: nove', /já é usado/],
    ['Data de criacao: amanhã', /já é usado/],
    ['Total [número]: 1.2,3', /número válido/],
    ['Reunião [data]: 2027-02-29', /data válida/],
    ['@nome\n\nLido [caixa]: talvez', /linha 3/],
    ['Autor: Maria\nTítulo sem separador', /linha 2/],
  ])('identifica erros em %s', (text, error) => {
    expect(() => parseFields(text)).toThrow(error)
  })

  it('move campos nativos e propriedades nos dois sentidos sem alterar a lista original', () => {
    const fields = parseFields('@nome\nAutor: Ana\n@data\n@tags')
    const down = moveField(fields, 0, 3)
    expect(down.map(headerLabel)).toEqual(['Autor', 'Data de criação', 'Tags da nota', 'Nome da nota'])
    expect(moveField(down, 3, 0)).toEqual(fields)
    expect(fields.map(headerKey)).toEqual(['name', 'prop:autor', 'created', 'tags'])
    for (const [from, to] of [[1, 1], [-1, 2], [2, 4]]) expect(moveField(fields, from, to)).toBe(fields)
  })
})

describe('aplicação de um modelo', () => {
  it('segue a ordem proposta e conserva os tipos, valores e campos extras da nota por nome', () => {
    const current = parseFields('@nome\nAutor: Ana\nRevisão [data]: 2028-03-01\nAssunto: \nOK [caixa]: não')
    const template = parseFields('@tags\nREVISAO: Hoje\n@nome\nAssunto: Exemplo\nOK [caixa]: sim\nPontos [número]: 10')
    const merged = mergeFields(current, template)
    expect(fieldLines(merged)).toBe(
      '@tags\nRevisão [data]: 2028-03-01\n@nome\nAssunto: \nOK [caixa]: não\nPontos [número]: 10\nAutor: Ana',
    )
    expect(mergeFields(merged, template)).toEqual(merged)
    expect(current[0]).toEqual({ kind: 'name' })
    expect(template[1]).toEqual({ kind: 'text', name: 'REVISAO', value: 'Hoje' })
  })

  it('recusa um resultado grande demais antes de aplicar o modelo', () => {
    const fields = parseFields(Array.from({ length: 64 }, (_, i) => 'Campo ' + i + ':').join('\n'))
    expect(() => mergeFields(fields, defaultFields)).toThrow('64')
    expect(fields).toHaveLength(64)
  })
})

const group = '29ecb6ce-968a-4d42-96ba-7854b9677083'
const sub = 'fb81b399-4cc6-4be8-8268-ab7a0c631dbb'
const a = '6fe2bcae-eb82-4041-9f2a-b95ce16ffb75'
const b = '2cbdd838-6354-445f-b416-6ff10264986c'
const archived = '697218de-7990-4a82-8ee3-e698d9b62d0b'
const items: TreeItem[] = [
  { id: group, parentId: null, position: 0, kind: 'notebook', name: 'Estudos' },
  { id: sub, parentId: group, position: 0, kind: 'notebook', name: 'Direito' },
  { id: a, parentId: sub, position: 0, kind: 'page', name: 'Aula' },
  { id: b, parentId: null, position: 1, kind: 'page', name: 'Aula' },
]
const tags: Tag[] = [
  { id: 'parent', parentId: null, name: 'Provas', pageIds: [], color: '#abcdef' },
  { id: 'child', parentId: 'parent', name: 'Civil', pageIds: [a, archived], color: '#fedcba' },
  { id: 'tag', parentId: null, name: 'Ler', pageIds: [a], color: '#123456' },
]
const state: HeaderState = {
  revision: 2, templates: [],
  createdAt: { [a]: new Date(2026, 11, 8, 12).toISOString() },
  pages: {
    [a]: { hidden: true, fields: parseFields('Área: União\nProva [data]: 2028-03-01\nPontos [número]: 9,25\nOK [caixa]: sim') },
    [b]: { fields: parseFields('@nome\nAREA: Estado\nLido [caixa]: não\nResumo: ') },
    [archived]: { fields: parseFields('Antigo: arquivado') },
  },
}

describe('índice do cabeçalho', () => {
  it('resolve notas homônimas por UUID, mesmo com propriedades ocultas e campos automáticos fora do modelo', () => {
    const index = buildHeaderIndex(items, tags, state)
    expect([...index.keys()]).toEqual([a, b])
    expect(index.get(a)).toEqual([
      { key: 'name', label: 'Nome da nota', value: 'Aula' },
      { key: 'created', label: 'Data de criação', value: '08/12/2026' },
      { key: 'path', label: 'Caminho da nota', value: 'Estudos › Direito › Aula' },
      { key: 'tags', label: 'Tags da nota', value: 'Provas/Civil, Ler' },
      { key: 'prop:area', label: 'Área', value: 'União' },
      { key: 'prop:prova', label: 'Prova', value: '01/03/2028' },
      { key: 'prop:pontos', label: 'Pontos', value: '9,25' },
      { key: 'prop:ok', label: 'OK', value: 'Sim' },
    ])
    expect(Object.fromEntries(index.get(b)!.map(f => [f.key, f.value]))).toEqual({
      name: 'Aula', created: '', path: 'Aula', tags: '', 'prop:area': 'Estado', 'prop:lido': 'Não', 'prop:resumo': '',
    })
  })

  it('reúne opções por chave, inclui campos novos e omite dados que saíram da árvore', () => {
    const options = headerOptions(buildHeaderIndex(items, tags, state))
    expect(options.map(f => f.label)).toEqual([
      'Área', 'Caminho da nota', 'Data de criação', 'Lido', 'Nome da nota', 'OK', 'Pontos', 'Prova', 'Resumo', 'Tags da nota',
    ])
    expect(options.filter(f => f.key === 'prop:area')).toEqual([{ key: 'prop:area', label: 'Área' }])
    const changed = items.filter(item => item.id !== b).map(item =>
      item.id === a ? { ...item, name: 'Resumo', parentId: group } : item)
    const next = buildHeaderIndex(changed, [], state)
    expect(next.get(a)).toContainEqual({ key: 'path', label: 'Caminho da nota', value: 'Estudos › Resumo' })
    expect(headerOptions(next).map(f => f.key)).not.toContain('prop:lido')
  })

  it('preenche variáveis pelo rótulo ou token, sem interpretar o valor nem perder variáveis desconhecidas', () => {
    const values = buildHeaderIndex(items, tags, state).get(a)!
    const text = '{{@nome}} · {{ @DATA }} · {{@caminho}} · {{@tags}}\n{{area}} / {{Área}} / {{Data de criacao}} / {{prova}} / {{OK}}'
    expect(fillBody(text, values)).toBe(
      'Aula · 08/12/2026 · Estudos › Direito › Aula · Provas/Civil, Ler\nUnião / União / 08/12/2026 / 01/03/2028 / Sim',
    )
    expect(fillBody('{{Valor}} {{Futuro}}', [...values, { key: 'prop:valor', label: 'Valor', value: '$& {{@nome}}' }]))
      .toBe('$& {{@nome}} {{Futuro}}')
  })
})
