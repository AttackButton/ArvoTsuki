import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openTable(page: Page) {
  const id = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const table = '<table><tr><th data-colwidth="360">Plano</th><th data-colwidth="140">Notas</th></tr>' +
      '<tr><td data-colwidth="360"><p>Disciplinas</p><ul><li><p>Direito</p>' +
      '<ul><li><p>Constitucional</p></li></ul></li><li><p>Geografia</p></li></ul></td>' +
      '<td data-colwidth="140">Vizinha</td></tr>' +
      '<tr><td data-colwidth="360"><ol start="9"><li data-task-checked="true"><p>Ler</p></li>' +
      '<li data-task-checked="false"><p>Fazer exercícios</p></li></ol></td>' +
      '<td data-colwidth="140">Outra</td></tr></table>'
    await api.savePage(id, table, (await api.readPage(id)).revision)
    await api.setPreferences({ pageZoom: 130, taskCheckboxPosition: 'after', taskMarkerReplacement: 'none' })
    return id
  })
  await page.reload()
  const table = page.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('table')
  await expect(table).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  return { id, table, topics: table.locator('td').first(), tasks: table.locator('td').nth(2) }
}

// Measure from the first marker column to the longest line of text. The
// paragraph box itself may extend well beyond its last written character.
async function geometry(cell: Locator) {
  return cell.evaluate(el => {
    const rect = el.getBoundingClientRect()
    const zoom = (el as HTMLElement).currentCSSZoom || 1
    const relative = (x: number) => (x - rect.left) / zoom
    const items = [...el.querySelectorAll('li')].map(li => {
      const range = document.createRange()
      range.selectNodeContents(li.querySelector('p')!)
      const text = range.getBoundingClientRect()
      const marker = relative(li.getBoundingClientRect().left) + parseFloat(getComputedStyle(li, '::before').left)
      const checkbox = li.querySelector('input[type="checkbox"]')
      return { marker, start: relative(text.left), end: relative(text.right),
        box: checkbox && relative(checkbox.getBoundingClientRect().left) }
    })
    const left = items[0].marker - parseFloat(getComputedStyle(el).paddingLeft)
    const right = rect.width / zoom - parseFloat(getComputedStyle(el).paddingRight) - Math.max(...items.map(i => i.end))
    return { items, left, right }
  })
}

test('o alinhamento move a lista e a sublista juntas e mantém o parágrafo comum independente', async ({ page }) => {
  const { table, topics } = await openTable(page)
  const plain = topics.locator(':scope > p')
  await topics.getByText('Constitucional', { exact: true }).click()
  const original = await geometry(topics)
  for (const [key, alignment] of [['e', 'center'], ['r', 'right'], ['l', 'left']]) {
    await page.keyboard.press('Control+Shift+' + key)
    await expect(plain).toHaveCSS('text-align', alignment)
    const { items, left, right } = await geometry(topics)
    expect(Math.abs(items[0].start - items[2].start)).toBeLessThan(1)
    expect(items[1].start).toBeGreaterThan(items[0].start + 5)
    const shift = left - original.left
    items.forEach(({ marker, start }, i) => {
      expect(Math.abs(marker - original.items[i].marker - shift)).toBeLessThan(2)
      expect(Math.abs(start - original.items[i].start - shift)).toBeLessThan(2)
    })
    if (alignment === 'center') {
      expect(left).toBeGreaterThan(20)
      expect(Math.abs(left - right)).toBeLessThan(3)
    } else if (alignment === 'right') {
      expect(left).toBeGreaterThan(40)
      expect(Math.abs(right)).toBeLessThan(3)
    } else expect(Math.abs(left)).toBeLessThan(2)
    await expect(table.locator('td[align]')).toHaveCount(1)
  }
  await page.keyboard.press('Control+z')
  await expect(plain).toHaveCSS('text-align', 'right')
  expect(Math.abs((await geometry(topics)).right)).toBeLessThan(3)
})

