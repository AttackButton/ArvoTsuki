import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { childNames, openTreeNoteInNewTab, trashViaContextMenu, treeRow } from './tree'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const notices = (page: Page) => page.getByRole('region', { name: 'Avisos da biblioteca' })
const undoButton = (page: Page) => notices(page).getByRole('button', { name: 'Desfazer', exact: true })
const confirmTrash = (page: Page) => page.getByRole('dialog')
  .getByRole('button', { name: 'Enviar para a lixeira', exact: true }).click()

async function historyKey(page: Page, key: 'Control+z' | 'Control+y' | 'Control+Shift+z') {
  // Sending keys directly detects focus lost to the editor after closing a note or a dialog.
  await expect(page.locator('[role="tree"]:focus-within')).toBeVisible()
  await page.keyboard.press(key)
}

test('excluir a nota aberta mantém o foco na árvore e permite desfazer e refazer sem perder a última edição', async ({ page }) => {
  const name = 'Artigo 5º'
  const row = treeRow(page, name)
  const trash = page.getByRole('button', { name: /^Lixeira · / })
  const id = (await row.getAttribute('data-id'))!
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await page.getByRole('tab', { name, exact: true }).click()
  await editor(page).press('Control+End')
  await page.keyboard.insertText(' Última revisão.')
  await trashViaContextMenu(page, name)
  await expect(row).toHaveCount(0)
  await expect(trash).toHaveAccessibleName('Lixeira · 1 item')
  // Moving the pointer to the replacement note does not hand it the shortcut.
  await expect(editor(page)).toContainText('Ideias para')
  await editor(page).hover()
  for (const redo of ['Control+y', 'Control+Shift+z'] as const) {
    await historyKey(page, 'Control+z')
    await expect(row).toHaveAttribute('data-id', id)
    await expect(trash).toHaveAccessibleName('Lixeira · 0 itens')
    expect(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).toContain('Última revisão.')
    await historyKey(page, redo)
    await expect(row).toHaveCount(0)
    await expect(trash).toHaveAccessibleName('Lixeira · 1 item')
    await expect(trash.locator('.library-trash-count')).toHaveText('1')
    expect(await page.evaluate(async () => (await window.desktop.listTrash()).map(item => item.id))).toEqual([id])
  }
})

test('sem outra aba, desfazer reabre a nota e refazer protege o conteúdo editado após a restauração', async ({ page }) => {
  const row = treeRow(page, 'Artigo 5º')
  await trashViaContextMenu(page, 'Artigo 5º')
  await expect(row).toHaveCount(0)
  await historyKey(page, 'Control+z')
  await expect(editor(page)).toContainText('Direitos fundamentais')
  await editor(page).press('Control+End')
  await page.keyboard.insertText(' Edição posterior.')
  await row.focus()
  await historyKey(page, 'Control+y')
  await expect(page.getByText(/Os itens restaurados mudaram/)).toBeVisible()
  await expect(row).toBeVisible()
  await expect(editor(page)).toContainText('Edição posterior.')
  expect(await page.evaluate(() => window.desktop.listTrash())).toEqual([])
})

test('Desfazer no aviso restaura em um passo o lote misto, a subárvore e a ordem entre irmãos', async ({ page }) => {
  const child = await page.evaluate(async () => {
    const api = window.desktop
    const parent = (await api.list()).find(item => item.name === 'Projetos')!.id
    await api.create('page', parent, 'Manter A')
    const folder = await api.create('notebook', parent, 'Planejamento')
    await api.create('page', parent, 'Orçamento')
    await api.create('page', parent, 'Manter B')
    return api.create('page', folder.id, 'Prazos', 'Prazos originais')
  })
  await page.reload()
  const hierarchy = () => page.evaluate(async () => (await window.desktop.list()).sort((a, b) => a.id.localeCompare(b.id)))
  const before = await hierarchy()
  await treeRow(page, 'ArcoVerde').click()
  for (const name of ['Planejamento', 'Orçamento']) {
    await treeRow(page, name).click({ modifiers: ['Control', 'Shift'] })
  }
  await expect(page.getByRole('treeitem', { selected: true })).toHaveCount(3)
  await trashViaContextMenu(page, 'Planejamento')
  await confirmTrash(page)
  await expect.poll(() => childNames(page, 'Projetos')).toEqual(['Manter A', 'Manter B'])
  await undoButton(page).click()
  await expect(treeRow(page, 'Planejamento')).toBeVisible()
  expect(await hierarchy()).toEqual(before)
  expect(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, child.id)).toContain('Prazos originais')
  expect(await page.evaluate(() => window.desktop.listTrash())).toEqual([])
})

