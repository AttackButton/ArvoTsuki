import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openTable(page: Page, pageZoom = 100, markdown = '| A | B |\n| --- | --- |\n|   |   |') {
  await page.evaluate(async ({ pageZoom, markdown }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    await api.setPreferences({ pageZoom })
  }, { pageZoom, markdown })
  await page.reload()
  const cells = page.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('table td')
  await expect(cells.first()).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await cells.first().click()
  return cells
}

function widths(cells: Locator) {
  return cells.evaluateAll(items => items.map(cell => Math.round(cell.getBoundingClientRect().width)))
}

function expectMaximum(cells: Locator) {
  return expect.poll(async () => Math.abs((await widths(cells))[0] - 384)).toBeLessThan(2)
}

function lines(cell: Locator) {
  return cell.locator('p').evaluate(p => {
    const range = document.createRange()
    range.selectNodeContents(p)
    return range.getClientRects().length
  })
}

test('mesclas em todas as linhas mantêm a largura estável ao excluir e desfazer pela busca', async ({ page }) => {
  const cells = await openTable(page, 100, '<table><tr><td colspan="2" rowspan="2">A</td>' +
    '<td>alvo</td><td rowspan="2">B</td></tr><tr><td>C</td></tr></table>')
  async function stable() {
    const sizes = await cells.first().evaluate(async cell => {
      const table = cell.closest('table')!
      const widths = []
      for (let i = 0; i < 6; i++) {
        await new Promise(requestAnimationFrame)
        widths.push(table.getBoundingClientRect().width)
      }
      return widths
    })
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThan(1)
  }
  await stable()
  await cells.nth(1).click({ button: 'right' })
  await page.locator('.popup').getByRole('button', { name: 'Localizar células…' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Texto a procurar').fill('alvo')
  await dialog.getByRole('combobox', { name: 'Ação', exact: true }).selectOption('row')
  await dialog.getByRole('button', { name: 'Revisar alterações' }).click()
  await expect(dialog).not.toContainText('com dados será')
  await dialog.getByRole('button', { name: 'Excluir linhas' }).click()
  await expect(cells).toHaveText(['A', 'C', 'B'])
  await stable()
  await page.keyboard.press('Control+z')
  await expect(cells).toHaveText(['A', 'alvo', 'B', 'C'])
  await stable()
})

test('digitar só amplia a coluna ao esgotar o espaço e a quebra visual não altera o Markdown', async ({ page }) => {
  const cells = await openTable(page)
  const first = cells.first()
  await expect.poll(() => widths(cells)).toEqual([128, 128])
  const short = 'i'.repeat(18)
  await page.keyboard.type(short)
  await expect(first).toHaveText(short)
  expect(await widths(cells)).toEqual([128, 128])

  const more = 'W'.repeat(8)
  await page.keyboard.type(more)
  await expect.poll(() => lines(first)).toBe(1)
  // Let the new width reach the screen before deleting a letter.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  const [active, neighbor] = await widths(cells)
  expect(active).toBeGreaterThan(128)
  expect(active).toBeLessThan(300)
  expect(neighbor).toBe(128)
  await page.keyboard.press('Backspace')
  await expect(first).toHaveText(short + more.slice(1))
  expect(await widths(cells)).toEqual([active, neighbor])
  await page.keyboard.type('W')

  const rest = 'W'.repeat(80)
  await page.keyboard.insertText(rest)
  await expectMaximum(cells)
  expect((await widths(cells))[1]).toBe(128)
  expect(await lines(first)).toBeGreaterThan(1)
  const text = short + more + rest
  await page.keyboard.press('Control+s')
  const saved = () => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })
  await expect.poll(saved).toContain(text)
  expect(await saved()).not.toContain('data-colwidth')
  await page.reload()
  await expect(first).toHaveText(text)
  await expect(first.locator('br')).toHaveCount(0)
  await expect.poll(() => lines(first)).toBeGreaterThan(1)
})

test('a largura automática respeita uma nota estreita e o arraste pode ultrapassar o limite automático', async ({ page }) => {
  const cells = await openTable(page)
  const first = cells.first()
  const paper = page.locator('.paper')
  await paper.evaluate(el => { el.style.width = '400px' })
  await page.keyboard.insertText('Texto com várias palavras. '.repeat(8))
  await expect.poll(async () => (await widths(cells))[0]).toBeGreaterThan(128)
  const [active, neighbor] = await widths(cells)
  expect(neighbor).toBe(128)
  expect(active + neighbor).toBeLessThanOrEqual(400)
  expect(await lines(first)).toBeGreaterThan(1)

  await paper.evaluate(el => { el.style.width = '' })
  await expectMaximum(cells)
  const rect = (await first.boundingBox())!
  const x = rect.x + rect.width - 2, y = rect.y + rect.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 80, y, { steps: 5 })
  await page.mouse.up()
  await expect(first).toHaveAttribute('data-colwidth', /\d+/)
  const manual = Number(await first.getAttribute('data-colwidth'))
  expect(Math.abs(manual - 464)).toBeLessThan(3)
  await first.click()
  await page.keyboard.insertText('mais palavras '.repeat(10))
  expect(Math.abs((await widths(cells))[0] - manual)).toBeLessThan(2)
  await expect(cells.last()).not.toHaveAttribute('data-colwidth')
  await cells.last().click()
  await page.keyboard.insertText('A coluna ao lado ainda pode crescer.')
  const [fixed, automatic] = await widths(cells)
  expect(Math.abs(fixed - manual)).toBeLessThan(2)
  expect(automatic).toBeGreaterThan(128)
  expect(automatic).toBeLessThanOrEqual(384)
})

test('clicar no espaço vazio ao lado de uma célula alta mantém a digitação na tabela', async ({ page }) => {
  const cells = await openTable(page, 130, 'Antes\n\n| A | B | C |\n| --- | --- | --- |\n|  |  |  |\n\nDepois')
  await page.keyboard.insertText('A'.repeat(105))
  await cells.nth(1).click()
  await page.keyboard.insertText('B'.repeat(50))
  await expect(cells.nth(1)).toHaveText('B'.repeat(50))
  await expect.poll(() => lines(cells.first())).toBeGreaterThan(2)
  const original = await widths(cells)
  await cells.last().click()
  await page.keyboard.type('X')
  await expect(cells.last()).toHaveText('X')
  expect(await widths(cells)).toEqual(original)
})
