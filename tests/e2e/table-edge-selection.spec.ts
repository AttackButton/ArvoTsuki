import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openTable(page: Page, options: { wide?: boolean; tall?: boolean; header?: boolean } = {}) {
  await page.evaluate(async ({ wide, tall, header }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const widths = wide ? [900, 130, 160] : [90, 130, 160]
    const data = header ? ['ABC', 'DEF', 'GHI', 'JKL', 'MNO', 'PQR'] : ['ABC', 'DEF', 'GHI']
    const rows = data.map((row, r) => {
      const tag = header && r === 0 ? 'th' : 'td'
      const start = tall && r === 1 ? '<tr data-row-height="240">' : '<tr>'
      return start + [...row].map((text, i) =>
        '<' + tag + ' data-colwidth="' + widths[i] + '">' + text + '</' + tag + '>').join('') + '</tr>'
    })
    await api.savePage(id, 'Antes\n\n<table>' + rows.join('') + '</table>\n\nDepois', (await api.readPage(id)).revision)
    await api.setPreferences({ pageZoom: 130 })
  }, options)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const wrapper = editor.locator('.tableWrapper').first()
  const cells = wrapper.locator('td, th')
  await expect(cells).toHaveCount(options.header ? 18 : 9)
  const selected = wrapper.locator('.selectedCell')
  async function edge(axis: 'linha' | 'coluna', number: number) {
    const column = axis === 'coluna'
    const box = (await cells.nth((number - 1) * (column ? 1 : 3)).boundingBox())!
    const x = box.x + (column ? box.width / 2 : 1)
    const y = box.y + (column ? 1 : box.height / 2)
    await page.mouse.move(x, y)
    const arrow = wrapper.getByRole('button', { name: 'Selecionar ' + axis + ' ' + number, exact: true })
    await expect(arrow).toBeInViewport()
    return { arrow, x, y }
  }
  async function copyGrid() {
    await selected.first().click({ button: 'right' })
    await page.locator('.popup').getByRole('button', { name: 'Copiar seleção como tabela', exact: true }).click()
  }
  return { editor, wrapper, cells, selected, edge, copyGrid }
}

test('com zoom, as setas ficam fora da tabela e seguem o ponteiro na coluna e na linha alta', async ({ page }) => {
  const { wrapper, edge, selected, cells } = await openTable(page, { tall: true })
  const table = wrapper.locator('table')
  const grid = (await table.boundingBox())!
  for (const axis of ['linha', 'coluna'] as const) {
    const { arrow, x, y } = await edge(axis, 2)
    const row = axis === 'linha'
    const pointerX = row ? x : x - 35
    const pointerY = row ? y + 100 : y
    await page.mouse.move(pointerX, pointerY, { steps: 5 })
    await expect(arrow).toBeInViewport({ ratio: .99 })
    const glyph = await arrow.evaluate(el => {
      const style = getComputedStyle(el, '::after')
      return [parseFloat(style.width), parseFloat(style.height)]
    })
    for (const size of glyph) expect(size).toBeCloseTo(12, 1)
    const box = (await arrow.boundingBox())!
    expect(box.width).toBeCloseTo(16 * 1.3, 1)
    expect(box.height).toBeCloseTo(16 * 1.3, 1)
    const gap = row ? grid.x - box.x - box.width : grid.y - box.y - box.height
    expect(gap).toBeGreaterThanOrEqual(-.1)
    expect(gap).toBeLessThan(2)
    expect(Math.abs(row ? box.y + box.height / 2 - pointerY : box.x + box.width / 2 - pointerX)).toBeLessThan(2)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 })
    expect(await arrow.evaluate(button => button.matches(':hover'))).toBe(true)
    await expect(arrow).toHaveCSS('cursor', 'none')
    await expect(arrow).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await arrow.click()
    await expect(selected).toHaveText(row ? [...'DEF'] : [...'BEH'])
    expect(await table.boundingBox()).toEqual(grid)
  }
  const tall = (await cells.nth(3).boundingBox())!
  const x = tall.x + 1
  for (const y of [tall.y + 12, tall.y + tall.height - 12]) {
    await page.mouse.move(x, y)
    const arrow = wrapper.getByRole('button', { name: 'Selecionar linha 2', exact: true })
    const box = (await arrow.boundingBox())!
    expect(Math.abs(box.y + box.height / 2 - y)).toBeLessThan(2)
  }
})

