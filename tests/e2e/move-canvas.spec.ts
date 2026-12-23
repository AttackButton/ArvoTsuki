import type { Locator, Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const badge = (page: Page) => page.locator('.note-move-badge')

async function open(page: Page, blocks: string[], zoom = 100) {
  await page.evaluate(async ({ markdown, pageZoom }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    await api.setPreferences({ pageZoom, showPageOutline: true })
  }, { markdown: blocks.join('\n\n'), pageZoom: zoom })
  await page.reload()
  const note = editor(page)
  await expect(note).toBeEditable()
  await page.evaluate(() => document.fonts.ready)
  return note
}

async function begin(page: Page, line: Locator) {
  await line.hover({ position: { x: 24, y: 14 } })
  const grip = page.locator('.note-move-handle:visible')
  await grip.hover()
  const box = (await grip.boundingBox())!
  await page.mouse.down()
  return (dy: number) => page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + dy, { steps: 10 })
}

test('a alça leva a única seção fechada à margem inferior, sem gravar a prévia', async ({ page, app, dataDir }) => {
  const details = Array.from({ length: 24 }, (_, i) => 'Detalhe ' + i)
  const note = await open(page, ['- # Plano', '## Metas', ...details])
  for (const label of ['Metas', 'Plano'])
    await note.getByRole('button', { name: 'Recolher seção: ' + label }).click()
  const title = note.locator('li > h1')
  const visible = note.locator(':scope > :visible')
  await expect(visible).toHaveText(['Plano'])
  const canvas = (await note.boundingBox())!
  const original = (await title.boundingBox())!
  const distance = canvas.y + canvas.height - original.y - original.height
  await title.click()
  await page.keyboard.press('Control+t')
  const drag = await begin(page, title)
  await drag(distance)
  await expect(badge(page)).toContainText(/↓ [1-9]\d*/)
  await expect(page.locator('.note-move-guide')).toBeVisible()
  await expect(page.locator('.note-move-guide-opposite')).toBeVisible()
  await expect(visible).toHaveText(['Plano'])
  await expect(note.locator(':scope > p')).toHaveCount(details.length)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(page.locator('.note-move-layer')).toBeHidden()
  await expect(visible).toHaveText(['Plano'])

  const retry = await begin(page, title)
  await retry(distance)
  await expect(badge(page)).toContainText(/↓ [1-9]\d*/)
  const steps = Number((await badge(page).innerText()).match(/↓ (\d+)/)![1])
  expect(steps).toBeGreaterThan(1)
  const guide = (await page.locator('.note-move-guide').boundingBox())!
  const targetY = guide.y + guide.height / 2 - (await note.boundingBox())!.y
  await page.mouse.up()
  const rows = [...Array<string>(steps).fill(''), 'Plano']
  await expect(visible).toHaveText(rows)
  const end = (await title.boundingBox())!
  const position = end.y + end.height - (await note.boundingBox())!.y
  const line = (await visible.nth(1).boundingBox())!.y - (await visible.first().boundingBox())!.y
  expect(position).toBeLessThanOrEqual(canvas.height + 1)
  expect(canvas.height - position).toBeLessThan(line + 1)
  expect(Math.abs(targetY - position)).toBeLessThan(2)
  await page.keyboard.press('Control+z')
  await expect(visible).toHaveText(['Plano'])
  await page.keyboard.press('Control+y')
  await expect(visible).toHaveText(rows)

  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const loaded = editor(await reopened.firstWindow())
    await expect(loaded.locator(':scope > :visible')).toHaveText(rows)
    await loaded.getByRole('button', { name: 'Expandir seção: Plano' }).click()
    await expect(loaded.getByText(details[0], { exact: true })).toBeHidden()
    await loaded.getByRole('button', { name: 'Expandir seção: Metas' }).click()
    await expect(loaded.locator(':scope > :visible')).toHaveText([...rows, 'Metas', ...details])
    expect((await loaded.boundingBox())!.height).toBeGreaterThan(canvas.height)
  } finally { await closeTestApp(reopened) }
})

test('com zoom a alça usa as duas linhas vazias antes de criar apenas as que faltam', async ({ page }) => {
  const note = await open(page, ['Antes', 'Depois', '<p></p>', '<p></p>'], 130)
  const rows = note.locator(':scope > p')
  const original = ['Antes', 'Depois', '', '']
  await expect(rows).toHaveText(original)
  await rows.first().click()
  for (const key of ['Home', 'Shift+ArrowDown', 'Shift+End']) await page.keyboard.press(key)
  const step = (await rows.nth(3).boundingBox())!.y - (await rows.nth(2).boundingBox())!.y
  const drag = await begin(page, rows.first())
  for (const n of [2, 5, 2, 3]) {
    await drag(n * step)
    await expect(badge(page)).toContainText('↓ ' + n)
    await expect(rows).toHaveText(original)
  }
  await page.mouse.up()
  await expect(rows).toHaveText(['', '', '', 'Antes', 'Depois'])
  await page.keyboard.press('Control+z')
  await expect(rows).toHaveText(original)
})

test('uma tabela no fim da nota desce três linhas sem redimensionar as células', async ({ page }) => {
  const grid = '<table><tr><td data-colwidth="120">A</td><td data-colwidth="180">B</td></tr>' +
    '<tr><td>C</td><td>D</td></tr></table>'
  const note = await open(page, ['Plano', 'Custos', grid])
  const paragraphs = note.locator(':scope > p')
  const table = note.locator('table')
  const cells = table.locator('td')
  const dimensions = () => cells.evaluateAll(nodes => nodes.map(node => [node.clientWidth, node.clientHeight]))
  const original = await dimensions()
  const top = (await table.boundingBox())!.y
  const step = (await paragraphs.nth(1).boundingBox())!.y - (await paragraphs.first().boundingBox())!.y
  const drag = await begin(page, cells.first())
  await drag(3 * step)
  await expect(badge(page)).toContainText('↓ 3')
  await expect(paragraphs).toHaveText(['Plano', 'Custos'])
  await page.mouse.up()
  await expect(paragraphs).toHaveText(['Plano', 'Custos', '', '', ''])
  await expect(cells).toHaveText(['A', 'B', 'C', 'D'])
  expect(await dimensions()).toEqual(original)
  expect((await table.boundingBox())!.y - top).toBeCloseTo(3 * step, 0)
  await page.keyboard.press('Control+z')
  await expect(paragraphs).toHaveText(['Plano', 'Custos'])
  expect((await table.boundingBox())!.y).toBeCloseTo(top, 0)
  expect(await dimensions()).toEqual(original)
})
