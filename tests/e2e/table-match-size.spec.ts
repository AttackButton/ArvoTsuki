import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const matchWidth = /Usar esta largura em todas as colunas/
const matchHeight = /Usar esta altura em todas as linhas/

async function openTable(page: Page, html: string, pageZoom = 100) {
  const id = await page.evaluate(async ({ html, pageZoom }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Antes\n\n' + html + '\n\nDepois', (await api.readPage(id)).revision)
    await api.setPreferences({ pageZoom })
    return id
  }, { html, pageZoom })
  await page.reload()
  const table = page.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('table')
  const rows = table.locator('tr')
  const heights = () => rows.evaluateAll(items => items.map(row => Number(row.getAttribute('data-row-height'))))
  const widths = () => rows.last().locator('td').evaluateAll(items => items.map(cell => Number(cell.getAttribute('data-colwidth'))))
  await table.locator('td').first().click()
  await page.evaluate(() => document.fonts.ready)
  return { id, table, rows, heights, widths }
}

async function command(cell: Locator, name: RegExp, position?: { x: number; y: number }) {
  await cell.click({ button: 'right', position })
  await cell.page().locator('.popup').getByRole('button', { name }).click()
}

test('usa a célula clicada, atualiza a mesclagem, desfaz cada medida e conserva as duas ao reabrir', async ({ page }) => {
  const { id, table, rows, heights, widths } = await openTable(page, '<table>' +
    '<tr data-row-height="48"><th colspan="2" data-colwidth="90,140">Grupo</th><th data-colwidth="170">Outro</th></tr>' +
    '<tr data-row-height="66"><td data-colwidth="90">A</td><td data-colwidth="140">B</td><td data-colwidth="170">C</td></tr>' +
    '<tr data-row-height="54"><td data-colwidth="90">D</td><td data-colwidth="140">E</td><td data-colwidth="170">F</td></tr></table>')
  const header = table.locator('th').first()
  // The pointer is over the second column of a two-column heading.
  await command(header, matchWidth, { x: 160, y: 20 })
  await expect(header).toHaveAttribute('data-colwidth', '140,140')
  expect(await widths()).toEqual([140, 140, 140])
  expect(await heights()).toEqual([48, 66, 54])
  await command(rows.last().locator('td').first(), matchHeight)
  await expect.poll(heights).toEqual([54, 54, 54])
  await page.keyboard.press('Control+z')
  await expect.poll(heights).toEqual([48, 66, 54])
  expect(await widths()).toEqual([140, 140, 140])
  await page.keyboard.press('Control+z')
  await expect(header).toHaveAttribute('data-colwidth', '90,140')
  expect(await widths()).toEqual([90, 140, 170])
  await page.keyboard.press('Control+y')
  await page.keyboard.press('Control+y')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
    .toMatch(/data-row-height="54"[^>]*><th[^>]*data-colwidth="140,140"/)
  await page.reload()
  await expect(header).toHaveAttribute('colspan', '2')
  expect(await widths()).toEqual([140, 140, 140])
  expect(await heights()).toEqual([54, 54, 54])
  await expect(table.locator('td')).toHaveText([...'ABCDEF'])
})

test('com zoom, o menu pelo teclado usa os pixels da coluna e da linha automáticas', async ({ page }) => {
  const { table, heights, widths } = await openTable(page, '<table>' +
    '<tr><td>A</td><td>B</td><td>C</td></tr>' +
    '<tr><td>D</td><td>Direito administrativo<br>Atos<br>Serviços</td><td>F</td></tr>' +
    '<tr><td>G</td><td>H</td><td>I</td></tr></table>', 130)
  const reference = table.locator('td').nth(4)
  await reference.click()
  const { width, height } = await reference.evaluate(cell => {
    const rect = cell.getBoundingClientRect()
    return { width: Math.round(rect.width / cell.currentCSSZoom), height: Math.round(rect.height / cell.currentCSSZoom) }
  })
  await page.keyboard.press('Shift+F10')
  await page.locator('.popup').getByRole('button', { name: matchHeight }).click()
  await expect.poll(heights).toEqual([height, height, height])
  await command(reference, matchWidth)
  await expect.poll(widths).toEqual([width, width, width])
  await page.keyboard.press('Control+z')
  await expect(table.locator('[data-colwidth]')).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(table.locator('[data-row-height]')).toHaveCount(0)
})