test('a seta substitui o cursor na borda e um novo clique simples desmarca a faixa', async ({ page }) => {
  const { cells, selected, edge } = await openTable(page, { tall: true })
  const text = cells.nth(4).locator('p')
  for (const axis of ['linha', 'coluna'] as const) {
    const { arrow, x, y } = await edge(axis, 2)
    const cursor = await page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, [x, y])
    expect(cursor).toBe('none')
    await page.mouse.click(x, y)
    await expect(selected).toHaveText(axis === 'linha' ? [...'DEF'] : [...'BEH'])
    await text.hover()
    await expect(arrow).toBeHidden()
    await expect(text).not.toHaveCSS('cursor', 'none')
    // A different point on the same track makes this a separate click.
    await page.mouse.move(axis === 'linha' ? x : x + 40, axis === 'linha' ? y + 40 : y)
    await expect(arrow).toBeVisible()
    await page.mouse.down()
    await page.mouse.up()
    await expect(selected).toHaveCount(0)
  }
  await expect(cells).toHaveText([...'ABCDEFGHI'])
})

test('o clique simples numa seleção mista isola a faixa antes de permitir desmarcá-la', async ({ page }) => {
  const { selected, edge } = await openTable(page, { tall: true })
  await (await edge('linha', 2)).arrow.click()
  await (await edge('coluna', 2)).arrow.click({ modifiers: ['Control'] })
  await expect(selected).toHaveText([...'BDEFH'])
  const { arrow, x, y } = await edge('linha', 2)
  await arrow.click()
  await expect(selected).toHaveText([...'DEF'])
  await page.mouse.move(x, y + 40)
  await arrow.click()
  await expect(selected).toHaveCount(0)
})

test('clicar na parte da seta que passa da divisória mantém a faixa indicada pela ponta', async ({ page }) => {
  const { wrapper, cells, selected } = await openTable(page)
  const first = (await cells.first().boundingBox())!
  await page.mouse.move(first.x + first.width - 3, first.y + 1)
  const column = wrapper.getByRole('button', { name: 'Selecionar coluna 1', exact: true })
  const box = (await column.boundingBox())!
  await page.mouse.click(first.x + first.width + 2, box.y + box.height / 2)
  await expect(selected).toHaveText([...'ADG'])
  await page.mouse.move(first.x + 1, first.y + first.height - 3)
  const row = wrapper.getByRole('button', { name: 'Selecionar linha 1', exact: true })
  const side = (await row.boundingBox())!
  await page.mouse.click(side.x + side.width / 2, first.y + first.height + 2)
  await expect(selected).toHaveText([...'ABC'])
})

for (const axis of ['coluna', 'linha'] as const) {
  test('duplo clique na ' + axis + ' alterna a seleção e Ctrl+V cola uma tabela compacta', async ({ page, app }) => {
    const { editor, selected, edge, cells, copyGrid } = await openTable(page)
    const { arrow } = await edge(axis, 3)
    const items = axis === 'coluna' ? [...'CFI'] : [...'GHI']
    const expected = axis === 'coluna' ? [[...'AC'], [...'DF'], [...'GI']] : [[...'ABC'], [...'GHI']]
    await arrow.click()
    await expect(selected).toHaveText(items)
    await arrow.dblclick()
    await expect(selected).toHaveText(expected.flat())
    await copyGrid()
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText()))
      .toBe(expected.map(row => row.join('\t')).join('\n'))
    await (await edge(axis, 3)).arrow.dblclick()
    await expect(selected).toHaveText(items)

    await editor.getByText('Depois', { exact: true }).click()
    await expect(arrow).toBeHidden()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Control+v')
    const tables = editor.locator('table')
    await expect(tables).toHaveCount(2)
    const rows = tables.last().locator('tr')
    await expect(rows).toHaveCount(expected.length)
    for (const [i, row] of expected.entries()) await expect(rows.nth(i).locator('td, th')).toHaveText(row)
    await expect(cells).toHaveText([...'ABCDEFGHI'])
  })
}

