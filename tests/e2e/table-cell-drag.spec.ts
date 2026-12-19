import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const grid = ['ABC', 'DEF', 'GHI'].map(row =>
  '<tr>' + [...row].map(text => '<td>' + text + '</td>').join('') + '</tr>').join('')

async function open(page: Page, rows = grid) {
  await page.evaluate(async rows => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Antes\n\n<table>' + rows + '</table>\n\nDepois', (await api.readPage(id)).revision)
    await api.setPreferences({ pageZoom: 120 })
  }, rows)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const table = editor.locator('table')
  await expect(table).toBeVisible()
  return { editor, cells: table.locator('td'), selected: table.locator('.selectedCell') }
}

async function point(page: Page, cell: Locator, x = .5, y = .5) {
  const box = (await cell.boundingBox())!
  await page.mouse.move(box.x + box.width * x, box.y + box.height * y)
}

test('o arraste vertical seleciona linhas completas, recua e inverte sem trocar de eixo', async ({ page, app }) => {
  const { editor, cells, selected } = await open(page)
  await editor.getByText('Antes', { exact: true }).click()
  await point(page, cells.nth(4))
  await page.mouse.down()
  await point(page, cells.nth(7))
  await expect(selected).toHaveText(['D', 'E', 'F', 'G', 'H', 'I'])
  await point(page, cells.nth(5))
  await expect(selected).toHaveText(['D', 'E', 'F'])
  await point(page, cells.first())
  await page.mouse.up()
  await expect(selected).toHaveText(['A', 'B', 'C', 'D', 'E', 'F'])
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('A\nB\nC\nD\nE\nF')
  await page.keyboard.press('Control+z')
  await expect(selected).toHaveCount(0)
  await page.keyboard.press('Control+y')
  await expect(selected).toHaveText(['A', 'B', 'C', 'D', 'E', 'F'])
  await page.keyboard.press('Escape')
  await expect(selected).toHaveCount(0)
})

test('o arraste horizontal funciona para os dois lados e mantém Ctrl+clique e Esc', async ({ page }) => {
  const { cells, selected } = await open(page)
  await cells.nth(4).click()
  await point(page, cells.nth(4))
  await page.mouse.down()
  await point(page, cells.nth(3))
  await expect(selected).toHaveText(['A', 'B', 'D', 'E', 'G', 'H'])
  await point(page, cells.last())
  await page.mouse.up()
  await expect(selected).toHaveText(['B', 'C', 'E', 'F', 'H', 'I'])
  await cells.last().click({ modifiers: ['Control'] })
  await expect(selected).toHaveText(['B', 'E', 'H'])
  await point(page, cells.first())
  await page.mouse.down()
  await point(page, cells.nth(1))
  await expect(selected).toHaveCount(6)
  await page.keyboard.press('Escape')
  await point(page, cells.nth(2))
  await page.mouse.up()
  await expect(selected).toHaveCount(0)
})

test('dentro da mesma célula o arraste continua selecionando apenas o texto', async ({ page }) => {
  const { cells, selected } = await open(page, grid.replace('>E<', '>Editar<'))
  const [start, end] = await cells.nth(4).locator('p').evaluate(p => [1, 4].map(offset => {
    const range = document.createRange()
    range.setStart(p.firstChild!, offset)
    range.collapse(true)
    const rect = range.getBoundingClientRect()
    return { x: rect.left, y: rect.top + rect.height / 2 }
  }))
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 5 })
  await page.mouse.up()
  await expect(selected).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('dit')
})

test('a célula mesclada respeita a coluna onde o arraste começou', async ({ page }) => {
  const { cells, selected } = await open(page,
    '<tr><td colspan="2" rowspan="2">A</td><td>B</td></tr><tr><td>C</td></tr>' +
    '<tr><td>D</td><td>E</td><td>F</td></tr>')
  await point(page, cells.first(), .75, .25)
  await page.mouse.down()
  await point(page, cells.nth(1))
  await page.mouse.up()
  await expect(selected).toHaveText(['A', 'B', 'C', 'E', 'F'])
})
