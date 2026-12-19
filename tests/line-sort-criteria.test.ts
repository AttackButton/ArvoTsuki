import { getSchema } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { describe, expect, it, vi } from 'vitest'
import { editorExtensions } from '../src/editor/schema'
import { lineSortOptions, sortLines, type LineSortCriterion } from '../src/editor/line-sort-criteria'

const schema = getSchema(editorExtensions())
const para = (text: string) => schema.node('paragraph', null, text ? schema.text(text) : undefined)
const row = (node: PMNode, headCount = 0) => ({ node, headCount })

describe('critérios de organização de linhas', () => {
  it('compara o texto em português com números naturais e conserva empates e a entrada', () => {
    const texts = ['zebra', 'Página 10', 'página 2', 'Árvore', 'PAGINA 2']
    const rows = texts.map(text => row(para(text)))
    const sorted = (criterion: LineSortCriterion) => sortLines(rows, criterion).map(result => rows.indexOf(result))
    expect(sorted('alphabetical')).toEqual([3, 2, 4, 1, 0])
    expect(sorted('alphabetical-desc')).toEqual([0, 1, 2, 4, 3])
    expect(sorted('uppercase-first')).toEqual([1, 3, 4, 0, 2])
    expect(rows.map(line => line.node.textContent)).toEqual(texts)
  })

  it('mede o comprimento em caracteres visíveis e considera nomes de anexos', () => {
    const rows = [
      row(para('abc')), row(para('👩‍💻')), row(schema.node('documentFile', { name: 'arquivo.txt', src: 'https://teste.com/a.txt' })),
      row(para('a\u0301')),
    ]
    expect(sortLines(rows, 'shortest')).toEqual([rows[1], rows[3], rows[0], rows[2]])
    expect(sortLines(rows, 'longest')).toEqual([rows[2], rows[0], rows[1], rows[3]])
  })

  it('ordena pela primeira data válida da própria linha, mantendo datas iguais e ausentes estáveis', () => {
    const rows = [
      row(para('sem data')), row(para('29/02/2023 inválida; depois 5/9/2024')),
      row(para('2024-02-29; depois 1990-01-01')), row(para('entrada 005/12/2022')),
      row(para('29/2/2024')), row(para('2023-04-31')), row(para('1969-12-31T23:30Z')),
    ]
    expect(sortLines(rows, 'date-asc')).toEqual([6, 2, 4, 1, 0, 3, 5].map(i => rows[i]))
    expect(sortLines(rows, 'date-desc')).toEqual([1, 2, 4, 6, 0, 3, 5].map(i => rows[i]))
  })

  it('agrupa caixas marcadas e desmarcadas e pode ordenar só os seus lugares', () => {
    const rows = [
      row(para('fora')), row(schema.node('listItem', { taskChecked: false }, [para('Zebra')]), 1),
      row(para('fixa')), row(schema.node('taskItem', { checked: true }, [para('Água')]), 1),
    ]
    expect(sortLines(rows, 'checkbox-first')).toEqual([rows[1], rows[3], rows[0], rows[2]])
    expect(sortLines(rows, 'checkbox-last')).toEqual([rows[0], rows[2], rows[1], rows[3]])
    expect(sortLines(rows, 'checkbox-alphabetical')).toEqual([rows[0], rows[3], rows[2], rows[1]])
  })

  it('reconhece a mídia na cabeça da linha e mantém os filhos fora da classificação', () => {
    const image = schema.node('image', { src: 'https://teste.com/poster?format=gif' })
    const lineWithImage = schema.node('paragraph', null, [schema.text('Foto '), image])
    const pdf = schema.node('documentFile', { src: 'https://teste.com/edicao.PDF?id=60', name: 'Prova' })
    const rows = [
      row(schema.node('listItem', null, [para('Pai'), schema.node('taskList', null, [
        schema.node('taskItem', {}, [lineWithImage, pdf]),
      ])]), 1),
      row(lineWithImage), row(schema.node('youtubeCard', { title: 'Aula' })),
      row(schema.node('listItem', null, [para(''), pdf]), 2),
      row(schema.node('mediaFile', { src: '../assets/som.mp3', name: 'Áudio' })),
      row(schema.node('mediaFile', { src: 'https://teste.com/a.webm', name: 'Clipe' })),
      row(schema.node('documentFile', { src: '../assets/nota.txt' })),
      row(schema.node('documentFile', { src: 'https://teste.com/doc.markdown' })),
      row(schema.node('paragraph', null, [schema.node('image', { src: '../assets/paisagem.webp' })])),
    ]
    const sorted = (criterion: LineSortCriterion) => sortLines(rows, criterion).map(result => rows.indexOf(result))
    expect(sorted('gif-first')).toEqual([1, 0, 2, 3, 4, 5, 6, 7, 8])
    expect(sorted('image-first').slice(0, 2)).toEqual([1, 8])
    expect(sorted('webp-first')[0]).toBe(8)
    expect(sorted('video-last').slice(-2)).toEqual([2, 5])
    expect(sorted('audio-first')[0]).toBe(4)
    expect(sorted('pdf-first')[0]).toBe(3)
    expect(sorted('txt-first')[0]).toBe(6)
    expect(sorted('md-first')[0]).toBe(7)
    expect(sorted('document-last').slice(-3)).toEqual([3, 6, 7])
    expect(sorted('checkbox-last')[0]).toBe(0)
  })

  it('inverte ou embaralha as referências originais', () => {
    const rows = ['A', 'B', 'C', 'D'].map(text => row(para(text)))
    expect(sortLines(rows, 'reverse')).toEqual([rows[3], rows[2], rows[1], rows[0]])
    const random = vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      expect(sortLines(rows, 'shuffle')).toEqual([rows[1], rows[2], rows[3], rows[0]])
      expect(random).toHaveBeenCalledTimes(3)
    } finally { random.mockRestore() }
    expect(lineSortOptions.at(-1)?.value).toBe('shuffle')
  })
})