test('a seleção alternada percorre ambos os sentidos e só inclui o cabeçalho quando solicitado', async ({ page }) => {
  const { selected, edge } = await openTable(page, { header: true })
  await (await edge('linha', 3)).arrow.dblclick()
  await expect(selected).toHaveText([...'GHIMNO'])
  const { arrow } = await edge('linha', 1)
  await arrow.click({ modifiers: ['Control'] })
  await expect(selected).toHaveText([...'ABCGHIMNO'])
  await arrow.click()
  await expect(selected).toHaveText([...'ABC'])
  await arrow.dblclick()
  await expect(selected).toHaveText([...'ABCGHIMNO'])
  await (await edge('linha', 4)).arrow.dblclick()
  await expect(selected).toHaveText([...'DEFJKLPQR'])
})

test('Ctrl+duplo clique combina linhas e colunas alternadas e retira cada grupo sem perder os cruzamentos', async ({ page }) => {
  const { selected, edge, cells } = await openTable(page, { header: true })
  const toggle = async (axis: 'linha' | 'coluna', index: number) =>
    (await edge(axis, index)).arrow.dblclick({ modifiers: ['Control'] })
  await (await edge('linha', 3)).arrow.dblclick()
  await expect(selected).toHaveText([...'GHIMNO'])
  await toggle('coluna', 3)
  await expect(selected).toHaveText([...'ACDFGHIJLMNOPR'])
  await toggle('linha', 5)
  await expect(selected).toHaveText([...'ACDFGIJLMOPR'])
  await toggle('linha', 3)
  await expect(selected).toHaveText([...'ACDFGHIJLMNOPR'])
  await toggle('coluna', 1)
  await expect(selected).toHaveText([...'GHIMNO'])
  await toggle('linha', 3)
  await expect(selected).toHaveCount(0)
  await expect(cells).toHaveText([...'ABCDEFGHIJKLMNOPQR'])
})

test('Ctrl+duplo clique completa um grupo parcial e preserva o cabeçalho e as faixas avulsas', async ({ page }) => {
  const { selected, edge } = await openTable(page, { header: true })
  await (await edge('coluna', 2)).arrow.click()
  for (const index of [1, 2, 3]) await (await edge('linha', index)).arrow.click({ modifiers: ['Control'] })
  await expect(selected).toHaveText([...'ABCDEFGHIKNQ'])
  const { arrow } = await edge('linha', 3)
  await arrow.dblclick({ modifiers: ['Control'] })
  await expect(selected).toHaveText([...'ABCDEFGHIKMNOQ'])
  await arrow.dblclick({ modifiers: ['Control'] })
  await expect(selected).toHaveText([...'ABCDEFHKNQ'])
})

test('o indicador do canto superior esquerdo permite selecionar e copiar a tabela inteira', async ({ page, app }) => {
  const { selected, cells, wrapper } = await openTable(page)
  await cells.first().hover({ position: { x: 1, y: 1 } })
  await expect(wrapper).toHaveAttribute('data-table-corner')
  await page.mouse.down()
  await page.mouse.up()
  await expect(selected).toHaveCount(9)
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('A\tB\tC\nD\tE\tF\nG\tH\tI')
  await cells.last().hover()
  await expect(wrapper).not.toHaveAttribute('data-table-corner')
})

test('o arraste pelas setas percorre os dois eixos e Ctrl e Shift ajustam a seleção', async ({ page }) => {
  const { selected, edge } = await openTable(page)
  for (const axis of ['linha', 'coluna'] as const) {
    const end = await edge(axis, 2)
    await edge(axis, 3)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 5 })
    await expect(selected).toHaveText(axis === 'linha' ? [...'DEFGHI'] : [...'BCEFHI'])
    await page.mouse.up()
    await expect(selected).toHaveCount(6)
  }
  await (await edge('linha', 1)).arrow.click()
  await (await edge('linha', 3)).arrow.click({ modifiers: ['Control'] })
  await expect(selected).toHaveText([...'ABCGHI'])
  await (await edge('linha', 3)).arrow.click({ modifiers: ['Shift'] })
  await expect(selected).toHaveCount(9)
})

