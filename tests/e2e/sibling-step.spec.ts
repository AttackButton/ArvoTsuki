import type { Page } from '@playwright/test'
import { expect, launch, test } from './studyFixture'
import { childNames, treeRow } from './tree'

const up = (page: Page) => page.getByRole('button', { name: 'Subir seleção', exact: true })
const down = (page: Page) => page.getByRole('button', { name: 'Descer seleção', exact: true })

test('as setas deslocam blocos contíguos e intercalados um irmão por vez e gravam a ordem manual', async ({ page, app, dataDir }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const parent = (await api.list()).find(item => item.name === 'Projetos')!
    await api.create('page', parent.id, 'Lua')
    const sea = await api.create('notebook', parent.id, 'Mar')
    await api.create('page', sea.id, 'Maré')
    for (const name of ['Ilha', 'Ponte', 'Sol']) await api.create('page', parent.id, name)
    await api.setPreferences({ confirmMoveMultiple: false })
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await treeRow(page, 'Lua').click()
  await editor.fill('Texto da nota')
  await treeRow(page, 'Mar').click({ modifiers: ['Control', 'Shift'] })
  await treeRow(page, 'Ponte').click({ modifiers: ['Control', 'Shift'] })
  const selected = page.getByRole('treeitem', { selected: true })
  const rows = page.getByRole('group', { name: 'Itens de Projetos' }).getByRole('treeitem', { level: 2 })
  const order = () => rows.evaluateAll(items => items.map(item => item.ariaLabel))

  await editor.focus()
  await editor.press('Control+End')
  await editor.press('ArrowLeft')
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorOffset)).toBe(12)
  await down(page).click()
  await expect.poll(order).toEqual(['ArcoVerde', 'Ilha', 'Lua', 'Mar', 'Sol', 'Ponte'])
  await down(page).click()
  await expect.poll(order).toEqual(['ArcoVerde', 'Ilha', 'Sol', 'Lua', 'Mar', 'Ponte'])
  await expect(down(page)).toBeDisabled()
  await up(page).click()
  const final = ['ArcoVerde', 'Ilha', 'Lua', 'Mar', 'Ponte', 'Sol']
  await expect.poll(order).toEqual(final)
  expect(await selected.evaluateAll(items => items.map(item => item.ariaLabel))).toEqual(['Lua', 'Mar', 'Ponte'])
  await expect(treeRow(page, 'Lua')).toHaveAttribute('aria-current', 'page')
  await editor.press('!')
  await expect(editor).toHaveText('Texto da not!a')

  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed
  const reopened = await launch(dataDir)
  try {
    const win = await reopened.firstWindow()
    await expect(win.getByRole('textbox', { name: 'Conteúdo da nota' })).toHaveText('Texto da not!a')
    expect(await childNames(win, 'Projetos')).toEqual(final)
    expect(await childNames(win, 'Mar')).toEqual(['Maré'])
  } finally { await reopened.close() }
})

test('a confirmação move a seleção dentro de cada caderno e da raiz e permite voltar à ordem alfabética', async ({ page }) => {
  const roots = page.getByRole('treeitem', { level: 1 })
  const rootOrder = () => roots.evaluateAll(rows => rows.map(row => row.ariaLabel))
  await treeRow(page, 'Informática').click()
  await treeRow(page, 'Projetos').click({ modifiers: ['Control', 'Shift'] })
  await up(page).click()
  const dialog = page.getByRole('dialog', { name: 'Confirmar reordenação' })
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  expect(await rootOrder()).toEqual(['Estudos', 'Projetos'])
  expect(await childNames(page, 'Estudos')).toEqual(['Direito', 'Informática'])
  await up(page).click()
  await dialog.getByRole('button', { name: 'Reordenar', exact: true }).click()
  await expect.poll(rootOrder).toEqual(['Projetos', 'Estudos'])
  await expect.poll(() => childNames(page, 'Estudos')).toEqual(['Informática', 'Direito'])
  await expect(up(page)).toBeDisabled()
  await expect(down(page)).toBeEnabled()
  await expect(treeRow(page, 'Informática')).toHaveAttribute('aria-selected', 'true')
  await expect(treeRow(page, 'Projetos')).toHaveAttribute('aria-selected', 'true')
  await treeRow(page, 'Projetos').click()
  await page.getByRole('button', { name: /^Ordenar cadernos/ }).click()
  await page.getByRole('dialog', { name: 'Ordenar irmãos' }).getByRole('button', { name: 'Ordenar', exact: true }).click()
  await expect.poll(rootOrder).toEqual(['Estudos', 'Projetos'])
  expect(await childNames(page, 'Estudos')).toEqual(['Informática', 'Direito'])
  await treeRow(page, 'Projetos').press('Escape')
  await expect(up(page)).toBeDisabled()
  await expect(down(page)).toBeDisabled()
})