test('alinhar a coluna desloca números e caixas com o texto e conserva a posição ao reabrir', async ({ page }) => {
  const { id, table, tasks } = await openTable(page)
  const boxes = tasks.getByRole('checkbox')
  const original = await geometry(tasks)
  await table.getByText('Plano', { exact: true }).click()
  await page.keyboard.press('Control+Shift+t')
  await page.keyboard.press('Control+Shift+t')
  await expect(table.locator('.selectedCell')).toHaveCount(3)
  await page.keyboard.press('Control+Shift+r')
  const verify = async () => {
    await expect(table.locator('tr > :first-child[align="right"]')).toHaveCount(3)
    await expect(table.locator('tr > :last-child[align]')).toHaveCount(0)
    await expect(tasks.locator('li[data-list-marker="9."]')).toHaveText('Ler')
    await expect(tasks.locator('li[data-list-marker="10."]')).toHaveText('Fazer exercícios')
    await expect(boxes.first()).toBeChecked()
    await expect(boxes.last()).not.toBeChecked()
    const { items, left, right } = await geometry(tasks)
    expect(Math.abs(right)).toBeLessThan(3)
    expect(left).toBeGreaterThan(original.left + 40)
    expect(Math.abs(items[0].start - items[1].start)).toBeLessThan(1)
    items.forEach((item, i) => {
      expect(Math.abs(item.box! - original.items[i].box! - (left - original.left))).toBeLessThan(2)
    })
  }
  await verify()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
    .toMatch(/align="right"[\s\S]*align="right"[\s\S]*align="right"/)
  await page.reload()
  await verify()
})

test('o texto selecionado move a lista inteira e Padrão devolve o alinhamento da célula', async ({ page }) => {
  const { topics } = await openTable(page)
  const title = topics.locator(':scope > p')
  await topics.getByText('Constitucional', { exact: true }).click()
  await page.keyboard.press('Control+Shift+r')
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+ArrowRight')
  const tool = page.getByRole('button', { name: 'Alinhamento da lista', exact: true })
  await tool.click()
  await page.locator('.popup').getByRole('button', { name: 'Centralizar', exact: true }).click()
  await expect(title).toHaveCSS('text-align', 'right')
  await expect(topics).toHaveAttribute('align', 'right')
  const { left, right, items } = await geometry(topics)
  expect(Math.abs(left - right)).toBeLessThan(3)
  expect(Math.abs(items[0].start - items[2].start)).toBeLessThan(1)
  await tool.click()
  await page.locator('.popup').getByRole('button', { name: 'Padrão', exact: true }).click()
  expect(Math.abs((await geometry(topics)).right)).toBeLessThan(3)
})

test('Shift+Enter conserva a coluna dos marcadores antes e depois de confirmar uma sugestão entre itens', async ({ page }) => {
  const { topics } = await openTable(page)
  await topics.locator(':scope > p').click()
  await page.keyboard.press('Control+Shift+e')
  await topics.getByText('Geografia', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Enter')
  const preview = topics.locator('[data-pending-marker]')
  await expect(preview).toHaveAttribute('data-pending-marker', '•')
  const previewStart = () => preview.evaluate(p => {
    const range = document.createRange()
    range.selectNodeContents(p)
    return (range.getBoundingClientRect().left - p.closest('td')!.getBoundingClientRect().left) / p.currentCSSZoom
  })
  const start = (await geometry(topics)).items[0].start
  await expect.poll(async () => Math.abs(await previewStart() - start)).toBeLessThan(1)
  await page.keyboard.type('Artes')
  await expect(preview).toHaveCount(0)
  expect(Math.abs((await geometry(topics)).items.at(-1)!.start - start)).toBeLessThan(1)
  await page.keyboard.press('Control+Shift+r')
  await topics.getByText('Geografia', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Enter')
  await expect(preview).toHaveAttribute('data-pending-marker', '•')
  const first = (await geometry(topics)).items[0].start
  await expect.poll(async () => Math.abs(await previewStart() - first)).toBeLessThan(1)
  expect(Math.abs((await geometry(topics)).items.at(-1)!.start - first)).toBeLessThan(1)
  await page.keyboard.type('Saúde')
  await expect(topics.locator('li > p')).toHaveText(['Direito', 'Constitucional', 'Geografia', 'Saúde', 'Artes'])
  const { items, right } = await geometry(topics)
  expect(Math.abs(right)).toBeLessThan(3)
  expect(Math.abs(items.at(-2)!.start - first)).toBeLessThan(1)
})

test('quebra texto comprido dentro da coluna e reposiciona a lista ao alargar a célula', async ({ page }) => {
  const { topics } = await openTable(page)
  const line = topics.getByText('Geografia', { exact: true })
  await line.click()
  await page.keyboard.press('Control+Shift+r')
  await page.keyboard.press('End')
  await page.keyboard.type(' e estudos sobre a geografia do Brasil')
  const lines = () => topics.locator('li > p').last().evaluate(p => {
    const range = document.createRange()
    range.selectNodeContents(p)
    return range.getClientRects().length
  })
  expect(await lines()).toBeGreaterThan(1)
  expect(await topics.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  const box = (await topics.boundingBox())!
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width + 190, box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect.poll(lines).toBe(1)
  const { items, right, left } = await geometry(topics)
  expect(Math.abs(right)).toBeLessThan(3)
  expect(left).toBeGreaterThan(10)
  expect(Math.abs(items[0].start - items[2].start)).toBeLessThan(1)
})
