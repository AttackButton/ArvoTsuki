// @vitest-environment node
import { expect, it } from 'vitest'
import { readingOrder, type TextBlock } from '../electron/ocr-layout'

function box(text: string, x: number, y: number, w: number, h = 10) {
  return { text, left: x, top: y, right: x + w, bottom: y + h, confidence: 90 }
}

function format(blocks: TextBlock[], order: 'columns' | 'rows' = 'columns') {
  return readingOrder(blocks, order).map(({ block, before }) => before + block.text).join('')
}

it('mantém a identidade das caixas e a ordem original da entrada', () => {
  const right = { ...box('B', 24, 0, 12), id: 1, confidence: 20 }
  const left = { ...box('A', 0, 0, 12), id: 2 }
  const blocks = [right, left]
  const sorted = readingOrder(blocks)
  expect(sorted[0].block).toBe(left)
  expect(sorted[1].block).toBe(right)
  expect(sorted[1].block.id).toBe(1)
  expect(blocks[0]).toBe(right)
  expect(format([])).toBe('')
  expect(format([left])).toBe('A')
})

it('mantém a barra nas duas ordens e lê a legenda ao fim das colunas ou na faixa do título', () => {
  const blocks = [
    box('Catálogo', 8, 7, 56, 16), box('Produtos', 86, 11, 37, 8), box('Novidades', 145, 11, 46, 7),
    box('Ver planos', 225, 10, 48, 8), box('Acessar', 474, 11, 34, 7), box('Criar conta', 543, 10, 54, 8),
    box('Página inicial > Produtos', 8, 40, 108, 8),
    box('Uma chamada com várias linhas para a nova coleção', 28, 92, 196, 158),
    box('Imagem ilustrativa', 395, 222, 154, 16),
    box('Nossa seleção com os principais lançamentos deste mês.', 28, 276, 242, 46),
    box('Confira', 36, 336, 40, 9),
  ]
  const common = [
    'Catálogo Produtos Novidades Ver planos', 'Acessar Criar conta', 'Página inicial > Produtos',
    'Uma chamada com várias linhas para a nova coleção',
  ]
  const body = ['Nossa seleção com os principais lançamentos deste mês.', 'Confira']
  const scaled = blocks.map(b => box(b.text, b.left * 3, b.top * 3, (b.right - b.left) * 3, (b.bottom - b.top) * 3))
  for (const input of [blocks.toReversed(), scaled]) {
    expect(format(input)).toBe([...common, ...body, 'Imagem ilustrativa'].join('\n\n'))
    expect(format(input, 'rows')).toBe([...common, 'Imagem ilustrativa', ...body].join('\n\n'))
  }
})

it('mantém os fragmentos da legenda juntos e respeita a altura mesmo com a ilustração à esquerda', () => {
  const blocks = [
    box('Título que ocupa várias linhas na imagem', 260, 20, 190, 134),
    box('Vista', 0, 124, 38), box('aérea', 52, 122, 42),
    box('Parágrafo abaixo do título.', 260, 172, 207, 64),
  ]
  expect(format(blocks.toReversed(), 'rows')).toBe(
    'Título que ocupa várias linhas na imagem\n\nVista aérea\n\nParágrafo abaixo do título.')
})

it('lê campos curtos por faixa, da esquerda para a direita, mesmo com pequenas variações de altura', () => {
  const fields = [
    box('Nome', 10, 8, 40), box('Ada', 224, 6, 32),
    box('Cidade', 10, 40, 67), box('Londres', 225, 42, 72),
    box('Idioma', 10, 74, 60), box('Inglês', 224, 74, 61),
  ]
  expect(format(fields)).toBe('Nome\n\nCidade\n\nIdioma\n\nAda\n\nLondres\n\nInglês')
  expect(format(fields.toReversed(), 'rows')).toBe('Nome\n\nAda\n\nCidade\n\nLondres\n\nIdioma\n\nInglês')
})

it('mantém um artigo unido quando a outra coluna tem um único parágrafo longo', () => {
  const left = [box('Destaques', 8, 10, 98, 16), box('Uma análise detalhada do tema.', 8, 41, 152, 93)]
  const right = box('O segundo artigo ocupa várias linhas de texto em uma só caixa.', 244, 14, 150, 135)
  expect(format([right, ...left])).toBe([left[0].text, left[1].text, right.text].join('\n\n'))
  expect(format([right, ...left], 'rows')).toBe([left[0].text, right.text, left[1].text].join('\n\n'))
})

