import { describe, expect, it } from 'vitest'
import { parseClipboardTableText } from '../src/editor/clipboard-table-text'
import { TABLE_LIMITS } from '../src/shared/table'

const aligned = (source: string) => parseClipboardTableText(source, { aligned: true })

describe('texto de tabelas copiado de PDF e planilhas', () => {
  it('aceita TSV retangular com BOM, CRLF, primeiro valor vazio e células finais vazias', () => {
    expect(parseClipboardTableText('\uFEFF\tJaneiro\tFevereiro\r\nSul\t1\t\r\nNorte\t\t3\r\n')).toEqual([
      ['', 'Janeiro', 'Fevereiro'], ['Sul', '1', ''], ['Norte', '', '3'],
    ])
  })

  it('mantém campos citados com tabulação, quebras de linha e aspas literais', () => {
    expect(parseClipboardTableText('Nome\tNota\n"A\tB"\t"Uma ""citação""\r\nem duas linhas"\n13"\t""')).toEqual([
      ['Nome', 'Nota'], ['A\tB', 'Uma "citação"\nem duas linhas'], ['13"', ''],
    ])
  })

  it('recusa TSV ambíguo, malformado ou com uma única linha física de dados', () => {
    for (const text of [
      '\tprimeiro\n\tsegundo', 'uma linha\taqui', 'A\tB\nC', '"A\tB"\t"linha\ncontinuação"',
      'A\tB\n"C\tD', 'A\tB\n"C"x\tD', 'A\tB\nC\t\0',
    ]) {
      expect(parseClipboardTableText(text)).toBeUndefined()
      expect(aligned(text)).toBeUndefined()
    }
  })

  it('exige ação explícita para aproveitar colunas visualmente alinhadas', () => {
    const source = '\n  Produto            Qtd.     Custo\n  Café  moído           3      9,80\n  Chá verde            10     10,30\n\n'
    expect(parseClipboardTableText(source)).toBeUndefined()
    expect(aligned(source)).toEqual([
      ['Produto', 'Qtd.', 'Custo'], ['Café  moído', '3', '9,80'], ['Chá verde', '10', '10,30'],
    ])
  })

  it('usa espaços inquebráveis do PDF e preserva os agrupadores dentro de números', () => {
    expect(aligned('Ano\u00a0\u00a0\u00a0\u00a0Total\n2025\u202f\u202f\u202f1\u202f245')).toEqual([
      ['Ano', 'Total'], ['2025', '1\u202f245'],
    ])
  })

  it('aceita quebras de página periféricas de pdftotext e mantém páginas distintas como texto', () => {
    const page = 'Produto   Quantidade   Valor\nCaneta    12           4,50\nCaderno   7            21,00\n\f'
    expect(aligned(page)).toEqual([['Produto', 'Quantidade', 'Valor'], ['Caneta', '12', '4,50'], ['Caderno', '7', '21,00']])
    expect(aligned('\f\r\n' + page + '\r\n')).toEqual(aligned(page))
    expect(aligned(page + '\n  Outra        Página')).toBeUndefined()
    expect(parseClipboardTableText('\f\n\tA\nB\t\n\f')).toEqual([['', 'A'], ['B', '']])
  })

  it('mantém a primeira célula vazia quando as outras linhas definem a coluna', () => {
    const text = 'Nome      Qtd   Valor\nArroz       2      15\n            3      20'
    expect(aligned(text)).toEqual([['Nome', 'Qtd', 'Valor'], ['Arroz', '2', '15'], ['', '3', '20']])
  })

  it('não inventa colunas em prosa, listas, código, recuos ou linhas com lacunas em posições diferentes', () => {
    for (const text of [
      'texto corrido\nsem colunas', '    primeira linha\n    segunda linha', 'Um.  Outra frase.\nOi!  Até amanhã.',
      '- Item  um\n- Dado  dois', '1.  Uma etapa\n2.  Outra etapa', 'let x   = 10;\nlet y   = 20;',
      'x    = 10\ny    = 20', 'Item  Total\nProduto comprido  20', 'Nome   Valor\nlinha que continua\nItem   20',
      'A   B\n\nC   D', 'Só   uma linha', 'Nome\nValor\nCaneta\n2',
    ]) expect(aligned(text)).toBeUndefined()
  })

  it('respeita os limites de linhas, colunas e área da grade em ambos os formatos', () => {
    for (const separator of ['\t', '   ']) {
      const grid = (rows: number, columns: number) =>
        Array(rows).fill(Array(columns).fill('x').join(separator)).join('\n')
      expect(aligned(grid(TABLE_LIMITS.rows + 1, 2))).toBeUndefined()
      expect(aligned(grid(2, TABLE_LIMITS.columns + 1))).toBeUndefined()
      expect(aligned(grid(81, 50))).toBeUndefined()
      expect(aligned(grid(80, 50))).toHaveLength(80)
    }
  })
})
