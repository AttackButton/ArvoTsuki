import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const source = '<table><tr><td><strong>Azul</strong></td><td>Azul claro</td><td>Lado A</td></tr>' +
  '<tr><td>Verde</td><td>Laranja</td><td>Neutro</td></tr></table>\n\nAzul\n\n' +
  '<table><tr><td>Lado B</td><td>AZUL</td></tr><tr><td>Rosa</td><td>Branco</td></tr></table>\n\nFim'
const original = ['Azul', 'Azul claro', 'Lado A', 'Verde', 'Laranja', 'Neutro', 'Lado B', 'AZUL', 'Rosa', 'Branco']
const edit = (page: Page) => page.getByRole('button', { name: 'Editar', exact: true })
const menuItem = (page: Page, name: string) => page.locator('.popup').getByRole('button', { name, exact: true })

async function open(page: Page) {
  const id = await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    return id
  }, source)
  await page.reload()
  const note = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const cells = note.locator('th,td')
  await expect(cells).toHaveText(original)
  return { id, note, cells, tables: note.locator('table') }
}

async function search(page: Page, cell?: Locator) {
  if (cell) await cell.click({ button: 'right' })
  else await edit(page).click()
  await menuItem(page, 'Localizar células…').click()
  const dialog = page.getByRole('dialog', { name: 'Localizar células' })
  const scope = dialog.getByLabel('Pesquisar em')
  if (cell) await expect(scope).not.toHaveValue('all')
  else await expect(scope).toHaveValue('all')
  await dialog.getByLabel('Texto a procurar').fill('Azul')
  return dialog
}

async function copy(dialog: Locator, mode: string) {
  await dialog.getByLabel('Copiar como').selectOption(mode)
  await dialog.getByRole('button', { name: 'Copiar', exact: true }).click()
  await expect(dialog).toBeHidden()
}

test('Editar exige tabelas e o menu da célula restringe a busca à tabela clicada', async ({ page, app }) => {
  await edit(page).click()
  await expect(menuItem(page, 'Localizar células…')).toBeDisabled()
  await page.keyboard.press('Escape')
  const { cells, note, tables } = await open(page)
  const clipboard = () => app.evaluate(({ clipboard }) => clipboard.readText())
  const local = await search(page, cells.first())
  await copy(local, 'text')
  await expect.poll(clipboard).toBe('Azul\nAzul claro')

  const all = await search(page)
  await all.getByLabel('Correspondência').selectOption('exact')
  await all.getByLabel('Diferenciar maiúsculas de minúsculas').check()
  await all.getByLabel('Texto a procurar').fill('azul')
  await expect(all.getByRole('button', { name: 'Copiar', exact: true })).toBeDisabled()
  await all.getByLabel('Diferenciar maiúsculas de minúsculas').uncheck()
  await copy(all, 'text')
  await expect.poll(clipboard).toBe('Azul\nAZUL')
  await note.locator(':scope > p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+v')
  await expect(note.locator(':scope > p')).toHaveText(['Azul', 'Fim', 'Azul', 'AZUL'])
  await expect(tables).toHaveCount(2)
  await expect(cells).toHaveText(original)
})