it('respeita cabeçalho e rodapé que atravessam colunas alinhadas', () => {
  const blocks = [
    box('Notícias da semana', 10, 0, 420, 24),
    box('Seção A', 10, 48, 92, 16), box('Seção B', 250, 48, 83, 16),
    box('Artigo sobre arquitetura.', 10, 82, 178, 51), box('Artigo sobre design.', 250, 82, 176, 65),
    box('© Grupo editorial', 10, 200, 420),
  ]
  expect(format(blocks)).toBe([
    'Notícias da semana', 'Seção A', 'Artigo sobre arquitetura.', 'Seção B', 'Artigo sobre design.', '© Grupo editorial',
  ].join('\n\n'))
  expect(format(blocks.toReversed(), 'rows')).toBe(blocks.map(b => b.text).join('\n\n'))
})

it('une uma quebra de largura com margem e tipografia consistentes e preserva itens da lista', () => {
  const blocks = [
    box('Materiais', 8, 3, 124, 18),
    box('Separe os materiais para', 9, 28, 138), box('a atividade prática.', 8, 43, 106),
    box('1. Caderno', 8, 69, 64), box('2. Lápis', 8, 85, 52), box('3. Borracha', 8, 100, 67),
    box('• azul', 22, 116, 33), box('• branca', 22, 132, 43),
  ]
  expect(format(blocks)).toBe('Materiais\n\nSepare os materiais para a atividade prática.\n\n1. Caderno\n2. Lápis\n3. Borracha\n\n• azul\n• branca')
})

it('mantém a sequência vertical dos blocos recuados sem sobreposição', () => {
  expect(format([box('Final', 0, 72, 70), box('Primeiro', 330, 10, 86)])).toBe('Primeiro\n\nFinal')
})

it('mantém tarefas, ordinais e alíneas em linhas próprias, inclusive na ordem por faixas', () => {
  const items = ['[ ] Resumo', '[x] Texto', '(b) Caderno', '3º Resumo', '☒ Lembrete', 'IV. Anexo', '‣ Outro']
  const blocks = items.map((text, i) => box(text, 8, i * 16, 76))
  for (const order of ['columns', 'rows'] as const) expect(format(blocks, order)).toBe(items.join('\n'))
})

it('separa até grupos com lacunas iguais, sem quebrar rótulos próximos', () => {
  const blocks = [box('Produtos', 0, 0, 80), box('Soluções', 200, 0, 80), box('Contato', 400, 0, 80)]
  expect(format(blocks)).toBe('Produtos\n\nSoluções\n\nContato')
  expect(format([box('Favoritar', 12, 4, 38, 7), box('Compartilhar', 84, 3, 57, 8)])).toBe('Favoritar Compartilhar')
})

it('associa três títulos às respectivas colunas e preserva os grupos no rodapé', () => {
  const headings = ['Ciência', 'História', 'Filosofia']
  const columns = headings.flatMap((title, i) => [
    box(title, 200 * i, 0, 80),
    box('Texto sobre ' + title, 200 * i, 32, 155, 40),
  ])
  expect(format([...columns, box('Início', 0, 110, 60), box('Mais', 80, 110, 60), box('Ajuda', 480, 110, 75)]))
    .toBe('Ciência\n\nTexto sobre Ciência\n\nHistória\n\nTexto sobre História\n\nFilosofia\n\nTexto sobre Filosofia\n\nInício Mais\n\nAjuda')
})

it('detecta mudanças de largura antes das lacunas verticais internas de cada seção', () => {
  const blocks = [
    box('Introdução', 0, 0, 400, 14),
    box('A1', 0, 18, 120), box('B1', 170, 19, 220),
    box('A2', 0, 78, 130), box('B2', 170, 78, 195),
    box('Seção transversal', 0, 93, 390, 16),
    box('C1', 0, 115, 200), box('D1', 260, 115, 140),
    box('C2', 0, 149, 220), box('D2', 260, 149, 130),
    box('Conclusão', 0, 164, 400),
  ]
  expect(format(blocks.toReversed())).toBe(['Introdução', 'A1', 'A2', 'B1', 'B2', 'Seção transversal',
    'C1', 'C2', 'D1', 'D2', 'Conclusão'].join('\n\n'))
  expect(format(blocks, 'rows')).toBe(['Introdução', 'A1 B1', 'A2 B2', 'Seção transversal',
    'C1 D1', 'C2 D2', 'Conclusão'].join('\n\n'))
})
