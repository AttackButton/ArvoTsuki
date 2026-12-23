import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openSection(page: Page, title: string, tail: string, pageZoom = 100, precedingLines = 50) {
  const markdown = 'Antes\n\n'.repeat(precedingLines) + title + '\n\nDetalhe\n\n' + 'Conteúdo\n\n'.repeat(50) + tail
  await page.evaluate(async ({ markdown, pageZoom }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ pageZoom })
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, { markdown, pageZoom })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const heading = editor.getByText('Plano', { exact: true })
  const arrow = heading.locator('.heading-fold-toggle')
  const detail = editor.getByText('Detalhe', { exact: true })
  await expect(arrow).toBeAttached()
  await page.evaluate(() => document.fonts.ready)
  await heading.evaluate(el => el.scrollIntoView({ block: 'center' }))
  await expect(heading).toBeInViewport()
  const position = () => editor.evaluate(el => {
    const { scrollTop, scrollHeight, clientHeight } = el.closest('.paper-scroll')!
    return { scrollTop, scrollHeight, clientHeight }
  })
  return { arrow, detail, position }
}

async function pointAtArrow(page: Page, arrow: Locator) {
  const box = (await arrow.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await expect(arrow).toHaveCSS('opacity', '1')
  return async (expanded: boolean) => {
    // Locator.click would scroll to the new widget and move the mouse again.
    await page.mouse.down()
    await page.mouse.up()
    await expect(arrow).toHaveAttribute('aria-expanded', String(expanded))
    const after = await arrow.evaluate(async (el, { x, y }) => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const rect = el.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, hit: document.elementFromPoint(x, y) === el }
    }, { x, y })
    expect(Math.abs(after.y - y)).toBeLessThanOrEqual(1)
    expect(Math.abs(after.x - x)).toBeLessThanOrEqual(1)
    expect(after.hit).toBe(true)
  }
}

test('recolher o último título numerado mantém a seta sob o ponteiro e permite rolar para cima', async ({ page }) => {
  const { arrow, detail, position } = await openSection(page, '1. ## Plano', '', 130)
  const before = await position()
  expect(before.scrollTop).toBeGreaterThan(0)
  const toggle = await pointAtArrow(page, arrow)
  for (let i = 0; i < 3; i++) {
    await toggle(false)
    await expect(detail).toBeHidden()
    await toggle(true)
    await expect(detail).toBeVisible()
    expect((await position()).scrollHeight).toBe(before.scrollHeight)
  }
  await toggle(false)
  const collapsed = await position()
  expect(collapsed.scrollHeight).toBeLessThan(before.scrollHeight)
  expect(collapsed.scrollHeight - collapsed.clientHeight).toBeCloseTo(before.scrollTop, 0)
  await page.mouse.wheel(0, -120)
  await expect.poll(async () => (await position()).scrollTop).toBeLessThan(before.scrollTop - 10)
  await expect.poll(async () => (await position()).scrollHeight).toBeLessThan(collapsed.scrollHeight - 10)
  const reopen = await pointAtArrow(page, arrow)
  await reopen(true)
  expect((await position()).scrollHeight).toBe(before.scrollHeight)
})

test('a seta do primeiro título não sai da coluna quando toda a nota passa a caber na tela', async ({ page }) => {
  const { arrow, position } = await openSection(page, '# Plano', '', 70, 0)
  const before = await position()
  expect(before.scrollTop).toBe(0)
  expect(before.scrollHeight).toBeGreaterThan(before.clientHeight)
  const toggle = await pointAtArrow(page, arrow)
  await toggle(false)
  expect((await position()).scrollHeight).toBe(before.clientHeight)
  await toggle(true)
  expect(await position()).toEqual(before)
})

test('uma seção no meio da nota alterna sem deslocar a seta nem reservar o espaço do trecho fechado', async ({ page }) => {
  const { arrow, detail, position } = await openSection(page, '## Plano', '## Próxima\n\n' + 'Depois\n\n'.repeat(50))
  const before = await position()
  const toggle = await pointAtArrow(page, arrow)
  await toggle(false)
  await expect(detail).toBeHidden()
  expect((await position()).scrollHeight).toBeLessThan(before.scrollHeight)
  await toggle(true)
  await expect(detail).toBeVisible()
  expect((await position()).scrollHeight).toBe(before.scrollHeight)
})
