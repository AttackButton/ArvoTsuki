import { describe, expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { imageReviewLines } from '../src/editor/image-text-lines'
import { imageListBlocks } from '../src/editor/image-text-lists'
import { extractedBlocks, imagePlainText } from '../src/editor/image-text'
import { BULLET_STYLES } from '../src/shared/list-format'
import { hasOcrList, ocrListMarker } from '../src/shared/ocr-list'
import { OCR_HIGHLIGHTS } from '../src/shared/highlights'

const schema = parseDocument('').type.schema

const bullets = { label: '▪', listFormat: null }

it('ignora células vazias, continuações, títulos já marcados e bullets do próprio editor', () => {
  const text = ' \r\nResumo\r\ncontinua\r\n \r\n\r\nConclusão\r\n\r\n♠ Naipes\r\n\r\n☐ Rever'
  expect(imageReviewLines(text).filter(line => line.bullet).map(line => line.index)).toEqual([1, 5])
  expect(imageReviewLines('  \n\n').some(line => line.bullet)).toBe(false)
  expect(imagePlainText('Xadrez', 'literal', { ...bullets, label: BULLET_STYLES['chess-king-2'] })).toBe('♚ Xadrez')
})

it.each([true, false])('muda só as separações entre parágrafos, preservando os índices e a formatação (espaço %s)', blankLine => {
  const text = '\nAntes\ncontinua\n \n\nTítulo\nFim\n'
  const expected = '\nAntes\ncontinua' + (blankLine ? '\n\n' : '\n') + 'Título\nFim\n'
  const lines = imageReviewLines(text, { blankLine })
  expect(lines.map(line => line.index)).toEqual([0, 1, 2, 5, 6, 7])
  expect(lines.filter(line => line.gapAfter).map(line => line.index)).toEqual(blankLine ? [2] : [])
  for (const { start, line } of lines) expect(text.slice(start, start + line.length)).toBe(line)
  expect(lines[1].color).toBe(lines[2].color)
  expect(lines[1].color).not.toBe(lines[3].color)
  expect(imagePlainText(text, 'literal', undefined, { blankLine })).toBe(expected)
  const blocks = extractedBlocks(schema, text, new Map([[5, 1]]), true, { blankLine })
  expect(blocks).toHaveLength(1)
  const [block] = blocks
  expect(block.textBetween(0, block.content.size, '', '\n')).toBe(expected)
  const title = block.content.content.find(n => n.text === 'Título')!
  expect(schema.marks.bold.isInSet(title.marks)).toBeDefined()
  expect(schema.marks.highlight.isInSet(title.marks)?.attrs.color).toBe(lines[3].color)
  persist(blocks)
})

it.each([true, false])('preserva a sequência e as tarefas sem itens vazios (espaço %s)', blankLine => {
  const text = '7. Primeiro\n\n8. Segundo\n9. Terceiro\n\n☑ Feito\n\n☐ Pendente'
  const content = extractedBlocks(schema, text, undefined, false, { lists: 'native', blankLine })
  expect(content.map(block => block.type.name)).toEqual(['orderedList', 'taskList'])
  const [ordered, tasks] = content
  expect(ordered.attrs.start).toBe(7)
  expect(ordered.content.content.map(item => item.childCount)).toEqual(blankLine ? [2, 1, 2] : [1, 1, 1])
  expect(tasks.content.content.map(item => item.attrs.checked)).toEqual([true, false])
  expect(tasks.content.content.map(item => item.childCount)).toEqual(blankLine ? [2, 1] : [1, 1])
  expect(imagePlainText(text, 'native', undefined, { blankLine })).toBe(blankLine ? text : text.replaceAll('\n\n', '\n'))
  persist(content)
})

it.each(['native', 'literal', 'remove'] as const)('separa parágrafos e respeita os sinais originais no modo %s', lists => {
  const text = 'Título\ncontinuação\n\n\nResumo\n\n3. Ler\na) Anexo\n[x] Rever\n\nFim'
  const result = extractedBlocks(schema, text, new Map([[0, 1]]), true, { lists, bullets })
  const types = lists === 'native' ? ['orderedList', 'orderedList', 'taskList'] : ['paragraph', 'paragraph']
  expect(result.map(n => n.type.name)).toEqual(['bulletList', ...types, 'bulletList'])
  expect(result[0].childCount).toBe(2)
  expect(result[0].firstChild!.attrs.markerStyle).toBeNull()
  expect(result[0].firstChild!.firstChild!.child(1).type.name).toBe('hardBreak')
  expect(result[0].firstChild!.firstChild!.firstChild!.marks.map(m => m.type.name)).toContain('bold')
  const signs = lists === 'remove' ? 'Ler\nAnexo\nRever' : '3. Ler\na) Anexo\n[x] Rever'
  expect(imagePlainText(text, lists, bullets)).toBe('▪ Título\ncontinuação\n\n▪ Resumo\n\n' + signs + '\n\n▪ Fim')
  if (lists === 'native') expect(result[3].firstChild!.attrs.checked).toBe(true)
  else expect(result[1].textBetween(0, result[1].content.size, '', '\n')).toBe(signs)
  persist(result)
})

function blocks(text: string) {
  return imageListBlocks(schema, text, (value, index) => schema.text(value,
    [schema.marks.highlight.create({ color: OCR_HIGHLIGHTS[index % OCR_HIGHLIGHTS.length] })]))
}

function persist(content: ReturnType<typeof blocks>) {
  const { doc, table, tableRow, tableCell } = schema.nodes
  const cell = tableCell.create(null, content)
  const nested = table.create(null, tableRow.create(null, [cell, tableCell.createAndFill()!]))
  for (const root of [doc.create(null, content), doc.create(null, nested)]) {
    root.check()
    const source = serializeMarkdown(root)
    expect(parseDocument(source).eq(root), source).toBe(true)
  }
}

describe('marcadores no início de linhas de OCR', () => {
  it.each([
    ['• ', 'disc'], ['– ', 'dash'], ['  - ', 'dash'], ['* ', 'disc'], ['+ ', 'disc'],
    ['◦ ', 'circle'], ['▪ ', 'square'], ['‣ ', 'triangle-right'],
  ])('conserva o prefixo original %j junto do tipo de bullet', (prefix, style) => {
    expect(ocrListMarker(prefix + 'Revisão')).toEqual({ kind: 'bulletList', prefix, style })
  })

  it.each([
    ['☐ ', false], ['□ ', false], ['[ ] ', false], ['[] ', false], ['- [ ] ', false],
    ['☑ ', true], ['☒ ', true], ['✅ ', true], ['✔️ ', true], [' [x] ', true], ['[ X ] ', true],
    ['- [✓] ', true],
  ])('lê a caixa de tarefa %j', (prefix, checked) => {
    expect(ocrListMarker(prefix + 'Estudar')).toEqual({ kind: 'taskList', prefix, checked })
  })

  it.each([
    ['3. ', 'decimal', 3], ['(8) ', 'decimal', 8], ['4) ', 'decimal', 4],
    ['01. ', 'decimal-leading-zero', 1], ['3º ', 'ordinal', 3], ['a) ', 'alpha-paren', 1],
    ['(c) ', 'alpha-paren', 3], ['i) ', 'alpha-paren', 9], ['A. ', 'upper-alpha', 1],
    ['c. ', 'lower-alpha', 3], ['IV. ', 'upper-roman', 4], ['I - ', 'roman-dash', 1],
  ])('reconhece o índice e o estilo de %j', (prefix, style, start) => {
    expect(ocrListMarker(prefix + 'Atividade')).toMatchObject({ prefix, kind: 'orderedList', style, start })
  })

  it('deixa datas, casas decimais, texto no meio da linha e caixas ambíguas intactos', () => {
    const text = [
      'O curso', 'o plano', '0 créditos', 'X texto', 'Teste • texto', '2026. Estudos',
      '123.45', 'v1.2', '1.2. texto', 'a)sem espaço', '☐', '[link](url)', '[x]sem espaço',
      '1.  ', '→ 5', 'Anexo A. Texto', 'IIX. Inválido', 'E-mail', '0. Nada', '002. Dado',
    ].join('\n')
    expect(hasOcrList(text)).toBe(false)
    expect(hasOcrList(text + '\r\n  ☑ Estudar')).toBe(true)
    const original = blocks(text)
    expect(original).toHaveLength(1)
    expect(original[0].textBetween(0, original[0].content.size, '', '\n')).toBe(text)
    persist(original)
  })
})

it('guarda saltos, reinícios e alíneas e não confunde tarefas com marcadores comuns', () => {
  const result = blocks('3. Primeiro\n\n4. Segundo\n7. Último\n1. Reinício\na) Um\nb) [x] Dois\nc) [ ] Três')
  expect(result.map(node => [node.attrs.start, node.childCount])).toEqual([[3, 2], [7, 1], [1, 1], [1, 3]])
  expect(result[0].lastChild!.textContent).toBe('Segundo')
  const letters = result[3].content.content
  expect(letters.map(item => item.attrs.taskChecked)).toEqual([null, true, false])
  expect(letters.map(item => item.attrs.markerStyle)).toEqual(['alpha-paren', 'alpha-paren', 'alpha-paren'])
  persist(result)
})

it('preserva as quebras fora de listas, formatação por linha e texto literal na nota e em células', () => {
  const text = 'Resumo\r\n\r\n• <script>texto</script>\r\n▪ [link](url)\n☑ Concluída\n\n☐ Pendente\n\nfim\n  manter  '
  const result = blocks(text)
  expect(result.map(n => n.type.name)).toEqual(['paragraph', 'paragraph', 'bulletList', 'taskList', 'paragraph'])
  expect(result[1].content.size).toBe(0)
  expect(result[2].firstChild!.textContent).toBe('<script>texto</script>')
  expect(result[2].lastChild!.textContent).toBe('[link](url)')
  expect(result[2].content.content.map(n => n.attrs.markerStyle)).toEqual(['disc', 'square'])
  expect(result[3].content.content.map(n => n.attrs.checked)).toEqual([true, false])
  const mark = result[3].lastChild!.firstChild!.firstChild!.marks[0]
  expect(mark.attrs.color).toBe(OCR_HIGHLIGHTS[6])
  expect(result[4].textBetween(0, result[4].content.size, '', '\n')).toBe('fim\n  manter  ')
  persist(result)
})
