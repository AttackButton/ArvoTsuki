import type { Page } from '@playwright/test'
import { mkdir, rename, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './studyFixture'
import { treeRow } from './tree'

const direct = 'Abrir todas as notas em novas abas'
const recursive = 'Abrir notas deste caderno e dos subcadernos em abas'

async function itemMenu(page: Page, name: string) {
  await treeRow(page, name).click({ button: 'right' })
  return page.getByRole('group', { name: 'item', exact: true })
}

test('abre as notas do nível ou dos subcadernos na ordem da árvore e preserva as abas existentes', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const tree = await api.list()
    const projects = tree.find(item => item.name === 'Projetos')!
    const article = tree.find(item => item.name === 'Artigo 5º')!
    const workshop = await api.create('notebook', projects.id, 'Oficina')
    await api.create('page', workshop.id, 'Rascunho')
    const archive = await api.create('notebook', workshop.id, 'Arquivo')
    await api.create('page', archive.id, 'Anexo')
    const shared = await api.create('notebook', projects.id, 'Reuniões')
    await api.create('page', shared.id, 'Decisões')
    const summary = await api.create('page', projects.id, 'Resumo')
    await api.setPreferences({ openPageIds: [summary.id, article.id], lastPageId: article.id })
  })
  await page.reload()
  const tabs = page.getByRole('tab')
  const active = page.getByRole('tab', { selected: true })
  await expect(tabs).toHaveText(['Resumo', 'Artigo 5º'])
  const directTabs = ['Resumo', 'Artigo 5º', 'ArcoVerde']
  const allTabs = [...directTabs, 'Rascunho', 'Anexo', 'Decisões']

  let menu = await itemMenu(page, 'Projetos')
  await menu.getByRole('button', { name: `${direct} (2)`, exact: true }).click()
  await expect(tabs).toHaveText(directTabs)
  await expect(active).toHaveText('ArcoVerde')
  await page.getByRole('tab', { name: 'Resumo', exact: true }).click()

  for (let attempt = 0; attempt < 2; attempt++) {
    menu = await itemMenu(page, 'Projetos')
    await menu.getByRole('button', { name: `${recursive} (5)`, exact: true }).click()
    await expect(tabs).toHaveText(allTabs)
    await expect(active).toHaveText('Resumo')
  }
  await page.reload()
  await expect(tabs).toHaveText(allTabs)
  await expect(active).toHaveText('Resumo')
})

test('o menu oferece os dois escopos de acordo com as notas disponíveis no caderno', async ({ page }) => {
  for (const [name, count] of [['Estudos', 1], ['Informática', 0]] as const) {
    const menu = await itemMenu(page, name)
    await expect(menu.getByRole('button', { name: `${direct} (0)`, exact: true })).toBeDisabled()
    await expect(menu.getByRole('button', { name: `${recursive} (${count})`, exact: true })).toBeEnabled({ enabled: count > 0 })
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
  }
  const menu = await itemMenu(page, 'Artigo 5º')
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('button', { name: direct })).toHaveCount(0)
  await expect(menu.getByRole('button', { name: recursive })).toHaveCount(0)
})

test('abrir as abas do caderno pode ser repetido após uma falha ao gravar as preferências', async ({ page, dataDir }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const note = (await api.list()).find(item => item.name === 'ArcoVerde')!
    await api.create('page', note.parentId, 'Planejamento')
    await api.create('page', note.parentId, 'Cronograma')
    await api.setPreferences({ openPageIds: [note.id], lastPageId: note.id })
  })
  await page.reload()
  const tabs = page.getByRole('tab')
  const alert = page.getByRole('alert')
  await expect(tabs).toHaveText(['ArcoVerde'])
  const path = join(dataDir, 'preferences.json')
  const backup = path + '.backup'
  await rename(path, backup)
  try {
    await mkdir(path)
    const menu = await itemMenu(page, 'Projetos')
    await menu.getByRole('button', { name: `${direct} (3)`, exact: true }).click()
    await expect(alert).toBeVisible()
    await expect(tabs).toHaveText(['ArcoVerde'])
    await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' })).toBeEditable()
  } finally {
    await rmdir(path)
    await rename(backup, path)
  }
  const menu = await itemMenu(page, 'Projetos')
  await menu.getByRole('button', { name: `${direct} (3)`, exact: true }).click()
  const expected = ['ArcoVerde', 'Planejamento', 'Cronograma']
  await expect(tabs).toHaveText(expected)
  await expect(alert).toBeHidden()
  await page.reload()
  await expect(tabs).toHaveText(expected)
  await expect(page.getByRole('tab', { selected: true })).toHaveText('ArcoVerde')
})
