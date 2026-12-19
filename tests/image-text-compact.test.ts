import { expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { plainTable } from '../src/editor/copy-table'
import { imageTableNode, imageTablePlainText } from '../src/editor/image-text'
import { compactImageTable, editImageTable, imageTextCellLevels, imageTextTable,
  type ImageTextTable } from '../src/editor/image-text-table'

const table: ImageTextTable = {
  columns: 3,
  rows: [
    [{ text: 'Aula', column: 0, span: 2, level: 1 }, { text: 'Exemplos', column: 2, span: 1, level: 2 }],
    [{ text: 'Teoria', column: 0, span: 1, level: 2 }, { text: '', column: 1, span: 1 }, { text: 'Café', column: 2, span: 1 }],
    [{ text: 'A\nB', column: 0, span: 1 }, { text: 'Notas', column: 1, span: 1 }, { text: '', column: 2, span: 1 }],
    [{ text: '', column: 0, span: 1 }, { text: 'Itens', column: 1, span: 2 }],
  ],
}

it('reúne cada coluna em uma célula, sem duplicar mesclas ou inventar linhas nas lacunas', () => {
  const compact = compactImageTable(table)
  expect(compact.columns).toBe(3)
  expect(compact.rows).toHaveLength(1)
  const [a, b, c] = compact.rows[0]
  expect(compact.rows[0].map(cell => [cell.column, cell.span, cell.text])).toEqual([
    [0, 1, 'Aula\nTeoria\nA\nB'], [1, 1, 'Notas\nItens'], [2, 1, 'Exemplos\nCafé'],
  ])
  expect(imageTextCellLevels(a)).toEqual(new Map([[0, 1], [1, 2]]))
  expect(imageTextCellLevels(b)).toBeUndefined()
  expect(imageTextCellLevels(c)).toEqual(new Map([[0, 2]]))
  expect(compactImageTable(compact)).toEqual(compact)
})

it('preserva um título interno de um bloco com várias linhas, inclusive após correções', () => {
  const source = imageTextTable({
    text: 'A\nB\n\nC',
    words: [0, 2, 5].map(from => ({ from, to: from + 1, confidence: 1, x: from === 5 ? .7 : .1,
      y: from === 2 ? .3 : .1, width: .1, height: .1 })),
  }, [{ text: 'B', line: 1, level: 2 }])!
  const changed = editImageTable(source, source, 0, 0, 'A\nExemplo\nB')
  expect(imageTextCellLevels(changed.rows[0][0])).toEqual(new Map([[2, 2]]))
  expect(imageTextCellLevels(compactImageTable(changed).rows[0][0])).toEqual(new Map([[2, 2]]))
  const replaced = editImageTable(source, changed, 0, 0, 'A\nExemplo\nOutro', true)
  expect(imageTextCellLevels(replaced.rows[0][0])).toBeUndefined()
})

it('edita nas duas vistas sobre a grade completa sem deslocar outras colunas, lacunas ou títulos', () => {
  const first = editImageTable(table, table, 2, 1, 'Anotações')
  const second = editImageTable(table, first, 0, 1, 'Anotações\nExercícios', true)
  expect(second.rows[3][1]).toEqual({ text: 'Exercícios', column: 1, span: 2 })
  expect(second.rows[1][1].text).toBe('')
  expect(second.rows[2][1].text).toBe('Anotações')
  expect(second.rows[0]).toBe(table.rows[0])
  const third = editImageTable(table, second, 0, 0, 'Aula\nExemplo\nTeoria\nA\nB', true)
  expect(third.rows[0][0]).toMatchObject({ text: 'Aula\nExemplo', span: 2 })
  expect(imageTextCellLevels(compactImageTable(third).rows[0][0])).toEqual(new Map([[0, 1], [2, 2]]))
  expect(compactImageTable(third).rows[0][1].text).toBe('Anotações\nExercícios')
  expect(table.rows[0][0].text).toBe('Aula')
  expect(table.rows[2][1].text).toBe('Notas')
})

it('permite Enter, Backspace, remoção e preenchimento de uma coluna vazia sem perder quebras digitadas', () => {
  let draft = table
  for (const text of [
    'Exemplos\nCafé\n', 'Exemplos\nCafé\nX', 'Exemplos\nCafé\n', 'Exemplos\nCafé',
    'Exemplos\n', 'Exemplos\n\n', 'Exemplos', '', '\n', '\nZ', 'Z', '1\n2\n3', '\n2\n3',
    '  \n2\n3', '📝\n2\n3', 'Z\n\nY', 'Z\n\n', '\n\n', '',
  ]) {
    draft = editImageTable(table, draft, 0, 2, text, true)
    const projected = compactImageTable(draft)
    expect(projected.rows[0][2].text).toBe(text)
    expect(projected.rows[0][0].text).toBe('Aula\nTeoria\nA\nB')
  }
})

it('colar a coluna após limpar tudo restaura os espaços e os títulos de origem', () => {
  for (const cell of compactImageTable(table).rows[0]) {
    const cleared = editImageTable(table, table, 0, cell.column, '', true)
    expect(compactImageTable(cleared).rows[0][cell.column].text).toBe('')
    expect(editImageTable(table, cleared, 0, cell.column, cell.text, true)).toEqual(table)
  }
})

it('a prévia copia o texto literal sem as aspas de escape do TSV e preserva as quebras na nota', () => {
  const draft = editImageTable(table, table, 0, 1, 'Notas\n"Exercícios"', true)
  const { schema } = parseDocument('').type
  const compact = compactImageTable(draft)
  expect(imageTablePlainText(compact, 'literal')).toBe('Aula\n\nTeoria\n\nA\nB\tNotas\n\n"Exercícios"\tExemplos\n\nCafé')
  expect(imageTablePlainText(compact, 'literal', undefined, false)).toBe('Aula\nTeoria\nA\nB\tNotas\n"Exercícios"\tExemplos\nCafé')
  const node = imageTableNode(schema, compact, false, false, { blankLine: false })
  const doc = schema.topNodeType.create(null, node)
  doc.check()
  expect(plainTable(node)).toBe('"Aula\nTeoria\nA\nB"\t"Notas\n""Exercícios"""\t"Exemplos\nCafé"')
  expect(parseDocument(serializeMarkdown(doc), schema).eq(doc)).toBe(true)
})

it('a cópia simples respeita lacunas, mesclas e a opção de retirar os marcadores', () => {
  const draft = editImageTable(table, table, 3, 1, '☐ Ler\n☑ Rever\na) "Resumo"')
  const start = 'Aula\t\tExemplos\nTeoria\t\tCafé\nA\nB\tNotas\t\n\t'
  expect(imageTablePlainText(draft, 'native')).toBe(start + '☐ Ler\n☑ Rever\na) "Resumo"\t')
  expect(imageTablePlainText(draft, 'remove')).toBe(start + 'Ler\nRever\n"Resumo"\t')
})

it('usa os blocos da grade para adicionar bullets nas colunas compactas e mantém as quebras do bloco', () => {
  const compact = compactImageTable(table)
  const bullets = { label: '•', listFormat: null }
  expect(imageTablePlainText(compact, 'literal', bullets)).toBe('• Aula\n\n• Teoria\n\n• A\nB\t• Notas\n\n• Itens\t• Exemplos\n\n• Café')
  expect(imageTablePlainText(compact, 'literal', bullets, false)).toBe('• Aula\n• Teoria\n• A\nB\t• Notas\n• Itens\t• Exemplos\n• Café')
  const { schema } = parseDocument('').type
  const node = imageTableNode(schema, compact, true, true, { bullets, highlight: 'both' })
  expect(node.firstChild!.content.content.map(cell => cell.firstChild!.childCount)).toEqual([3, 2, 2])
  const last = node.firstChild!.firstChild!.firstChild!.lastChild!.firstChild!
  expect(last.textBetween(0, last.content.size, '', '\n')).toBe('A\nB')
  const doc = schema.topNodeType.create(null, node)
  doc.check()
  expect(parseDocument(serializeMarkdown(doc), schema).eq(doc)).toBe(true)
})
