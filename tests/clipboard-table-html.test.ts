import { describe, expect, it } from 'vitest'
import { normalizeClipboardTables } from '../src/editor/clipboard-table-html'
import { inlineClipboardTableRules } from '../src/editor/clipboard-table-styles'
import { normalizeTableColor } from '../src/shared/cell-color'
import { sanitizeClipboardHTML } from '../src/editor/schema'

function paste(html: string, available?: number) {
  const template = document.createElement('template')
  template.innerHTML = inlineClipboardTableRules(html)
  normalizeClipboardTables(template.content, available)
  return template.content
}

function widths(table: Element) {
  return Array.from(table.querySelectorAll('tr'), row => Array.from(row.cells, cell => cell.dataset.colwidth || null))
}

describe('dimensões HTML de tabelas coladas', () => {
  it('encaixa a distribuição percentual do Joplin e prioriza a altura de cada linha', () => {
    const weights = [3.17219, 8.29937, 16.173, 14.4016, 9.23318, 7.74134, 16.8022]
    const row = weights.map(pct => '<td style="width:' + pct + '%;height:200px">Dado</td>').join('')
    const [first, ...rest] = [77.23, 101.23, 101.23, 125.22]
    const html = '<table style="width:100.048%;height:1691.63px"><tr style="height:' + first + 'px">' + row +
      '</tr>' + rest.map(height => '<tr style="height:' + height + 'px"><td>Outra</td></tr>').join('') + '</table>'
    const table = paste(html, 720).querySelector('table')!
    const values = widths(table)[0].map(Number)
    const total = weights.reduce((a, b) => a + b)
    expect(values.reduce((a, b) => a + b)).toBe(720)
    values.forEach((value, i) => expect(Math.abs(value - 720 * weights[i] / total)).toBeLessThan(1))
    expect(Array.from(table.rows, r => r.dataset.rowHeight)).toEqual(['77', '101', '101', '125'])
    expect(widths(table)[1][0]).toBe(String(values[0]))
  })

  it('reserva as medidas absolutas e distribui apenas o restante entre colunas percentuais ou mescladas', () => {
    const table = paste('<table width="600"><colgroup><col width="1in"><col span="2" width="20%"></colgroup>' +
      '<tr><th colspan="3">Título</th></tr><tr><td>A</td><td>B</td><td>C</td></tr></table>', 800).querySelector('table')!
    expect(widths(table)).toEqual([['96,252,252'], ['96', '252', '252']])

    const merged = paste('<table><tr><td rowspan="2" style="height:72pt">A</td><td colspan="2" width="250">Par</td></tr>' +
      '<tr height="24pt"><td style="width:3pc">B</td><td>C</td></tr></table>').querySelector('table')!
    expect(widths(merged)).toEqual([[null, '48,202'], ['48', '202']])
    expect(Array.from(merged.rows, r => r.dataset.rowHeight)).toEqual(['64', '32'])
  })

  it('usa a largura declarada para preencher colunas sem medidas e limita tabelas mais largas que a nota', () => {
    const html = '<table width="10in"><colgroup width="60" span="2"></colgroup>' +
      '<tr><td>A</td><td>B</td><td>C</td></tr></table>'
    expect(widths(paste(html, 1000).querySelector('table')!)[0]).toEqual(['60', '60', '840'])
    expect(widths(paste(html, 480).querySelector('table')!)[0]).toEqual(['30', '30', '420'])
  })

  it('retém as dimensões parciais de fatias internas, e deixa tabelas sem medidas em layout automático', () => {
    const native = '<table data-pm-slice="0 0 []" data-table-width="720"><tr data-row-height="50"><th colspan="2" data-colwidth="0,120">Título</th></tr>' +
      '<tr><td data-colwidth="70">Nome</td><td>Outro</td></tr></table>'
    const table = paste(native).querySelector('table')!
    expect(widths(table)).toEqual([['0,120'], ['70', null]])
    expect(table.dataset.tableWidth).toBe('720')
    expect(table.rows[0].dataset.rowHeight).toBe('50')
    const plain = paste('<table><tr><td>A</td><td>Texto mais longo</td></tr></table>', 580).querySelector('table')!
    expect(widths(plain)).toEqual([[null, null]])
    expect(plain.rows[0].dataset.rowHeight).toBeUndefined()
    expect(plain.dataset.tableWidth).toBeUndefined()
  })

  it('separa a largura da tabela das larguras automáticas das colunas', () => {
    for (const [attr, result] of [['width="720"', '600'], ['style="width:75%"', '450'], ['width="420"', '420'],
      ['data-table-width="-7"', undefined]] as const) {
      const table = paste('<table ' + attr + '><tr><td>ID</td><td>Descrição detalhada</td></tr></table>', 600).querySelector('table')!
      expect(table.dataset.tableWidth).toBe(result)
      expect(widths(table)).toEqual([[null, null]])
    }
  })

  it('ao reduzir evita converter larguras subpíxel em automáticas e respeita o teto após arredondar', () => {
    const inflate = '<table><tr><td width="10000">A</td><td width="1">B</td></tr></table>'
    expect(widths(paste(inflate, 600).querySelector('table')!)).toEqual([['599', '1']])
    const fraction = '<table><colgroup><col span="3" style="width:32.6px"></colgroup>' +
      '<tr><td>A</td><td>B</td><td>C</td></tr></table>'
    expect(widths(paste(fraction, 98).querySelector('table')!)).toEqual([['33', '32', '33']])
  })

  it('rejeita valores CSS sem base e resolve tamanhos percentuais dentro de uma célula de largura conhecida', () => {
    const html = '<table width="400"><tr><td width="25%">A</td><td>' +
      '<table width="50%"><tr><td>X</td><td>Y</td></tr></table></td></tr></table>'
    const tables = paste(html, 700).querySelectorAll('table')
    expect(tables[0].rows[0].cells[1].dataset.colwidth).toBe('300')
    expect(tables[1].dataset.tableWidth).toBe('150')
    expect(widths(tables[1])).toEqual([[null, null]])
    const invalid = paste('<table><tr><td width="80%">A</td>' +
      '<td style="width:var(--externa)" height="-20">B</td></tr></table>').querySelector('table')!
    expect(widths(invalid)).toEqual([[null, null]])
    expect(invalid.rows[0].dataset.rowHeight).toBeUndefined()
  })

  it('usa max-width e completa colunas percentuais sem uma largura explícita da tabela', () => {
    const fluid = '<table><colgroup><col width="25%"><col></colgroup><tr><td>A</td><td>B</td></tr></table>'
    expect(widths(paste(fluid, 800).querySelector('table')!)[0]).toEqual(['200', '600'])
    const capped = '<table style="width:1200px;max-width:75%"><tr><td width="25%">A</td><td>B</td></tr></table>'
    expect(widths(paste(capped, 800).querySelector('table')!)[0]).toEqual(['150', '450'])
    const maxOnly = '<style>.dados {max-inline-size:20pc}</style><table class="dados"><tr><td>A</td><td>Descrição</td></tr></table>'
    const auto = paste(maxOnly, 800).querySelector('table')!
    expect(auto.dataset.tableWidth).toBe('320')
    expect(widths(auto)[0]).toEqual([null, null])
    expect(paste(maxOnly, 300).querySelector('table')!.dataset.tableWidth).toBeUndefined()
    const narrow = '<table><tr><td width="80">A</td><td>B</td><td>C</td></tr></table>'
    expect(widths(paste(narrow, 300).querySelector('table')!)[0]).toEqual(['71', '115', '114'])
  })

  it('resolve as camadas de fundo, transparência e linha/coluna de origem de células mescladas', () => {
    const fragment = paste('<table bgcolor="dddddd"><colgroup bgcolor="#abc"><col span="2" style="background:navy"><col></colgroup>' +
      '<thead style="background:#001122"><tr><th colspan="4">Título</th></tr></thead><tbody>' +
      '<tr><td rowspan="2">A</td><td>B</td><td>C</td><td>D</td></tr>' +
      '<tr bgcolor="red"><td style="background:rgba(0,0,255,.5)">E</td>' +
      '<td bgcolor="white" style="background:transparent">F</td><td bgcolor="#ddd">G</td></tr></tbody></table>')
    const colors = [...fragment.querySelectorAll<HTMLElement>('td,th')].map(cell => normalizeTableColor(cell.style.backgroundColor))
    expect(colors).toEqual(['#001122', '#000080', '#000080', '#aabbcc', '#dddddd', '#7f0080', '#ff0000', '#dddddd'])
  })

  it('lê regras de classe, especificidade, !important e zebrado que vieram no HTML', () => {
    const html = '<style>.grid .a {background:#bbb; width:120px} .a {background:#ccc; width:240px}' +
      'tbody > tr:nth-child(even) {background:#bed} #lote .b {background:red !important} .b {background:blue !important}' +
      '</style><table class="grid" id="lote"><tbody><tr><td class="a">A</td><td class="a" style="background:black">B</td></tr>' +
      '<tr><td class="b" style="background:white">C</td><td>D</td></tr></tbody></table>'
    const table = paste(html, 600).querySelector('table')!
    expect(widths(table)[0]).toEqual(['120', '120'])
    expect([...table.querySelectorAll('td')].map(cell => normalizeTableColor(cell.style.backgroundColor)))
      .toEqual(['#bbbbbb', '#000000', '#ff0000', '#bbeedd'])
  })

  it('traz só a cor literal e as medidas das regras de tabela pela colagem normal', () => {
    const html = '<style>.a{background-image:url(https://example.org/imagem);background-color:#123456 !important;width:95px;position:fixed}' +
      'div{font-size:85px}.b{background:var(--externa)}</style><div class="a">Legenda</div>' +
      '<table bgcolor="thistle"><tr><td class="a" onclick="void 0">A</td><td class="b">B</td></tr></table>'
    const result = sanitizeClipboardHTML(html, { block: 640 })
    const template = document.createElement('template')
    template.innerHTML = result
    const cells = [...template.content.querySelectorAll('td')]
    expect(cells.map(cell => normalizeTableColor(cell.style.backgroundColor))).toEqual(['#123456', '#d8bfd8'])
    expect(cells[0].dataset.colwidth).toBe('95')
    expect(result).not.toMatch(/onclick|example\.org|<style|bgcolor|position|externa|85px|class=/i)
  })
})