test('Ctrl+clique na seta soma outra linha à escolhida com Ctrl+T e permite desfazer e refazer', async ({ page }) => {
  const { cells, selected, edge } = await openTable(page)
  await cells.first().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Backspace')
  await expect(cells.first()).toHaveText('')
  await page.keyboard.press('Control+t')
  await expect(selected).toHaveText([''])
  await page.keyboard.press('Control+t')
  await expect(selected).toHaveText(['', 'B', 'C'])
  await (await edge('linha', 3)).arrow.click({ modifiers: ['Control'] })
  await expect(selected).toHaveText(['', 'B', 'C', 'G', 'H', 'I'])
  await page.keyboard.press('Control+z')
  await expect(selected).toHaveText(['', 'B', 'C'])
  await page.keyboard.press('Control+y')
  await expect(selected).toHaveText(['', 'B', 'C', 'G', 'H', 'I'])
  await (await edge('linha', 1)).arrow.click({ modifiers: ['Control'] })
  await expect(selected).toHaveText([...'GHI'])
})

test('a célula escolhida com Ctrl+T sobrevive à retirada das faixas que a cobrem', async ({ page, app }) => {
  const { cells, selected, edge, copyGrid } = await openTable(page)
  const toggle = async (axis: 'linha' | 'coluna', index: number) =>
    (await edge(axis, index)).arrow.click({ modifiers: ['Control'] })
  await cells.nth(4).click()
  // A filled cell first selects the text and then the cell itself.
  await page.keyboard.press('Control+t')
  await page.keyboard.press('Control+t')
  await expect(selected).toHaveText(['E'])
  await toggle('linha', 1)
  await expect(selected).toHaveText([...'ABCE'])
  await toggle('coluna', 3)
  await expect(selected).toHaveText([...'ABCEFI'])
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('A\nB\nC\nE\nF\nI')
  await copyGrid()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('A\tB\tC\n\tE\tF\n\t\tI')
  await toggle('linha', 1)
  await expect(selected).toHaveText([...'CEFI'])
  await toggle('linha', 2)
  await toggle('coluna', 3)
  await expect(selected).toHaveText([...'DEF'])
  await toggle('linha', 2)
  await expect(selected).toHaveText(['E'])
  await toggle('coluna', 1)
  await expect(selected).toHaveText([...'ADEG'])
  await page.keyboard.press('Delete')
  await expect(cells).toHaveText(['', 'B', 'C', '', '', 'F', '', 'H', 'I'])
  await page.keyboard.press('Control+z')
  await expect(cells).toHaveText([...'ABCDEFGHI'])
})