test('Ctrl+V respeita o formato escolhido e o menu de colagem permite trocar a orientação', async ({ page }) => {
  const { note, tables } = await open(page)
  const end = note.locator(':scope > p').last()
  await end.click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  const matches = ['Azul', 'Azul claro', 'AZUL']
  async function checkPaste(rows: number, expected = matches) {
    await expect(tables).toHaveCount(3)
    await expect(tables.last().locator('tr')).toHaveCount(rows)
    await expect(tables.last().locator('th,td')).toHaveText(expected)
    await expect(tables.last().locator('strong')).toHaveText('Azul')
    await page.keyboard.press('Control+z')
    await expect(tables).toHaveCount(2)
  }
  for (const mode of ['column', 'row', 'table']) {
    await copy(await search(page), mode)
    await end.click()
    await page.keyboard.press('Control+v')
    if (mode === 'table') await checkPaste(2, [...matches, ''])
    else await checkPaste(mode === 'column' ? 3 : 1)
  }

  // A célula vazia que completa a última linha não pertence aos resultados.
  async function pasteAs(label: string) {
    await end.click({ button: 'right' })
    await menuItem(page, 'Colar tabela').click()
    await menuItem(page, label).click()
  }
  await pasteAs('Colar como linha')
  await checkPaste(1)
  await pasteAs('Colar como coluna')
  await checkPaste(3)
  await pasteAs('Uma célula por linha')
  await expect(note.locator(':scope > p')).toHaveText(['Azul', 'Fim', ...matches])
  await expect(tables).toHaveCount(2)
})

for (const [action, label, remaining, removed] of [
  ['clear', 'Limpar conteúdo', ['', '', 'Lado A', 'Verde', 'Laranja', 'Neutro', 'Lado B', '', 'Rosa', 'Branco'], 'Azul claro'],
  ['row', 'Excluir linhas', ['Verde', 'Laranja', 'Neutro', 'Rosa', 'Branco'], 'Lado B'],
  ['column', 'Excluir colunas', ['Lado A', 'Neutro', 'Lado B', 'Rosa'], 'Branco'],
] as const) {
  test(`${label} em duas tabelas confirma, desfaz em um passo e persiste ao reabrir`, async ({ page }) => {
    const { id, note, cells, tables } = await open(page)
    const dialog = await search(page)
    await dialog.getByRole('combobox', { name: 'Ação', exact: true }).selectOption(action)
    const review = dialog.getByRole('button', { name: 'Revisar alterações' })
    await review.click()
    const confirm = page.getByRole('dialog', { name: 'Confirmar alterações' })
    await expect(confirm.getByRole('button', { name: 'Cancelar' })).toBeFocused()
    if (action !== 'clear') {
      await expect(confirm).toContainText((action === 'row' ? '2' : '3') + ' outras células com dados serão apagadas.')
      await expect(confirm).toContainText(removed)
    }
    await confirm.getByRole('button', { name: 'Cancelar' }).click()
    await expect(cells).toHaveText(original)
    await expect(dialog.getByLabel('Texto a procurar')).toHaveValue('Azul')
    await review.click()
    await confirm.getByRole('button', { name: label, exact: true }).click()
    await expect(cells).toHaveText([...remaining])
    await expect(tables).toHaveCount(2)
    await expect(note.locator(':scope > p')).toHaveText(['Azul', 'Fim'])
    await page.keyboard.press('Control+z')
    await expect(cells).toHaveText(original)
    await expect(note.locator('strong')).toHaveText('Azul')
    await page.keyboard.press('Control+y')
    await expect(cells).toHaveText([...remaining])
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
      .not.toContain(removed)
    await page.reload()
    await expect(tables).toHaveCount(2)
    await expect(cells).toHaveText([...remaining])
  })
}

test('quando todas as linhas correspondem, a exclusão local remove só a tabela clicada', async ({ page }) => {
  const { cells, tables } = await open(page)
  const dialog = await search(page, tables.last().locator('td').first())
  await dialog.getByLabel('Texto a procurar').fill('o')
  await dialog.getByRole('combobox', { name: 'Ação', exact: true }).selectOption('row')
  await dialog.getByRole('button', { name: 'Revisar alterações' }).click()
  const confirm = page.getByRole('dialog', { name: 'Confirmar alterações' })
  await expect(confirm).toContainText('Uma tabela inteira será excluída.')
  await expect(tables).toHaveCount(2)
  await confirm.getByRole('button', { name: 'Excluir linhas', exact: true }).click()
  await expect(tables).toHaveCount(1)
  await expect(cells).toHaveText(original.slice(0, 6))
  await page.keyboard.press('Control+z')
  await expect(cells).toHaveText(original)
})
