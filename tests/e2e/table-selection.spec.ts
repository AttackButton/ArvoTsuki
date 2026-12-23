import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openTable(page: Page, lastCell = 'D') {
  const id = await page.evaluate(async lastCell => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Antes\n\n<table><tr><th data-colwidth="90">A</th><th data-colwidth="160">B</th></tr>' +
      '<tr><td data-colwidth="90" style="background-color:#305a78"><p>C</p></td><td data-colwidth="160">' +
      lastCell + '</td></tr></table>\n\nDepois',
      (await api.readPage(id)).revision)
    return id
  }, lastCell)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor.locator('table')).toBeVisible()
  return { id, editor, table: editor.locator('table') }
}

test('o nível no menu acompanha o clique dentro de uma seleção que atravessa duas linhas da célula', async ({ page }) => {
  const { table } = await openTable(page, '<h4>Etapa</h4><p>Descrição</p>')
  const cell = table.locator('td').last()
  const menu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  const label = menu.getByRole('heading', { name: 'Título 4', exact: true })
  const selected = () => page.evaluate(() => getSelection()?.toString().replace(/\s+/g, ' '))
  for (const heading of [true, false]) {
    const line = cell.locator(heading ? 'h4' : 'p')
    await line.click()
    await page.keyboard.press(heading ? 'Home' : 'End')
    await page.keyboard.press(heading ? 'Shift+ArrowDown' : 'Shift+ArrowUp')
    await page.keyboard.press(heading ? 'Shift+End' : 'Shift+Home')
    await expect.poll(selected).toBe('Etapa Descrição')
    await line.click({ button: 'right', position: { x: 20, y: 12 } })
    await expect(menu).toBeVisible()
    await expect(label).toHaveCount(heading ? 1 : 0)
    await page.keyboard.press('Escape')
    await expect.poll(selected).toBe('Etapa Descrição')
  }
})

for (const [key, cells] of [
  ['Control+t', ['C', 'D']],
  ['Control+Shift+t', ['A', 'C']],
] as const) {
  test(`${key} amplia da célula à nota e permite copiar a faixa intermediária`, async ({ app, page }) => {
    const { editor, table } = await openTable(page)
    const selected = table.locator('.selectedCell')
    await table.locator('td').first().click()
    if (key === 'Control+t') {
      await page.keyboard.press(key)
      await expect.poll(() => editor.evaluate(() => getSelection()?.toString())).toBe('C')
      await expect(selected).toHaveCount(0)
    }
    await page.keyboard.press(key)
    await expect(selected).toHaveText(['C'])
    await page.keyboard.press(key)
    await expect(selected).toHaveText([...cells])
    await page.keyboard.press('Control+c')
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(cells.join('\n'))
    await page.keyboard.press(key)
    await expect(selected).toHaveCount(4)
    await page.keyboard.press(key)
    await expect(selected).toHaveCount(0)
    await expect.poll(() => editor.evaluate(() => getSelection()?.toString())).toMatch(/Antes[\s\S]*Depois/)
  })
}

test('Ctrl+T amplia da linha após Shift+Enter ao conteúdo com recuos e depois à célula da grade', async ({ page, app }) => {
  const { table } = await openTable(page, '<p>Início</p><p data-indent="1">Meio</p><p>Final</p>')
  const cell = table.locator('td').last()
  const selected = table.locator('.selectedCell')
  const selection = () => page.evaluate(() => getSelection()?.toString().replace(/\s+/g, ' ').trim())
  const html = () => app.evaluate(async ({ clipboard }) => (await (await clipboard.read())[0].getType('text/html')).text())
  await cell.getByText('Meio', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Enter')
  const line = 'Uma linha que ocupa mais de uma linha visual'
  await page.keyboard.type(line)
  await page.keyboard.press('Control+t')
  await expect.poll(selection).toBe(line)
  await expect(selected).toHaveCount(0)
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(line)

  await page.keyboard.press('Control+t')
  await expect.poll(selection).toBe('Início Meio ' + line + ' Final')
  await expect(selected).toHaveCount(0)
  await page.keyboard.press('Control+c')
  const content = await html()
  expect(content).not.toMatch(/<(table|tr|td|th)\b/i)
  expect(content).toContain('data-indent="1"')
  expect(content).toContain('Início')
  expect(content).toContain('Final')
  expect(content).toMatch(/Meio<br\b[^>]*>Uma linha/)

  await page.keyboard.press('Control+t')
  await expect(selected).toHaveCount(1)
  await expect(cell).toHaveClass(/selectedCell/)
  await app.evaluate(({ clipboard }) => clipboard.clear())
  await page.keyboard.press('Control+c')
  const blocks = await html()
  expect(blocks).not.toMatch(/<(table|tr|td|th)\b/i)
  expect(blocks).toContain('data-indent="1"')
  expect(blocks).toMatch(/Meio<br\b[^>]*>Uma linha/)
  await cell.click({ button: 'right' })
  await page.locator('.popup').getByRole('button', { name: 'Copiar seleção como tabela', exact: true }).click()
  const grid = await html()
  expect(grid).toMatch(/<table\b/i)
  expect(grid.match(/<td\b/gi)).toHaveLength(1)
  expect(grid).toContain(line)
})

test('Ctrl+T seleciona diretamente a célula vazia', async ({ page }) => {
  const { table } = await openTable(page, '')
  const cell = table.locator('td').last()
  await cell.click()
  await page.keyboard.press('Control+t')
  await expect(cell).toHaveClass(/selectedCell/)
  await expect(table.locator('.selectedCell')).toHaveCount(1)
})

test('copia a tabela sob o ponteiro ou pelo menu e mantém Ctrl+C restrito à seleção', async ({ app, page }) => {
  const { editor, table } = await openTable(page)
  const cells = table.locator('td')
  await cells.first().click()
  await cells.last().click({ modifiers: ['Shift'] })
  await expect(editor.locator('.selectedCell')).toHaveCount(2)
  await page.keyboard.press('Control+c')
  const clipboard = () => app.evaluate(({ clipboard }) => clipboard.readText())
  await expect.poll(clipboard).toBe('C\nD')
  const button = editor.getByRole('button', { name: 'Copiar tabela inteira', exact: true })
  await editor.locator(':scope > p').last().hover()
  await expect(button).toBeHidden()
  await table.locator('th').first().hover()
  await expect(button).toBeVisible()
  await expect(button).toHaveAttribute('title', 'Copiar tabela inteira')
  await expect(button.locator('svg')).toHaveCSS('width', '16px')
  const grid = (await table.boundingBox())!
  const corner = (await button.boundingBox())!
  expect(corner.x).toBeGreaterThanOrEqual(grid.x + grid.width)
  expect(corner.y + corner.height).toBeLessThanOrEqual(grid.y + 1)
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2, { steps: 10 })
  expect(await button.evaluate(node => node.matches(':hover'))).toBe(true)
  await page.mouse.click(corner.x + corner.width / 2, corner.y + corner.height / 2)
  await expect(button).toHaveAttribute('data-copy-state', 'copied')
  await expect(button).toHaveAttribute('title', 'Tabela copiada')
  await expect.poll(clipboard).toBe('A\tB\nC\tD')
  await expect(editor.locator('.selectedCell')).toHaveCount(2)
  const html = await app.evaluate(async ({ clipboard }) => (await (await clipboard.read())[0].getType('text/html')).text())
  expect(html).toContain('<colgroup>')
  expect(html).toContain('background-color')
  expect(html).not.toContain('table-copy-button')
  await expect(button).toHaveAttribute('data-copy-state', 'copy')
  await cells.first().click({ button: 'right' })
  await page.locator('.popup').getByRole('button', { name: 'Copiar tabela inteira', exact: true }).click()
  await editor.locator(':scope > p').last().click()
  await editor.press('End')
  await editor.press('Enter')
  await editor.press('Control+v')
  await expect(table).toHaveCount(2)
  await expect(table.last().locator('td').first()).toHaveCSS('background-color', 'rgb(48, 90, 120)')
  await expect(table.last().locator('th').last()).toHaveAttribute('data-colwidth', '160')
})

