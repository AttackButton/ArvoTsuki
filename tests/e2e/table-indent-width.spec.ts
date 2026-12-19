import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function open(page: Page, table: string, pageZoom = 100) {
  await page.evaluate(async ({ table, pageZoom }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, table, (await api.readPage(id)).revision)
    await api.setPreferences({ pageZoom })
  }, { table, pageZoom })
  await page.reload()
  const cells = page.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('td,th')
  await expect(cells.first()).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  return cells
}

async function geometry(cell: Locator) {
  return cell.evaluate(cell => {
    const box = cell.getBoundingClientRect()
    const zoom = (cell as HTMLElement).currentCSSZoom || 1
    const lefts = [...cell.querySelectorAll('p')].map(p => {
      const range = document.createRange()
      range.selectNodeContents(p)
      return (range.getBoundingClientRect().left - box.left) / zoom
    })
    return { lefts, width: box.width / zoom, overflow: cell.scrollWidth - cell.clientWidth }
  })
}

test('cada Alt+→ desloca a linha mesmo quando ela já é a mais recuada da célula', async ({ page }) => {
  const cells = await open(page, '<table><tr><td data-colwidth="62">ABC</td><td data-colwidth="155">Outra</td></tr></table>')
  const cell = cells.first()
  await cell.click()
  let previous = (await geometry(cell)).lefts[0]
  for (let level = 1; level <= 3; level++) {
    await page.keyboard.press('Alt+ArrowRight')
    await expect(cell.locator('p')).toHaveAttribute('data-indent', String(level))
    const { lefts, overflow, width } = await geometry(cell)
    expect(width).toBeCloseTo(62, 0)
    expect(overflow).toBeLessThanOrEqual(1)
    expect(lefts[0]).toBeGreaterThan(previous + 1)
    previous = lefts[0]
  }
})

test('os recuos cabem em 62 px e voltam ao espaçamento normal durante o arraste, inclusive com zoom', async ({ page }) => {
  const cells = await open(page, '<table><tr><td data-colwidth="62"><p>A</p>' +
    '<p data-indent="1">B</p><p data-indent="2">C</p><p data-indent="3">D</p></td>' +
    '<td data-colwidth="320"><p>E</p><p data-indent="1">F</p></td></tr></table>', 130)
  const cell = cells.first()
  const narrow = await geometry(cell)
  const { lefts: wide } = await geometry(cells.last())
  expect(narrow.width).toBeCloseTo(62, 0)
  expect(narrow.overflow).toBeLessThanOrEqual(1)
  for (let i = 1; i < 4; i++) expect(narrow.lefts[i]).toBeGreaterThan(narrow.lefts[i - 1] + 2)

  const box = (await cell.boundingBox())!
  const x = box.x + box.width - 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 100, y, { steps: 4 })
  const middle = await geometry(cell)
  await page.mouse.move(x + 270, y, { steps: 4 })
  await page.mouse.up()
  const full = await geometry(cell)
  expect(middle.lefts[3]).toBeGreaterThan(narrow.lefts[3])
  expect(middle.lefts[3]).toBeLessThan(full.lefts[3])
  expect(full.lefts[3] - full.lefts[0]).toBeCloseTo(3 * (wide[1] - wide[0]), 0)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('data-colwidth="' + Math.round(full.width) + '"')
  await page.reload()
  await expect(cell.locator('p').last()).toHaveAttribute('data-indent', '3')
  expect((await geometry(cell)).lefts[3]).toBeCloseTo(full.lefts[3], 0)
})

test('listas aninhadas em células estreitas conservam seus níveis e não invadem a coluna ao lado', async ({ page }) => {
  const branch = (tag: string) => '<' + tag + '><li><p>A</p><' + tag + '><li><p>B</p><' + tag +
    '><li><p>C</p></li></' + tag + '></li></' + tag + '></li></' + tag + '>'
  const cells = await open(page, '<table><tr><th data-colwidth="62">' + branch('ol') +
    '</th><th data-colwidth="62">' + branch('ul') + '</th><th data-colwidth="150">Vizinha</th></tr></table>')
  for (const cell of [cells.first(), cells.nth(1)]) {
    const { width, lefts, overflow } = await geometry(cell)
    expect(width).toBeCloseTo(62, 0)
    expect(overflow).toBeLessThanOrEqual(1)
    expect(lefts[1]).toBeGreaterThan(lefts[0])
    expect(lefts[2]).toBeGreaterThan(lefts[1])
    expect(lefts[2]).toBeLessThan(width - 12)
    await expect(cell.locator('li li li')).toHaveText('C')
  }
})

test('a prévia do décimo item e do subitem reserva o espaço da confirmação em colunas estreitas', async ({ page }) => {
  const cells = await open(page, '<table><tr><td data-colwidth="62"><ol start="9"><li><p>A</p></li></ol></td>' +
    '<td data-colwidth="110"><ol start="9"><li><p>A</p></li></ol></td></tr></table>', 130)
  for (const cell of [cells.first(), cells.last()]) {
    await cell.locator('p').click()
    await page.keyboard.press('End')
    for (const [marker, text] of [['10.', 'B'], ['a.', 'C']]) {
      await page.keyboard.press('Shift+Enter')
      if (text === 'C') await page.keyboard.press('Alt+ArrowRight')
      await expect(cell.locator('[data-pending-marker]')).toHaveAttribute('data-pending-marker', marker)
      const before = await geometry(cell)
      await page.keyboard.type(text)
      await expect(cell.locator('[data-pending-marker]')).toHaveCount(0)
      const after = await geometry(cell)
      expect(before.overflow).toBeLessThanOrEqual(1)
      expect(after.overflow).toBeLessThanOrEqual(1)
      expect(before.lefts).toHaveLength(after.lefts.length)
      before.lefts.forEach((x, i) => expect(Math.abs(x - after.lefts[i])).toBeLessThan(1))
    }
  }
})

test('a coluna automática ainda cresce com o recuo e a coluna fixa mantém a largura escolhida', async ({ page }) => {
  const cells = await open(page, '<table><tr><td data-colwidth="62"><p data-indent="4">A</p></td>' +
    '<td>Texto simples</td></tr></table>')
  const automatic = cells.last()
  await automatic.click()
  const before = await geometry(automatic)
  await page.keyboard.press('Alt+ArrowRight')
  await expect.poll(async () => (await geometry(automatic)).width).toBeGreaterThan(before.width)
  expect((await geometry(cells.first())).width).toBeCloseTo(62, 0)
  await expect(automatic).not.toHaveAttribute('data-colwidth')
  await page.keyboard.insertText('W'.repeat(80))
  await expect.poll(async () => (await geometry(automatic)).width).toBeCloseTo(384, 0)
})
