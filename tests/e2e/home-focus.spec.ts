import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const original = 'Consulte a Referência para detalhes.'

for (const link of [true, false]) test('Ctrl+Home imediato mantém o cursor no início ao ' +
  (link ? 'voltar de um link' : 'trocar de aba sem links'), async ({ app, page, dataDir }) => {
  const { id, href, markdown } = await page.evaluate(async ({ link, original }) => {
    const api = window.desktop
    const target = await api.create('page', null, 'Destino', 'Conteúdo do destino')
    const href = 'notarium://note/' + target.id
    const markdown = link ? original.replace('Referência', '[Referência](' + href + ')') : original
    const { id } = await api.create('page', null, 'Roteiro', markdown)
    await api.setPreferences({ lastPageId: id, openPageIds: [id, target.id] })
    return { id, href, markdown }
  }, { link, original })
  await page.reload()
  const area = editor(page)
  await expect(area).toHaveText(original)
  if (link) {
    const anchor = area.getByRole('link', { name: 'Referência' })
    await anchor.click()
    await anchor.click({ modifiers: ['Control'] })
  } else {
    await area.click()
    await page.keyboard.press('End')
    await page.getByRole('tab', { name: 'Destino', exact: true }).click()
  }
  await expect(area).toHaveText('Conteúdo do destino')

  // Measure the actual shortcut in the editor, independently of the navigation click.
  const timing = await page.evaluateHandle(() => {
    const times = { focus: NaN, home: NaN }
    document.addEventListener('focusin', e => {
      if (e.target instanceof HTMLElement && e.target.isContentEditable) times.focus = performance.now()
    }, true)
    document.addEventListener('keydown', e => {
      if (e.ctrlKey && e.key === 'Home') times.home = performance.now()
    }, true)
    return times
  })
  if (link) await page.getByRole('button', { name: 'Voltar à nota de origem', exact: true }).click()
  else await page.getByRole('tab', { name: 'Roteiro', exact: true }).click()
  await page.waitForFunction(text => document.activeElement?.textContent === text && !!getSelection()?.anchorOffset, original)
  await page.keyboard.press('Control+Home')
  const { focus, home } = await timing.jsonValue()
  expect(home - focus).toBeGreaterThanOrEqual(0)
  expect(home - focus).toBeLessThan(200)
  // Let any delayed selection restoration finish before testing the insertion point.
  await page.waitForFunction(time => performance.now() > time + 200, home)
  await page.keyboard.press('z')
  await expect(area).toHaveText('z' + original)
  await page.keyboard.press('Control+z')
  await expect(area).toHaveText(original)
  await page.keyboard.press('Control+y')
  await page.keyboard.press('Control+s')
  const saved = () => readFile(join(dataDir, 'pages', id + '.md'), 'utf8')
  await expect.poll(saved).toContain('z' + markdown)
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const note = editor(await reopened.firstWindow())
    await expect(note).toHaveText('z' + original)
    if (link) await expect(note.getByRole('link')).toHaveAttribute('href', href)
    else await expect(note.getByRole('link')).toHaveCount(0)
  } finally { await closeTestApp(reopened) }
  expect(await saved()).toContain('z' + markdown)
})
