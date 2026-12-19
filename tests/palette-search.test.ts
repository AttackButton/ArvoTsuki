import { expect, test } from 'vitest'
import { indexPalette, searchPalette } from '../src/ui/palette-search'

const index = indexPalette([
  { kind: 'action', label: 'Inserir tabela', detail: 'Álgebra', keywords: 'criar colunas' },
  { kind: 'action', label: 'Negrito', detail: 'Editar · Álgebra', shortcut: 'Ctrl+B' },
  { kind: 'plugin', label: 'Inserir pauta de reunião', detail: 'Modelos rápidos' },
  { kind: 'notebook', label: 'Álgebra', detail: 'Estudos' },
  { kind: 'page', label: 'Exercícios', detail: 'Estudos › Álgebra' },
  { kind: 'page', label: 'Exercícios', detail: 'Revisão' },
  { kind: 'preference', label: 'Fonte padrão', detail: 'Preferências', keywords: 'tipografia' },
])

test('a busca ignora acentos e diferenças de caixa e combina nome, caminho, sinônimos e teclas', () => {
  const found = (q: string) => searchPalette(index, q, 'all').map(item => item.label)
  expect(found('  EXERC  algebra ')).toEqual(['Exercícios'])
  expect(found('reuniao modelos')).toEqual(['Inserir pauta de reunião'])
  expect(found('ctrl+b')).toEqual(['Negrito'])
  expect(found('tipografia')).toEqual(['Fonte padrão'])
  expect(found('criar tabela')).toEqual(['Inserir tabela'])
  expect(found('comando ausente')).toEqual([])
})

test('listar um caderno encontra suas notas sem repetir as ações da nota ativa e respeita o filtro', () => {
  expect(searchPalette(index, 'álgebra', 'all').map(entry => entry.kind)).toEqual(['notebook', 'page'])
  expect(searchPalette(index, 'álgebra', 'notebook')).toHaveLength(1)
  expect(searchPalette(index, 'álgebra', 'action')).toHaveLength(0)
  expect(searchPalette(index, '', 'page').map(entry => entry.detail)).toEqual(['Estudos › Álgebra', 'Revisão'])
})

test('ordena por título exato, prefixo, palavra, trecho e caminho antes de considerar a ordem inicial', () => {
  const data = indexPalette(['Outro', 'MinhaProva', 'A prova', 'Prova antiga', 'Prova'].map(label =>
    ({ label, kind: 'page' as const, detail: 'Provas' })))
  expect(searchPalette(data, 'prova', 'all').map(r => r.label))
    .toEqual(['Prova', 'Prova antiga', 'A prova', 'MinhaProva', 'Outro'])
})
