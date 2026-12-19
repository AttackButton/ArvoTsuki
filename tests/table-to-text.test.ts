import { expect, it } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { tableTextBlocks, tableTextDefaults, type TableTextMode, type TableTextOptions } from '../src/editor/table-to-text'

const sample = '| Nome | Cor |\n| --- | --- |\n| **Ana** | *Azul* |\n| Rui | Verde |'

function convert(source: string, mode: TableTextMode, extra: Partial<TableTextOptions> = {}) {
  const input = parseDocument(source)
  const table = input.firstChild!
  expect(table.type.name).toBe('table')
  const blocks = tableTextBlocks(table, { ...tableTextDefaults(mode), ...extra })
  if (blocks.length) {
    const result = input.type.createChecked(null, blocks)
    expect(parseDocument(serializeMarkdown(result)).eq(result)).toBe(true)
  }
  return blocks
}

it('separa por tabulações, travessões ou parágrafos, incluindo os títulos sem as marcas originais', () => {
  const tabs = convert(sample, 'tabs', { byColumn: true, includeHeader: false, keepFormatting: true })
  expect(tabs.map(p => p.textContent)).toEqual(['Nome\tCor', 'Ana\tAzul', 'Rui\tVerde'])
  expect(tabs[1].firstChild!.marks).toEqual([])
  expect(convert(sample, 'dash').map(p => p.textContent)).toEqual(['Nome — Cor', 'Ana — Azul', 'Rui — Verde'])
  expect(convert(sample, 'lines').map(p => p.textContent)).toEqual(['Nome', 'Cor', '', 'Ana', 'Azul', '', 'Rui', 'Verde'])
})

it('cria uma lista editável com o primeiro campo como pai e os demais como filhos', () => {
  const [list] = convert('| A | B | C |\n| --- | --- | --- |\n| Pai | Um | Dois |\n| Mãe | Três | Quatro |', 'list')
  expect(list.type.name).toBe('bulletList')
  expect(list.childCount).toBe(2)
  expect(list.firstChild!.firstChild!.textContent).toBe('Pai')
  expect(list.firstChild!.lastChild!.type.name).toBe('bulletList')
  expect(list.firstChild!.lastChild!.content.content.map(item => item.textContent)).toEqual(['Um', 'Dois'])
  expect(list.lastChild!.firstChild!.textContent).toBe('Mãe')
  const [single] = convert('<table><tr><td>Única</td></tr></table>', 'list')
  expect(single.firstChild!.childCount).toBe(1)
  expect(single.textContent).toBe('Única')
})

it('usa rótulos em negrito, preservando a primeira linha de dados se faltar o cabeçalho', () => {
  const pairs = convert(sample, 'labels')
  expect(pairs.map(p => p.textContent)).toEqual(['Nome: Ana', 'Cor: Azul', '', 'Nome: Rui', 'Cor: Verde'])
  expect(pairs[0].firstChild!.text).toBe('Nome:')
  expect(pairs[0].firstChild!.marks.map(mark => mark.type.name)).toEqual(['bold'])
  expect(pairs[0].lastChild!.marks).toEqual([])
  const noHeader = '<table><tr><td>X</td><td>Y</td></tr></table>'
  expect(convert(noHeader, 'labels').map(p => p.textContent)).toEqual(['Coluna 1: X', 'Coluna 2: Y'])
  expect(convert(noHeader, 'custom', { includeHeader: false })[0].textContent).toBe('X\tY')
})

it('transpõe os registros personalizados, preserva marcas e separadores literais sem interpretar Markdown', () => {
  const result = convert(sample, 'custom', {
    byColumn: true, includeHeader: false, keepFormatting: true,
    columnSeparator: ' **literal**\t', rowSeparator: '\r\n\r\n# ',
  })
  expect(result.map(p => p.textContent)).toEqual(['Ana **literal**\tRui', '', '# Azul **literal**\tVerde'])
  expect(result.every(p => p.type.name === 'paragraph')).toBe(true)
  expect(result[0].firstChild!.marks[0].type.name).toBe('bold')
  expect(result[0].lastChild!.marks).toEqual([])
  expect(result[2].child(1).marks[0].type.name).toBe('italic')
})

it('mantém as quebras internas da célula e converte cada quebra do separador em parágrafo', () => {
  const source = '<table><tr><td><p>Antes<br>Depois</p><p>Fim</p></td><td>**texto**</td></tr></table>'
  const [a, b] = convert(source, 'custom', { columnSeparator: '\n' })
  expect(a.textBetween(0, a.content.size, '', '\n')).toBe('Antes\nDepois\nFim')
  expect(b.textContent).toBe('**texto**')
  expect(b.firstChild!.marks).toEqual([])
})

it('aproveita o texto alternativo de imagens e mantém o link só quando solicitado', () => {
  const source = '| Foto | Site |\n| --- | --- |\n| ![Centro](https://example.org/foto.png) | [Ver](https://example.org/) |'
  const simple = convert(source, 'tabs')[1]
  expect(simple.textContent).toBe('Centro\tVer')
  expect(simple.lastChild!.marks).toEqual([])
  const [rich] = convert(source, 'custom', { keepFormatting: true, includeHeader: false })
  expect(rich.textContent).toBe(simple.textContent)
  expect(rich.lastChild!.marks[0].attrs.href).toBe('https://example.org/')
})

it('emite uma mesclagem só uma vez e remove vazios sem deixar separadores soltos', () => {
  const source = '<table><tr><td colspan="2" rowspan="2">Grupo</td><td>A</td></tr>' +
    '<tr><td>B</td></tr><tr><td></td><td></td><td></td></tr></table>'
  expect(convert(source, 'tabs').map(p => p.textContent)).toEqual(['Grupo\t\tA', '\t\tB', '\t\t'])
  const options = { columnSeparator: ',', rowSeparator: ' / ', skipEmpty: true }
  expect(convert(source, 'custom', options)[0].textContent).toBe('Grupo,A / B')
  expect(convert(source, 'custom', { ...options, byColumn: true })[0].textContent).toBe('Grupo / A,B')
})

it('não cria um resultado em branco quando não sobra nenhum campo com texto', () => {
  expect(convert('| Título |\n| --- |', 'labels')).toEqual([])
  expect(convert('<table><tr><td><p><br></p></td><td></td></tr></table>', 'tabs')).toEqual([])
})