test('Ctrl+duplo clique e Ctrl+arraste estendem a seleção do teclado em um passo cada', async ({ page }) => {
  const { cells, selected, edge } = await openTable(page)
  await cells.nth(4).click()
  await page.keyboard.press('Control+Shift+t')
  await expect(selected).toHaveText(['E'])
  await (await edge('linha', 1)).arrow.dblclick({ modifiers: ['Control'] })
  await expect(selected).toHaveText([...'ABCEGHI'])
  await page.keyboard.press('Control+z')
  await expect(selected).toHaveText(['E'])
  await page.keyboard.press('Control+Shift+t')
  await expect(selected).toHaveText([...'BEH'])
  const last = await edge('linha', 3)
  const middle = await edge('linha', 2)
  const first = await edge('linha', 1)
  await first.arrow.hover()
  await page.keyboard.down('Control')
  await page.mouse.down()
  await page.mouse.move(last.x, last.y, { steps: 6 })
  await expect(selected).toHaveCount(9)
  await page.mouse.move(middle.x, middle.y, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Control')
  await expect(selected).toHaveText([...'ABCDEFH'])
  await page.keyboard.press('Control+z')
  await expect(selected).toHaveText([...'BEH'])
})

test('Ctrl+clique combina os eixos e mantém os cruzamentos ao retirar linhas e colunas', async ({ page, app }) => {
  const { selected, edge, cells, copyGrid } = await openTable(page)
  const toggle = async (axis: 'linha' | 'coluna', index: number) =>
    (await edge(axis, index)).arrow.click({ modifiers: ['Control'] })
  await (await edge('linha', 1)).arrow.click()
  await toggle('linha', 3)
  await toggle('coluna', 2)
  await expect(selected).toHaveText([...'ABCEGHI'])
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('A\nB\nC\nE\nG\nH\nI')
  await copyGrid()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('A\tB\tC\n\tE\t\nG\tH\tI')
  await toggle('linha', 1)
  await expect(selected).toHaveText([...'BEGHI'])
  await toggle('coluna', 3)
  await expect(selected).toHaveText([...'BCEFGHI'])
  await toggle('coluna', 2)
  await expect(selected).toHaveText([...'CFGHI'])
  await page.keyboard.press('Escape')
  await expect(selected).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(selected).toHaveText([...'CFGHI'])
  await toggle('coluna', 3)
  await expect(selected).toHaveText([...'GHI'])
  await toggle('linha', 3)
  await expect(selected).toHaveCount(0)
  await expect(cells).toHaveText([...'ABCDEFGHI'])
})

test('Ctrl+arraste acrescenta uma faixa ao outro eixo e permite encurtá-la antes de soltar', async ({ page }) => {
  const { selected, edge, cells } = await openTable(page)
  await (await edge('linha', 2)).arrow.click()
  const end = await edge('coluna', 3)
  const middle = await edge('coluna', 2)
  const start = await edge('coluna', 1)
  await start.arrow.hover()
  await page.keyboard.down('Control')
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 6 })
  await expect(selected).toHaveCount(9)
  await page.mouse.move(end.x - 40, end.y)
  const box = (await end.arrow.boundingBox())!
  expect(Math.abs(box.x + box.width / 2 - (end.x - 40))).toBeLessThan(2)
  await expect(selected).toHaveCount(9)
  await page.mouse.move(middle.x, middle.y, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Control')
  await expect(selected).toHaveText([...'ABDEFGH'])
  await page.keyboard.press('Delete')
  await expect(cells).toHaveText(['', '', 'C', '', '', '', '', '', 'I'])
  await page.keyboard.press('Control+z')
  await expect(cells).toHaveText([...'ABCDEFGHI'])
  await (await edge('coluna', 1)).arrow.click()
  await expect(selected).toHaveText([...'ADG'])
})

test('na tabela rolada, a seta acompanha o ponteiro ao longo da mesma coluna', async ({ page }) => {
  const { selected, edge, wrapper } = await openTable(page, { wide: true })
  await wrapper.evaluate(el => { el.scrollLeft = el.scrollWidth })
  await expect.poll(() => wrapper.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
  const { arrow, x, y } = await edge('coluna', 3)
  const grid = (await wrapper.locator('table').boundingBox())!
  for (const pointerX of [x, x - 75, x + 75]) {
    await page.mouse.move(pointerX, y, { steps: 4 })
    const box = (await arrow.boundingBox())!
    expect(box.y + box.height).toBeCloseTo(grid.y, 0)
    expect(Math.abs(box.x + box.width / 2 - pointerX)).toBeLessThan(2)
  }
  await page.mouse.click(x - 40, y)
  await expect(selected).toHaveText([...'CFI'])
})

test('rolar a tabela sob o mouse parado mostra a seta da coluna que receberá o clique', async ({ page }) => {
  const { selected, edge, wrapper } = await openTable(page, { wide: true })
  await wrapper.evaluate(el => { el.scrollLeft = el.scrollWidth })
  const { x, y } = await edge('coluna', 3)
  await wrapper.evaluate(el => { el.scrollLeft -= 140 })
  const arrow = wrapper.getByRole('button', { name: 'Selecionar coluna 2', exact: true })
  await expect(arrow).toBeVisible()
  const box = (await arrow.boundingBox())!
  expect(Math.abs(box.x + box.width / 2 - x)).toBeLessThan(2)
  expect(await page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, [x, y])).toBe('none')
  await page.mouse.down()
  await page.mouse.up()
  await expect(selected).toHaveText([...'BEH'])
})

test('soltar o arraste dentro da tabela devolve o cursor ao texto', async ({ page }) => {
  const { selected, cells, edge, wrapper } = await openTable(page)
  await edge('coluna', 1)
  await page.mouse.down()
  const text = cells.nth(4).locator('p')
  const box = (await text.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect(selected).toHaveText([...'ABDEGH'])
  await expect(wrapper.locator('.table-edge-select')).toBeHidden()
  await expect(text).not.toHaveCSS('cursor', 'none')
})
