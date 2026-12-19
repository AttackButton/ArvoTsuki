import type { Page } from '@playwright/test'
import { expect, launch, test } from './studyFixture'
import { headerControls } from './header'
import { treeRow } from './tree'

const toggle = (page: Page) => page.getByRole('checkbox', { name: 'Ocultar cabeçalho em todas as notas', exact: true })
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const header = (page: Page) => page.locator('.paper .property-header')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('oculta o cabeçalho inteiro entre notas e sessões e restaura o conteúdo de cada nota', async ({ page, app, dataDir }) => {
  const original = await page.evaluate(async () => {
    const api = window.desktop
    const first = (await api.preferences()).lastPageId!
    const other = (await api.list()).find(item => item.name === 'ArcoVerde')!
    await api.updateTags((await api.tags()).revision, { type: 'create', path: 'Revisão', pageId: first })
    const state = await api.updateHeaders((await api.headers()).revision, { type: 'page', pageId: first, layout: {
      fields: [{ kind: 'name' }, { kind: 'created' }, { kind: 'path' }, { kind: 'tags' },
        { kind: 'text', name: 'Autor', value: 'Ana' }],
    } })
    return api.updateHeaders(state.revision, { type: 'page', pageId: other.id, layout: {
      fields: [{ kind: 'text', name: 'Projeto', value: 'Aplicativo' }, { kind: 'name' }],
    } })
  })
  await page.reload()
  const controls = headerControls(page)
  await expect(button(page, 'Editar valor de Autor')).toHaveText('Ana')
  await expect(header(page).locator('.page-tags')).toContainText('Revisão')
  await expect(button(page, 'Adicionar propriedade')).toBeVisible()
  await controls.button.click()
  await expect(toggle(page)).not.toBeChecked()
  await controls.path.check()
  await controls.date.uncheck()
  await expect(header(page).locator('.page-library-path')).toContainText('Constitucional')
  await toggle(page).check()
  await expect(controls.path).toBeDisabled()
  await expect(controls.path).toBeChecked()
  await expect(header(page)).toBeHidden()
  await expect(button(page, 'Adicionar propriedade')).toBeHidden()
  await expect(button(page, 'Editar cabeçalho e modelos')).toBeHidden()
  await expect(button(page, 'Adicionar tag')).toBeVisible()
  await treeRow(page, 'ArcoVerde').click()
  await expect(editor(page)).toContainText('Ideias para o meu espaço')
  await expect(header(page)).toBeHidden()
  const stopped = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await stopped
  const reopened = await launch(dataDir)
  try {
    const win = await reopened.firstWindow()
    await expect(editor(win)).toContainText('Ideias para o meu espaço')
    await expect(header(win)).toBeHidden()
    const options = headerControls(win)
    await options.button.click()
    await expect(toggle(win)).toBeChecked()
    await toggle(win).uncheck()
    await expect(button(win, 'Editar valor de Projeto')).toHaveText('Aplicativo')
    await expect(header(win).locator('.page-name')).toHaveText('ArcoVerde')
    await expect(button(win, 'Adicionar propriedade')).toBeVisible()
    await treeRow(win, 'Artigo 5º').click()
    await expect(button(win, 'Editar valor de Autor')).toHaveText('Ana')
    await expect(header(win).locator('.page-library-path')).toContainText('Constitucional')
    await expect(header(win).locator('.page-tags')).toContainText('Revisão')
    await expect(header(win).locator('time.page-created-at')).toBeHidden()
    expect(await win.evaluate(() => window.desktop.headers())).toEqual(original)
  } finally { await reopened.close() }
})

test('mantém a edição das propriedades disponível e permite restaurar o cabeçalho pela paleta', async ({ page }) => {
  const controls = headerControls(page)
  await controls.button.click()
  await toggle(page).check()
  await button(page, 'Adicionar propriedade…').click()
  const dialog = page.getByRole('dialog', { name: 'Adicionar propriedade', exact: true })
  await dialog.getByLabel('Nome da propriedade', { exact: true }).fill('Curso')
  await dialog.getByLabel('Valor', { exact: true }).fill('História')
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(header(page)).toBeHidden()
  await controls.button.press('Enter')
  await expect(toggle(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await editor(page).press('Control+p')
  const search = page.getByRole('dialog', { name: 'Paleta de comandos' }).getByRole('combobox')
  await search.fill('Mostrar cabeçalho em todas as notas')
  await search.press('Enter')
  await expect(button(page, 'Editar valor de Curso')).toHaveText('História')
})

test('um nome inválido continua visível para correção ao tentar ocultar o cabeçalho', async ({ page }) => {
  await header(page).locator('.page-name h1 button').dblclick()
  const name = header(page).getByRole('textbox', { name: 'Nome da nota', exact: true })
  await name.fill(' ')
  await headerControls(page).button.click()
  await toggle(page).click()
  await expect(toggle(page)).not.toBeChecked()
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  await name.fill('Revisão')
  await name.press('Enter')
  await expect(header(page).locator('.page-name')).toHaveText('Revisão')
})

test('o cabeçalho básico também pode ser ocultado durante a leitura com o plugin desativado', async ({ page }) => {
  await button(page, 'Ferramentas').click()
  await button(page, 'Preferências').click()
  const prefs = page.getByRole('dialog', { name: 'Preferências' })
  await prefs.locator('.plugin-preferences > summary').click()
  await prefs.getByRole('switch', { name: 'Propriedades', exact: true }).uncheck()
  await prefs.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(prefs).toBeHidden()
  await expect(header(page)).toBeHidden()
  await button(page, 'Modo somente leitura').click()
  const title = page.locator('.paper .page-name')
  const date = page.locator('.paper time.page-created-at')
  await expect(title).toHaveText('Artigo 5º')
  await expect(date).toBeVisible()
  await page.getByRole('toolbar', { name: 'Leitura' }).getByRole('button', { name: 'Cabeçalho', exact: true }).click()
  await toggle(page).check()
  await expect(title).toBeHidden()
  await expect(date).toBeHidden()
  await expect(editor(page)).toHaveAttribute('aria-readonly', 'true')
  await button(page, 'Editar nota').click()
  await expect(editor(page)).toBeEditable()
  await expect(title).toBeHidden()
  await headerControls(page).button.click()
  await toggle(page).uncheck()
  await expect(title).toBeVisible()
  await expect(date).toBeVisible()
})