test('o editor desfaz o texto e a árvore desfaz exclusões consecutivas mesmo com avisos desativados', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({ showActionNotices: false }))
  await page.reload()
  await trashViaContextMenu(page, 'ArcoVerde')
  await expect(treeRow(page, 'ArcoVerde')).toHaveCount(0)
  await trashViaContextMenu(page, 'Informática')
  await confirmTrash(page)
  await expect(treeRow(page, 'Informática')).toHaveCount(0)
  await expect(notices(page)).toHaveCount(0)

  const body = editor(page)
  await body.press('Control+End')
  await page.keyboard.insertText(' Ensaio no editor.')
  await expect(body).toContainText('Ensaio no editor.')
  await treeRow(page, 'Artigo 5º').hover()
  await page.keyboard.press('Control+z')
  await expect(body).not.toContainText('Ensaio no editor.')
  expect(await page.evaluate(async () => (await window.desktop.listTrash()).length)).toBe(2)

  await treeRow(page, 'Artigo 5º').focus()
  await historyKey(page, 'Control+z')
  await expect(treeRow(page, 'Informática')).toBeVisible()
  await expect(treeRow(page, 'ArcoVerde')).toHaveCount(0)
  await historyKey(page, 'Control+z')
  await expect(treeRow(page, 'ArcoVerde')).toBeVisible()
  await expect(body).not.toContainText('Ensaio no editor.')
})

test('a numeração das homônimas acompanha a restauração sem alterar os títulos nem sobrescrever a outra nota', async ({ page }) => {
  const [first, second] = await page.evaluate(async () => {
    const api = window.desktop
    const first = (await api.list()).find(item => item.name === 'ArcoVerde')!
    const second = await api.create('page', first.parentId, first.name, 'Outro projeto')
    return [first.id, second.id]
  })
  await page.reload()
  const row = (id: string) => page.locator('[role="treeitem"][data-id="' + id + '"]')
  await expect(row(first)).toContainText('(1/2)')
  await expect(row(second)).toContainText('(2/2)')
  await row(first).click({ button: 'right' })
  await page.getByRole('button', { name: /Enviar para a lixeira/ }).click()
  await expect(row(first)).toHaveCount(0)
  await expect(row(second)).toHaveText('ArcoVerde')
  await historyKey(page, 'Control+z')
  await expect(row(first)).toContainText('(1/2)')
  await expect(row(second)).toContainText('(2/2)')
  expect(await childNames(page, 'Projetos')).toEqual(['ArcoVerde', 'ArcoVerde'])
  expect(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, second)).toContain('Outro projeto')
})

test('o aviso anterior recupera seu próprio lote e o atalho configurado continua no topo da pilha', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({ shortcuts: { undo: 'Alt+Shift+u' } }))
  await page.reload()
  await trashViaContextMenu(page, 'ArcoVerde')
  await expect(undoButton(page)).toHaveCount(1)
  await trashViaContextMenu(page, 'Projetos')
  await confirmTrash(page)
  await expect(undoButton(page)).toHaveCount(2)
  await undoButton(page).first().click()
  await expect(treeRow(page, 'ArcoVerde')).toBeFocused()
  await expect(treeRow(page, 'Projetos')).toHaveCount(0)
  expect(await childNames(page, 'Recuperados')).toEqual(['ArcoVerde'])
  await page.keyboard.press('Alt+Shift+u')
  await expect(treeRow(page, 'Projetos')).toBeFocused()
  await expect(undoButton(page)).toHaveCount(0)
  expect(await childNames(page, 'Recuperados')).toEqual(['ArcoVerde'])
  expect(await childNames(page, 'Projetos')).toEqual([])
})

test('exclusão permanente não oferece Desfazer nem cria entrada na lixeira', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({ useTrash: false }))
  await page.reload()
  const row = treeRow(page, 'ArcoVerde')
  await row.click({ button: 'right' })
  await page.getByRole('button', { name: /Excluir permanentemente/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Excluir permanentemente', exact: true }).click()
  await expect(row).toHaveCount(0)
  await expect(notices(page)).toContainText('excluída permanentemente')
  await expect(undoButton(page)).toHaveCount(0)
  await treeRow(page, 'Projetos').press('Control+z')
  expect(await page.evaluate(() => window.desktop.listTrash())).toEqual([])
  expect(await childNames(page, 'Projetos')).toEqual([])
})
