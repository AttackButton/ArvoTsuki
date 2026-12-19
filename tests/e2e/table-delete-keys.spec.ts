import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const grid = '<table><tr><th>Área</th><th>Página</th><th>Ano</th></tr>' +
  '<tr><td>Arte</td><td>10</td><td>2025</td></tr>' +
  '<tr><td>Música</td><td>12</td><td>2026</td></tr></table>'

async function open(page: Page, html = grid, confirmTableDeletion = true) {
  const id = await page.evaluate(async ({ html, confirmTableDeletion }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Antes\n\n' + html + '\n\nDepois', (await api.readPage(id)).revision)
    await api.setPreferences({ confirmTableDeletion })
    return id
  }, { html, confirmTableDeletion })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const menu = page.locator('.popup')
  const item = (name: string) => menu.getByRole('button', { name, exact: true })
  const size = menu.locator('.table-menu-size')
  const dialog = page.getByRole('dialog')
  return { id, editor, cells: editor.locator('td'), item, size, dialog }
}

test('Alt+Delete confirma a linha do cursor e Ctrl+Z restaura inclusive a última edição', async ({ page }) => {
  const { id, editor, cells, item, size, dialog } = await open(page)
  await cells.nth(1).click({ button: 'right' })
  await expect(size).toContainText('3 linhas × 3 colunas')
  await expect(item('Excluir linha').locator('kbd')).toHaveText('Alt+Delete')
  await expect(item('Excluir coluna').locator('kbd')).toHaveText('Alt+Shift+Delete')
  await page.keyboard.press('Escape')
  await cells.nth(1).click()
  await page.keyboard.press('End')
  await page.keyboard.insertText('5')
  await page.keyboard.press('Alt+Delete')
  await expect(dialog).toHaveAccessibleName('Excluir linha?')
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(cells.nth(1)).toHaveText('105')
  await expect(editor).toBeFocused()
  await page.keyboard.press('Alt+Delete')
  await dialog.getByRole('button', { name: 'Excluir linha' }).click()
  const remaining = ['Música', '12', '2026']
  await expect(cells).toHaveText(remaining)
  await editor.press('Control+z')
  await expect(cells).toHaveText(['Arte', '105', '2025', ...remaining])
  await editor.press('Control+y')
  await expect(cells).toHaveText(remaining)
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).not.toContain('Arte')
  await page.reload()
  await expect(cells).toHaveText(remaining)
  await cells.nth(1).click()
  await page.getByRole('button', { name: 'Opções da tabela', exact: true }).click()
  await expect(size).toContainText('2 linhas × 3 colunas')
})

test('Alt+Shift+Delete na célula do meio respeita a preferência e remove a coluna com o cabeçalho', async ({ page }) => {
  const { editor, cells, size, dialog } = await open(page, grid, false)
  await cells.nth(1).click()
  await page.keyboard.press('Alt+Shift+Delete')
  await expect(editor.locator('th')).toHaveText(['Área', 'Ano'])
  await expect(cells).toHaveText(['Arte', '2025', 'Música', '2026'])
  await expect(dialog).toHaveCount(0)
  await cells.nth(1).click({ button: 'right' })
  await expect(size).toContainText('3 linhas × 2 colunas')
  await page.keyboard.press('Escape')
  await editor.press('Control+z')
  await expect(editor.locator('th')).toHaveText(['Área', 'Página', 'Ano'])
  await expect(cells).toHaveCount(6)
})

test('o atalho de coluna confirma e exclui só as colunas intercaladas selecionadas', async ({ page }) => {
  const { cells, item, dialog, editor } = await open(page)
  await cells.first().click({ button: 'right' })
  await item('Selecionar linhas ou colunas…').click()
  await dialog.getByLabel('Aplicar em').selectOption('column')
  await dialog.getByLabel('Padrão').selectOption('odd')
  await dialog.getByRole('button', { name: 'Selecionar', exact: true }).click()
  await expect(editor.locator('.selectedCell')).toHaveCount(6)
  await expect(editor).toBeFocused()
  await page.keyboard.press('Alt+Shift+Delete')
  await expect(dialog).toContainText('6 células')
  await dialog.getByRole('button', { name: 'Excluir 2 colunas' }).click()
  await expect(editor.locator('th,td')).toHaveText(['Página', '10', '12'])
  await editor.press('Control+z')
  await expect(cells).toHaveText(['Arte', '10', '2025', 'Música', '12', '2026'])
})

test('as dimensões contam as posições de uma mescla e os atalhos protegem a última linha e coluna da tabela interna', async ({ page }) => {
  const { editor, size, dialog } = await open(page, '<table><tr><th colspan="3">Título</th></tr>' +
    '<tr><td>Antes</td><td><table><tr><td>Única</td></tr></table></td><td>Fim</td></tr></table>')
  await editor.locator('th').click({ button: 'right' })
  await expect(size).toContainText('2 linhas × 3 colunas')
  await page.keyboard.press('Escape')
  const inner = editor.locator('table table td')
  await inner.click({ button: 'right' })
  await expect(size).toContainText('1 linha × 1 coluna')
  await page.keyboard.press('Escape')
  await inner.click()
  for (const key of ['Alt+Delete', 'Alt+Shift+Delete']) {
    await page.keyboard.press(key)
    await expect(dialog).toHaveCount(0)
    await expect(inner).toHaveText('Única')
    await expect(editor.locator('table')).toHaveCount(2)
  }
})
