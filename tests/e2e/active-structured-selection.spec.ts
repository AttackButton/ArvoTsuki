import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow } from './tree'

const source = 'Artigo 5º'
const other = 'ArcoVerde'

async function openNote(page: Page, markdown: string) {
  await page.evaluate(async text => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, text, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toBeEditable()
  return editor
}

async function roundTripInTree(page: Page) {
  await treeRow(page, other).click()
  await expect(page.getByRole('tab')).toHaveText([other])
  await treeRow(page, source).click()
  await expect(page.getByRole('tab')).toHaveText([source])
  await expect(treeRow(page, source)).toBeFocused()
}

for (const via of ['pela árvore', 'pelas abas']) {
  test('voltar ' + via + ' mantém os marcadores intercalados e o alcance de Ctrl+L', async ({ page }) => {
    const editor = await openNote(page, '1. Alfa\n2. Beta\n3. Gama')
    const tab = (name: string) => page.getByRole('tab', { name, exact: true })
    if (via === 'pelas abas') {
      await openTreeNoteInNewTab(page, other)
      await tab(source).click()
    }
    const marker = async (index: number) => {
      const box = (await editor.locator('li').nth(index).boundingBox())!
      await page.mouse.click(box.x - 12, box.y + 9)
    }
    const picks = editor.locator('.marker-line-picked')
    await marker(0)
    await page.keyboard.down('Control')
    try { await marker(1) } finally { await page.keyboard.up('Control') }
    await expect(picks).toHaveText(['Alfa', 'Gama'])

    if (via === 'pela árvore') await roundTripInTree(page)
    else {
      await tab(other).click()
      await editor.getByText(/Ideias para/).click()
      await expect(page.locator('.selection-indicator')).toBeHidden()
      await tab(source).click()
    }
    await expect(picks).toHaveText(['Alfa', 'Gama'])
    await expect(page.locator('.selection-indicator')).toHaveText('2 linhas selecionadas')
    await editor.press('Control+l')
    await expect(editor.locator('li[data-task-checked] > p')).toHaveText(['Alfa', 'Gama'])
  })
}

for (const axis of ['row', 'column']) {
  test('voltar pela árvore preserva a seleção de ' + (axis === 'row' ? 'linhas' : 'colunas') + ' alternadas ao copiar', async ({ page, app }) => {
    const rows = ['ABC', 'DEF', 'GHI'].map(row =>
      '<tr>' + [...row].map(text => '<td>' + text + '</td>').join('') + '</tr>')
    const editor = await openNote(page, 'Antes\n\n<table>' + rows.join('') + '</table>\n\nDepois')
    const selected = editor.locator('table .selectedCell')
    await editor.locator('td').first().click({ button: 'right' })
    await page.locator('.popup').getByRole('button', { name: 'Selecionar linhas ou colunas…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Selecionar linhas ou colunas' })
    await dialog.getByLabel('Aplicar em').selectOption(axis)
    await dialog.getByLabel('Padrão').selectOption('odd')
    await dialog.getByRole('button', { name: 'Selecionar', exact: true }).click()
    const expected = axis === 'row' ? [...'ABCGHI'] : [...'ACDFGI']
    await expect(selected).toHaveText(expected)

    await roundTripInTree(page)
    await expect(selected).toHaveText(expected)
    await editor.press('Control+c')
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(expected.join('\n'))
  })
}
