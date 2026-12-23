import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const names = Array.from({ length: 8 }, (_, index) => 'Estudo de caso ' + (index + 1))

async function openTabs(page: Page) {
  await page.setViewportSize({ width: 760, height: 640 })
  await page.evaluate(async names => {
    const api = window.desktop
    const folder = await api.create('notebook', null, 'Casos')
    const openPageIds: string[] = []
    for (const name of names) {
      const note = await api.create('page', folder.id, name, 'Texto de ' + name)
      openPageIds.push(note.id)
    }
    await api.setPreferences({ openPageIds, lastPageId: openPageIds[0], panelCollapsed: true })
  }, names)
  await page.reload()
  const bar = page.getByRole('tablist', { name: 'Abas de notas' })
  const tabs = bar.getByRole('tab')
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(tabs).toHaveText(names)
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
  await expect(editor).toHaveText('Texto de ' + names[0])
  await expect(tabs.last()).not.toBeInViewport()
  return { bar, tabs, editor, scrollLeft: () => bar.evaluate(el => el.scrollLeft) }
}

async function drag(page: Page, target: Locator, deltaX: number) {
  const box = (await target.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + deltaX, y, { steps: 8 })
  await page.mouse.up()
}

test('a roda nos dois eixos percorre as abas sem mudar a nota e o teclado revela a aba ativada', async ({ page }) => {
  const { tabs, editor, scrollLeft } = await openTabs(page)
  await tabs.nth(1).hover()
  await page.mouse.wheel(0, 120)
  await expect.poll(scrollLeft).toBeGreaterThan(0)
  await page.mouse.wheel(0, -120)
  await expect.poll(scrollLeft).toBe(0)
  await page.mouse.wheel(120, 0)
  await expect.poll(scrollLeft).toBeGreaterThan(0)
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
  await expect(editor).toHaveText('Texto de ' + names[0])

  await tabs.first().press('End')
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true')
  await expect(tabs.last()).toBeInViewport({ ratio: 0.98 })
  await tabs.last().press('Home')
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
  await expect(tabs.first()).toBeInViewport({ ratio: 0.98 })
})

test('arrastar o título preserva a ordem e a edição e o próximo clique troca de aba', async ({ page }) => {
  const { tabs, editor, scrollLeft } = await openTabs(page)
  await editor.fill('Edição em andamento')
  const target = tabs.nth(2)
  await drag(page, target, -120)
  await expect.poll(scrollLeft).toBeGreaterThan(80)
  await expect(tabs).toHaveText(names)
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
  await expect(editor).toHaveText('Edição em andamento')
  await target.click()
  await expect(target).toHaveAttribute('aria-selected', 'true')
  await expect(editor).toHaveText('Texto de ' + names[2])
})

test('fechar uma aba inativa mantém a faixa no lugar e escolher a atual pelo menu a traz de volta', async ({ page }) => {
  const { tabs, editor, scrollLeft } = await openTabs(page)
  await tabs.first().hover()
  await page.mouse.wheel(0, 800)
  await expect(tabs.first()).not.toBeInViewport()
  await tabs.last().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Fechar aba', exact: true }).click()
  await expect(tabs).toHaveCount(names.length - 1)
  await expect(tabs.first()).not.toBeInViewport()
  await expect(editor).toHaveText('Texto de ' + names[0])
  await page.getByRole('button', { name: 'Menu de abas' }).click()
  await page.getByRole('menuitem', { name: 'Abas abertas', exact: true }).hover()
  const list = page.getByRole('menu', { name: 'Abas abertas' })
  await expect(list.getByRole('menuitem')).toHaveCount(names.length - 1)
  await list.locator('[aria-current="page"]').click()
  await expect.poll(scrollLeft).toBe(0)
  await expect(tabs.first()).toBeInViewport({ ratio: 0.98 })
})

test('a barra superior aparece sob o ponteiro, permite arrastar e some quando todas as abas cabem', async ({ page }) => {
  const { bar, tabs, scrollLeft } = await openTabs(page)
  const track = page.locator('.tab-scrollbar')
  const thumb = page.locator('.tab-scroll-thumb')
  await page.mouse.move(1, 1)
  await expect(track).toHaveCSS('opacity', '0')
  await tabs.first().hover()
  await expect(track).toHaveCSS('opacity', '1')
  expect(Math.abs((await track.boundingBox())!.y - (await bar.boundingBox())!.y)).toBeLessThanOrEqual(2)
  await drag(page, thumb, 90)
  await expect.poll(scrollLeft).toBeGreaterThan(0)
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
  await page.mouse.move(1, 1)
  await expect(track).toHaveCSS('opacity', '0')

  // Measure with the wide layout. Fonts and navigation controls affect where the tabs fit.
  await page.setViewportSize({ width: 1000, height: 640 })
  const fit = await bar.evaluate(el => window.innerWidth - el.clientWidth + el.scrollWidth)
  await page.setViewportSize({ width: fit - 1, height: 640 })
  await expect(track).toBeVisible()
  await page.setViewportSize({ width: fit, height: 640 })
  await tabs.first().hover()
  await expect.poll(() => bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(track).toBeHidden()

  await tabs.last().click()
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true')
  await page.setViewportSize({ width: 760, height: 640 })
  await expect(tabs.last()).toBeInViewport({ ratio: 0.98 })
  await expect.poll(scrollLeft).toBeGreaterThan(0)
})
