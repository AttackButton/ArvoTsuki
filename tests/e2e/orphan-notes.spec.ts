import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { treeRow } from './tree'

async function orphanNotes(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Notas órfãs…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Notas órfãs', exact: true })
  await expect(dialog.getByRole('status')).toHaveText('2 notas órfãs')
  return dialog
}

test('filtra as notas isoladas e abre o resultado mesmo com a contagem de links desativada', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    const target = (await api.list()).find(item => item.name === 'ArcoVerde')!
    await api.savePage(source, 'Consultar o [projeto](arvotsuki://note/' + target.id + ').', (await api.readPage(source)).revision)
    await api.create('page', target.parentId, 'Revisão', 'Consultar o [site](https://example.org).')
    await api.setPreferences({ showLinkCounts: false })
  })
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' })).toContainText('Consultar o projeto')
  const dialog = await orphanNotes(page)
  const source = dialog.getByRole('button', { name: /Abrir nota · Estudos › Direito › Constitucional › Artigo 5º/ })
  const isolated = dialog.getByRole('button', { name: 'Abrir nota · Projetos › Revisão' })
  await expect(source).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Abrir nota · Projetos › ArcoVerde' })).toHaveCount(0)
  await dialog.getByRole('checkbox', { name: 'Somente notas isoladas' }).check()
  await expect(source).toBeHidden()
  await expect(dialog.getByRole('status')).toHaveText('1 de 2 notas órfãs')
  await dialog.getByRole('searchbox', { name: 'Buscar por nome ou caminho' }).fill('projetos/revisao')
  await isolated.click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('tab', { name: 'Revisão', selected: true })).toBeVisible()
  await expect(treeRow(page, 'Revisão')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('tab', { name: 'Artigo 5º' })).toBeVisible()
})

test('a busca de órfãs funciona sem abas e abre a nota pelo teclado', async ({ page }) => {
  await page.getByRole('tab').click({ button: 'middle' })
  await expect(page.getByRole('tab')).toHaveCount(0)
  const dialog = await orphanNotes(page)
  const search = dialog.getByRole('searchbox', { name: 'Buscar por nome ou caminho' })
  await expect(search).toBeFocused()
  await search.fill('Projetos')
  await expect(dialog.getByRole('listitem')).toHaveCount(1)
  await search.press('ArrowDown')
  await expect(dialog.getByRole('button', { name: 'Abrir nota · Projetos › ArcoVerde' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('tab', { name: 'ArcoVerde', selected: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' })).toContainText('Ideias para o meu espaço')
})
