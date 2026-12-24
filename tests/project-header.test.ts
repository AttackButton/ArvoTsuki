import { expect, it } from 'vitest'
import { fieldLines, parseFields } from '../src/plugins/properties/fields'
import { buildHeaderIndex, matchingHeaders, materialIdentity, type PropertyField } from '../src/shared/header-index'
import { validateHeaderLayout } from '../src/shared/headers'

const id = '08082c79-de46-4d14-b9cd-06077ac120bd'
const sprite: PropertyField = { kind: 'file', name: 'Arte', value: 'arvotsuki://project/' + id + '.ase', title: 'Personagem' }

it('preserva projetos no texto do cabeçalho e encontra a extensão .ase pela busca por Aseprite', () => {
  const fields: PropertyField[] = [sprite, { kind: 'file', name: 'Mapa', value: '../assets/' + id + '.ldtk' },
    { kind: 'file', name: 'Planilha', value: '../assets/' + id + '.xlsx', title: 'Controle' }]
  expect(parseFields(fieldLines(fields))).toEqual(fields)
  const index = buildHeaderIndex([{ id, kind: 'page', name: 'Jogo', parentId: null, position: 0 }], [],
    { pages: { [id]: { fields } }, revision: 0, templates: [], createdAt: {} })
  expect(matchingHeaders(index, '', 'Aseprite', false, undefined, ['file']).get(id)?.map(row => row.value))
    .toEqual(['Personagem'])
  expect(matchingHeaders(index, '', 'XLSX', false, undefined, ['file']).get(id)?.map(row => row.value))
    .toEqual(['Controle'])
  expect(materialIdentity(sprite)).not.toBe(materialIdentity({ ...sprite, value: '../assets/' + id + '.ase' }))
  expect(materialIdentity(sprite)).toBe(materialIdentity({ ...sprite, title: 'Outra legenda' }))
})

it('recusa caminhos livres, marcas de leitura e IDs de documentos em propriedades de projeto', () => {
  for (const change of [{ value: '/tmp/arte.ase' }, { value: 'file:///tmp/mapa.ldtk' }, { value: '../assets/arte.aseprite' },
    { value: 'outro://project/' + id + '.ase' }, { value: 'arvotsuki://project/../' + id + '.ase' },
    { mark: 1 }, { documentId: id }])
    expect(() => validateHeaderLayout({ fields: [{ ...sprite, ...change }] })).toThrow()
})
