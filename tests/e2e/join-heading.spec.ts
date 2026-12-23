import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function note(page: Page, markdown: string) {
  await page.evaluate(async text => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, text, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  const body = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(body).toBeEditable()
  return body
}

async function saveAndReopen(page: Page) {
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
}

async function checkCaret(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    const selection = getSelection()
    if (!selection?.isCollapsed || !selection.rangeCount) return
    const range = selection.getRangeAt(0).cloneRange()
    const anchor = range.startContainer
    const block = (anchor instanceof Element ? anchor : anchor.parentElement)?.closest('p, h2')
    if (!block) return
    range.setStart(block, 0)
    return [block.textContent, range.toString()]
  })).toEqual(['PlanoDetalhe', 'Plano'])
}

test('Delete no fim de um bullet comum junta o título abaixo em um toque, preservando a formatação das palavras', async ({ page }) => {
  const body = await note(page, '- **Plano**\n\n### *Detalhe*\n\nDepois')
  const line = body.locator('ul > li > p')
  const title = body.locator('h3')
  await line.click()
  await page.keyboard.press('End')
  await page.keyboard.press('Delete')
  async function check() {
    await expect(line).toHaveText('PlanoDetalhe')
    await expect(body.locator('ul > li')).toHaveAttribute('data-list-marker', '•')
    await expect(line.locator('strong')).toHaveText('Plano')
    await expect(line.locator('em')).toHaveText('Detalhe')
    await expect(title).toHaveCount(0)
    await expect(body.locator(':scope > p')).toHaveText('Depois')
  }
  await check()
  await checkCaret(page)
  await page.keyboard.press('Control+z')
  await expect(line).toHaveText('Plano')
  await expect(title).toHaveText('Detalhe')
  await page.keyboard.press('Control+y')
  await checkCaret(page)
  await saveAndReopen(page)
  await check()
})

test('Delete puxa um título numerado para o parágrafo numerado sem aumentar o texto ou o marcador', async ({ page }) => {
  const body = await note(page, '7. Plano\n8. # *Detalhe*\n   - Filho\n9. Entrega')
  const items = body.locator('ol > li')
  const line = items.first().locator(':scope > p')
  const sizes = () => items.evaluateAll(rows => rows.map(row => [
    getComputedStyle(row, '::before').fontSize, getComputedStyle(row.firstElementChild!).fontSize,
  ]))
  const before = await sizes()
  expect(parseFloat(before[1][0])).toBeGreaterThan(parseFloat(before[0][0]))
  await line.click()
  await page.keyboard.press('End')
  await page.keyboard.press('Delete')
  async function check() {
    await expect(line).toHaveText('PlanoDetalhe')
    await expect(line.locator('em')).toHaveText('Detalhe')
    await expect(items.first()).toHaveAttribute('data-list-marker', '7.')
    await expect(items.last()).toHaveAttribute('data-list-marker', '8.')
    await expect(body.locator('ul > li > p')).toHaveText('Filho')
    expect(await sizes()).toEqual([before[0], before[2]])
  }
  await check()
  await checkCaret(page)
  await page.keyboard.press('Control+z')
  await expect(body.locator('h1')).toHaveText('Detalhe')
  expect(await sizes()).toEqual(before)
  await page.keyboard.press('Control+y')
  await check()
  await saveAndReopen(page)
  await check()
})

test('Backspace no primeiro título permite cancelar ou confirmar outro nível sem inserir texto', async ({ page }) => {
  const body = await note(page, '### *Plano*\n\nCorpo')
  const title = body.locator('h3')
  await title.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await expect(title).toHaveAttribute('data-heading-prefix', '###')
  await page.keyboard.press('Backspace')
  await expect(title).toHaveAttribute('data-heading-prefix', '##')
  await page.keyboard.press('Escape')
  await expect(body.locator('[data-heading-prefix]')).toHaveCount(0)
  await expect(title.locator('em')).toHaveText('Plano')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Space')
  await expect(body.locator('h2')).toHaveText('Plano')
  await expect(body.locator('[data-heading-prefix]')).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(title.locator('em')).toHaveText('Plano')
  await page.keyboard.press('Control+y')
  await expect(body.locator('h2')).toHaveText('Plano')
  await saveAndReopen(page)
  await expect(body.locator('h2 em')).toHaveText('Plano')
  await expect(body.locator('p')).toHaveText('Corpo')
})

test('Backspace retira o número antes de editar o título, reduzir o recuo e unir ao título anterior', async ({ page }) => {
  const body = await note(page, '7. ## Plano\n8. ### *Detalhe*\n   - Filho\n9. Entrega')
  const title = body.locator('h3')
  const item = body.locator('ol > li').nth(1)
  const detail = body.locator('p em')
  await title.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await expect(body.locator('ol > li')).toHaveCount(2)
  await expect(title).toHaveText('Detalhe')
  await expect(title).not.toHaveAttribute('data-heading-prefix')
  for (const prefix of ['###', '##', '#']) {
    await page.keyboard.press('Backspace')
    await expect(title).toHaveAttribute('data-heading-prefix', prefix)
    await expect(item).toHaveText('Entrega')
  }
  await page.keyboard.press('Backspace')
  await expect(detail).toHaveText('Detalhe')
  await page.keyboard.press('Backspace')
  await expect(detail).toHaveText('Detalhe')
  await page.keyboard.press('Backspace')
  async function check() {
    const items = body.locator('ol > li')
    await expect(items.first()).toHaveAttribute('data-list-marker', '7.')
    await expect(items.last()).toHaveAttribute('data-list-marker', '8.')
    await expect(items.locator(':scope > h2')).toHaveText('PlanoDetalhe')
    await expect(items.locator('h2 em')).toHaveText('Detalhe')
    await expect(title).toHaveCount(0)
    await expect(body.locator('ul > li > p')).toHaveText('Filho')
    await expect(items.last()).toHaveText('Entrega')
  }
  await check()
  await checkCaret(page)
  await page.keyboard.press('Control+z')
  await expect(detail).toHaveText('Detalhe')
  await page.keyboard.press('Control+y')
  await checkCaret(page)
  await saveAndReopen(page)
  await check()
})
