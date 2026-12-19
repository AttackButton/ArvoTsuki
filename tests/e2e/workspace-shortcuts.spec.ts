import { expect, test } from './studyFixture'
import { treeRow } from './tree'

test('a biblioteca usa as combinações salvas sem trocar a seleção ou capturar o editor', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({
    shortcuts: { treeRename: 'F8', treeNewTab: 'Ctrl+j', treeToggle: 'Alt+p', closeTab: 'Ctrl+Shift+ArrowUp' },
  }))
  await page.reload()
  const project = treeRow(page, 'ArcoVerde')
  const prompt = page.getByRole('dialog', { name: 'Renomear', exact: true })
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.press('F8')
  await expect(prompt).toHaveCount(0)
  await project.press('F2')
  await expect(prompt).toHaveCount(0)
  await project.press('F8')
  await expect(prompt.getByLabel('Nome')).toHaveValue('ArcoVerde')
  await page.keyboard.press('Escape')
  await expect(prompt).toBeHidden()
  await project.click({ button: 'right' })
  await expect(page.getByRole('button', { name: 'Renomear', exact: true }).locator('kbd')).toHaveText('F8')
  await page.keyboard.press('Escape')
  await project.press('Alt+p')
  await expect(project).toHaveAttribute('aria-selected', 'false')
  await project.press('Control+Space')
  await expect(project).toHaveAttribute('aria-selected', 'false')
  await project.press('Alt+p')
  await expect(project).toHaveAttribute('aria-selected', 'true')
  await project.press('Control+Enter')
  await expect(page.getByRole('tab')).toHaveText(['Artigo 5º'])
  await project.press('Control+j')
  await expect(page.getByRole('tab')).toHaveText(['Artigo 5º', 'ArcoVerde'])
  await project.press('Control+Shift+ArrowUp')
  await expect(page.getByRole('tab')).toHaveText(['Artigo 5º'])
  await page.getByRole('button', { name: 'Recentes', exact: true }).click()
  const recent = page.getByRole('group', { name: 'Notas recentes' }).getByRole('button', { name: 'ArcoVerde' })
  await recent.press('Control+Enter')
  await expect(recent).toBeVisible()
  await recent.press('Control+j')
  await expect(page.getByRole('tab')).toHaveText(['Artigo 5º', 'ArcoVerde'])
})

test('favoritos respeitam os atalhos de renomear, colar, selecionar e remover', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({
    shortcuts: { treeRename: 'F8', treeSelectAll: 'F9', favoriteRemove: 'F6', favoritePaste: 'Ctrl+Shift+p' },
    favorites: ['Fontes', 'Estudos'].map(name => ({ id: crypto.randomUUID(), name, kind: 'folder', parentId: null })),
  }))
  await page.reload()
  await page.getByRole('button', { name: 'Favoritos', exact: true }).click()
  const tree = page.getByRole('tree', { name: 'Árvore de favoritos' })
  const first = tree.getByRole('treeitem', { name: 'Fontes', exact: true })
  await first.press('F8')
  await expect(page.getByRole('dialog', { name: 'Renomear pasta' })).toBeVisible()
  await page.keyboard.press('Escape')
  await first.click({ button: 'right' })
  const paste = page.getByRole('button', { name: 'Colar aqui', exact: true })
  await expect(paste).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+P')
  await expect(paste.locator('kbd')).toHaveText('Ctrl+Shift+P')
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const note = (await window.desktop.list()).find(item => item.name === 'ArcoVerde')!
    await window.desktop.copyFavoriteTargets([note.id])
  })
  await tree.getByRole('treeitem', { name: 'Estudos' }).press('Control+v')
  await first.press('Control+Shift+p')
  await expect(tree.getByRole('treeitem', { name: 'ArcoVerde' })).toBeVisible()
  await first.press('F9')
  await expect(tree.getByRole('treeitem', { selected: true })).toHaveCount(3)
  await first.press('Delete')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await first.press('F6')
  await expect(page.getByRole('dialog', { name: 'Remover dos favoritos' })).toBeVisible()
})

test('o zoom aceita uma tecla transferida e o menu omite combinações removidas', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({
    shortcuts: { bold: '', zoomIn: 'Ctrl+b', navigateBack: '', navigateForward: '', closeTab: '', reopenTab: '' },
  }))
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const zoom = page.getByRole('button', { name: /^Zoom da nota/ })
  await editor.press('Control+=')
  await expect(zoom).toHaveText('100%')
  await editor.press('Control+b')
  await expect(zoom).toHaveText('110%')
  await expect(page.getByRole('button', { name: 'Voltar', exact: true })).toHaveAttribute('title', 'Voltar')
  await expect(page.getByRole('button', { name: 'Avançar', exact: true })).toHaveAttribute('title', 'Avançar')
  await page.getByRole('tab').click({ button: 'right' })
  for (const name of ['Fechar aba', 'Reabrir última aba fechada']) {
    const item = page.getByRole('menuitem', { name, exact: true })
    await expect(item).toBeVisible()
    await expect(item).not.toHaveAttribute('aria-keyshortcuts')
    await expect(item.locator('kbd')).toHaveCount(0)
  }
})