test('mantém a cópia acima da parte visível da tabela larga ao rolar com zoom', async ({ app, page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ pageZoom: 130 })
    await api.savePage(id, '<table><tr><td data-colwidth="900">A</td><td data-colwidth="900">B</td></tr></table>',
      (await api.readPage(id)).revision)
  })
  await page.reload()
  const wrapper = page.locator('.tiptap .tableWrapper')
  const button = wrapper.getByRole('button', { name: 'Copiar tabela inteira' })
  await expect(wrapper).toBeVisible()
  const viewport = (await wrapper.boundingBox())!
  const grid = (await wrapper.locator('table').boundingBox())!
  expect(grid.width).toBeGreaterThan(viewport.width)
  await page.mouse.move(viewport.x + 80, grid.y + grid.height / 2)
  await expect(button).toBeVisible()
  const initial = (await button.boundingBox())!
  expect(initial.y + initial.height).toBeLessThanOrEqual(grid.y + 1)
  expect(initial.x + initial.width).toBeCloseTo(viewport.x + viewport.width, 0)
  await wrapper.evaluate(el => { el.scrollLeft = 240 })
  await expect.poll(async () => (await button.boundingBox())?.x).toBeCloseTo(initial.x, 0)
  await button.click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('A\tB')
})

test('Tab move a tabela selecionada inteira, mantém a seleção e volta a navegar ao clicar numa célula', async ({ page }) => {
  const { id, editor, table } = await openTable(page)
  const left = () => table.evaluate(node => node.getBoundingClientRect().left)
  const origin = await left()
  await table.locator('td').first().click({ button: 'right' })
  await page.getByRole('button', { name: 'Selecionar tabela', exact: true }).click()
  await expect(editor.locator('.selectedCell')).toHaveCount(4)
  await page.keyboard.press('Tab')
  await expect(table).toHaveAttribute('data-table-indent', '1')
  expect(await left()).toBeGreaterThan(origin + 10)
  await page.keyboard.press('Tab')
  await expect(table).toHaveAttribute('data-table-indent', '2')
  await page.keyboard.press('Shift+Tab')
  await expect(table).toHaveAttribute('data-table-indent', '1')
  await page.keyboard.press('Control+z')
  await expect(table).toHaveAttribute('data-table-indent', '2')
  await expect(editor.locator('.selectedCell')).toHaveCount(4)
  await page.keyboard.press('Alt+ArrowUp')
  await expect(editor.locator(':scope > :first-child')).toHaveClass(/tableWrapper/)
  await expect(editor.locator('.selectedCell')).toHaveCount(4)
  await page.keyboard.press('Alt+ArrowDown')
  await expect(editor.locator(':scope > :first-child')).toHaveText('Antes')
  await page.keyboard.press('Alt+ArrowRight')
  await expect(table).toHaveAttribute('data-table-indent', '3')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(table).toHaveAttribute('data-table-indent', '2')
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
    .toContain('data-table-indent="2"')
  await page.reload()
  await expect(table).toHaveAttribute('data-table-indent', '2')
  await table.locator('th').first().click()
  await page.keyboard.press('Tab')
  await page.keyboard.type('X')
  await expect(table.locator('th').nth(1)).toContainText('X')
  await expect(table).toHaveAttribute('data-table-indent', '2')
})
