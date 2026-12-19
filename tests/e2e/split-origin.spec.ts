import { expect, test } from './studyFixture'
import { openTreeNoteInNewTab } from './tree'

test('voltar da divisão realça só a aba de origem, inclusive já ativa ou reaberta, e respeita movimento reduzido', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const original = page.getByRole('tab', { name: 'Artigo 5º', exact: true })
  const side = page.locator('article[data-pane="1"]')
  const go = side.getByRole('button', { name: 'Ir para a aba de origem' })
  const active = page.locator('.page-tab.current')
  const pulses = () => active.evaluate(el => el.getAnimations().filter(a => a.id === 'tab-reveal').length)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await original.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Dividir aba', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Dividir à direita' }).click()
  await original.click()
  await expect(original).toHaveAttribute('aria-selected', 'true')
  expect(await pulses()).toBe(0)

  await go.click()
  await expect.poll(pulses).toBe(1)
  await expect(page.locator('article[data-pane="0"]').getByRole('textbox', { name: 'Conteúdo da nota' })).toBeFocused()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await go.click()
  await expect.poll(pulses).toBe(0)

  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await original.click({ button: 'middle' })
  await expect(original).toHaveCount(0)
  await side.locator('.split-title').click({ button: 'right' })
  await page.getByRole('group', { name: 'Dividir painel' }).getByRole('button', { name: 'Abrir nas abas' }).click()
  await expect(original).toHaveAttribute('aria-selected', 'true')
  await expect.poll(pulses).toBe(1)
  await expect(original).toBeInViewport()
})