const sizedRows = [44, 54, 64].map((height, r) =>
  '<tr data-row-height="' + height + '">' + [90, 140, 170].map((width, c) =>
    '<td data-colwidth="' + width + '">' + r + '-' + c + '</td>').join('') + '</tr>').join('')

async function alternate(table: Locator, axis: 'row' | 'column') {
  await command(table.locator('td').first(), /Selecionar linhas ou colunas…/)
  const dialog = table.page().getByRole('dialog', { name: 'Selecionar linhas ou colunas' })
  await dialog.getByLabel('Aplicar em').selectOption(axis)
  await dialog.getByLabel('Padrão').selectOption('odd')
  await dialog.getByRole('button', { name: 'Selecionar', exact: true }).click()
  await expect(table.locator('.selectedCell')).toHaveCount(6)
}

test('nas faixas alternadas, só as selecionadas recebem a medida da faixa clicada', async ({ page }) => {
  const { table, heights, widths } = await openTable(page, '<table>' + sizedRows + '</table>')
  for (const axis of ['row', 'column'] as const) {
    await alternate(table, axis)
    await command(table.locator('td').last(), axis === 'row'
      ? /Usar esta altura nas linhas selecionadas/ : /Usar esta largura nas colunas selecionadas/)
    if (axis === 'row') await expect.poll(heights).toEqual([64, 54, 64])
    else await expect.poll(widths).toEqual([170, 140, 170])
    await page.keyboard.press('Control+z')
    await expect.poll(heights).toEqual([44, 54, 64])
    await expect.poll(widths).toEqual([90, 140, 170])
  }
})

test('restaura o tamanho automático da tabela inteira com seleção parcial e desfaz em um passo', async ({ page }) => {
  const { id, table, heights, widths } = await openTable(page,
    '<table data-table-width="400" data-table-indent="2">' + sizedRows + '</table>')
  await alternate(table, 'column')
  await command(table.locator('td').last(), /Restaurar tamanho automático da tabela/)
  async function expectAutomatic() {
    await expect(table).toHaveAttribute('data-auto-layout', '')
    await expect(table).not.toHaveAttribute('data-table-width')
    await expect(table.locator('[data-colwidth], [data-row-height]')).toHaveCount(0)
    await expect(table).toHaveAttribute('data-table-indent', '2')
    await expect(table.locator('td').nth(4)).toHaveText('1-1')
  }
  await expectAutomatic()
  await page.keyboard.press('Control+z')
  await expect(table).toHaveAttribute('data-table-width', '400')
  expect(await heights()).toEqual([44, 54, 64])
  expect(await widths()).toEqual([90, 140, 170])
  await page.keyboard.press('Control+y')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
    .not.toMatch(/data-(table-width|row-height|colwidth)/)
  await page.reload()
  await expectAutomatic()
})

test('a restauração libera o espaço retido ao apagar texto e respeita a altura do conteúdo', async ({ page }) => {
  const { table, rows } = await openTable(page,
    '<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>Um<br>Dois<br>Três<br>Quatro</td></tr></table>')
  const first = table.locator('td').first()
  const width = async () => (await first.boundingBox())!.width
  const original = await width()
  await first.click()
  await page.keyboard.press('End')
  await page.keyboard.insertText('M'.repeat(16))
  await expect.poll(() => table.locator('col').first().evaluate(col =>
    parseFloat(col.style.getPropertyValue('--column-floor')))).toBeGreaterThan(original + 40)
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('Backspace')
  await expect(first).toHaveText('')
  expect(await width()).toBeGreaterThan(original + 40)
  await command(first, matchHeight)
  const tall = async () => (await rows.last().boundingBox())!.height > (await rows.first().boundingBox())!.height
  expect(await tall()).toBe(true)
  await command(first, /Restaurar tamanho automático da tabela/)
  await expect.poll(width).toBeLessThan(original + 2)
  expect(await tall()).toBe(true)
  await expect(table.locator('[data-row-height], [data-colwidth]')).toHaveCount(0)
  await expect(table.locator('td').last()).toHaveText('UmDoisTrêsQuatro')
})
