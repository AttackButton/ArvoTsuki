import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { treeRow } from './tree'

const star = (page: Page) => page.getByRole('button', { name: 'Favoritos', exact: true })
const panel = (page: Page) => page.getByRole('region', { name: 'Favoritos', exact: true })
const favorite = (page: Page, name: string) => panel(page).getByRole('treeitem', { name, exact: true })
const library = (page: Page) => page.evaluate(() => window.desktop.list())

test('uma pasta de favoritos reúne notas de cadernos diferentes, seleciona seu conteúdo e abre as notas em abas', async ({ page }) => {
  const original = await library(page)
  const noteNames = ['Artigo 5º', 'ArcoVerde']
  await star(page).click()
  await panel(page).getByRole('button', { name: 'Nova pasta de favoritos' }).click()
  await page.getByRole('textbox', { name: 'Nome da pasta' }).fill('Semana')
  await page.getByRole('button', { name: 'Criar pasta', exact: true }).click()
  const folder = favorite(page, 'Semana')
  await expect(folder).toBeVisible()

  await treeRow(page, 'Artigo 5º').dragTo(folder)
  await expect(favorite(page, 'Artigo 5º')).toBeVisible()
  await treeRow(page, 'ArcoVerde').click({ button: 'right' })
  await page.getByText('Copiar para Favoritos', { exact: true }).click()
  await folder.click({ button: 'right' })
  await page.getByRole('button', { name: 'Colar aqui', exact: true }).click()
  await expect(favorite(page, 'ArcoVerde')).toBeVisible()

  const folderId = await folder.getAttribute('data-favorite-id')
  await expect.poll(() => page.evaluate(async id => {
    const { favorites } = await window.desktop.preferences()
    return favorites.flatMap(entry => entry.parentId === id && entry.kind === 'shortcut' ? [entry.targetId] : [])
  }, folderId)).toEqual(noteNames.map(name => original.find(node => node.name === name)!.id))
  await folder.click({ button: 'right' })
  await page.getByText('Selecionar conteúdo', { exact: true }).click()
  for (const name of noteNames) {
    await expect(favorite(page, name)).toHaveAttribute('aria-selected', 'true')
  }

  await folder.click({ button: 'right' })
  await page.getByText('Abrir todas as notas em abas', { exact: true }).click()
  await expect(page.getByRole('tab')).toHaveText(noteNames)
  expect(await library(page)).toEqual(original)
})

test('arrastar um caderno para a estrela cria um único atalho que acompanha as notas do caderno', async ({ page }) => {
  const original = await library(page)
  const projects = original.find(node => node.name === 'Projetos')!
  await treeRow(page, 'Projetos').dragTo(star(page))
  await expect.poll(() => page.evaluate(async () => (await window.desktop.preferences()).favorites)).toEqual([
    expect.objectContaining({ kind: 'shortcut', targetId: projects.id, parentId: null }),
  ])
  expect(await library(page)).toEqual(original)

  await page.evaluate(id => window.desktop.create('page', id, 'Cronograma'), projects.id)
  await page.reload()
  const notebook = treeRow(page, 'Projetos')
  await expect(notebook).toBeVisible()
  if (await notebook.getAttribute('aria-expanded') === 'false')
    await notebook.getByRole('button', { name: 'Expandir Projetos' }).click()
  await treeRow(page, 'Cronograma').click({ button: 'right' })
  await page.getByText('Encontrar nos Favoritos', { exact: true }).click()
  await page.getByRole('button', { name: 'Favoritos · pelo caderno Projetos', exact: true }).click()
  const shortcut = favorite(page, 'Projetos')
  await expect(shortcut).toHaveAttribute('aria-selected', 'true')
  await shortcut.click({ button: 'right' })
  await page.getByText('Escolher notas para abrir…', { exact: true }).click()
  const chooser = page.getByRole('dialog', { name: 'Escolher notas para abrir' })
  await chooser.getByRole('checkbox', { name: /Cronograma/ }).check()
  await chooser.getByRole('button', { name: 'Abrir selecionadas' }).click()
  await expect(page.getByRole('tab', { name: 'Cronograma', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'ArcoVerde', exact: true })).toHaveCount(0)
  if (!await panel(page).isVisible()) await star(page).click()
  await shortcut.click({ button: 'right' })
  await page.getByText('Abrir todas as notas em abas', { exact: true }).click()
  await expect(page.getByRole('tab', { name: 'ArcoVerde', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Cronograma', exact: true })).toBeVisible()
})

test('os menus dos Recentes e da biblioteca adicionam itens à pasta de favoritos escolhida', async ({ page }) => {
  const original = await library(page)
  await treeRow(page, 'Artigo 5º').click()
  await page.getByRole('button', { name: 'Recentes', exact: true }).click()
  const recent = page.getByRole('group', { name: 'Notas recentes' })
  await recent.getByRole('button', { name: 'Artigo 5º', exact: true }).click({ button: 'right' })
  await page.getByText('Adicionar aos favoritos', { exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Adicionar aos favoritos' })
  await dialog.getByRole('button', { name: 'Nova pasta…' }).click()
  await dialog.getByRole('textbox', { name: 'Nome da nova pasta' }).fill('Referências')
  await dialog.getByRole('button', { name: 'Adicionar', exact: true }).click()
  await expect(dialog).toBeHidden()

  await treeRow(page, 'Projetos').click({ button: 'right' })
  await page.getByText('Adicionar aos favoritos', { exact: true }).click()
  await dialog.getByRole('combobox', { name: 'Pasta de destino' }).selectOption({ label: 'Favoritos / Referências' })
  await dialog.getByRole('button', { name: 'Adicionar', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(() => page.evaluate(async () => {
    const { favorites } = await window.desktop.preferences()
    const folder = favorites.find(entry => entry.kind === 'folder' && entry.name === 'Referências')
    return favorites.flatMap(entry => entry.kind === 'shortcut' && entry.parentId === folder?.id ? [entry.targetId] : [])
  })).toEqual(['Artigo 5º', 'Projetos'].map(name => original.find(item => item.name === name)!.id))
  expect(await library(page)).toEqual(original)
})

test('mover pastas conserva os atalhos, a busca revela a hierarquia e os menus localizam cada ocorrência', async ({ page }) => {
  const ids = await page.evaluate(async () => {
    const tree = await window.desktop.list()
    const article = tree.find(node => node.name === 'Artigo 5º')!
    const projectPage = tree.find(node => node.name === 'ArcoVerde')!
    const study = crypto.randomUUID(), week = crypto.randomUUID(), archive = crypto.randomUUID()
    const weeklyArticle = crypto.randomUUID(), archivedArticle = crypto.randomUUID()
    await window.desktop.setPreferences({ favorites: [
      { id: study, parentId: null, kind: 'folder', name: 'Estudo' },
      { id: week, parentId: null, kind: 'folder', name: 'Semana' },
      { id: archive, parentId: null, kind: 'folder', name: 'Arquivo' },
      { id: weeklyArticle, parentId: week, kind: 'shortcut', targetId: article.id },
      { id: archivedArticle, parentId: archive, kind: 'shortcut', targetId: article.id },
      { id: crypto.randomUUID(), parentId: week, kind: 'shortcut', targetId: projectPage.id },
    ] })
    return { study, week, weeklyArticle, archivedArticle }
  })
  await page.reload()
  await star(page).click()
  await favorite(page, 'Semana').dragTo(favorite(page, 'Estudo'))
  await expect.poll(() => page.evaluate(async id => {
    return (await window.desktop.preferences()).favorites.find(entry => entry.id === id)?.parentId
  }, ids.week)).toBe(ids.study)

  await page.reload()
  await star(page).click()
  const search = panel(page).getByRole('searchbox', { name: 'Pesquisar favoritos' })
  await search.fill('arcoverde')
  for (const name of ['Estudo', 'Semana', 'ArcoVerde']) await expect(favorite(page, name)).toBeVisible()
  await expect(favorite(page, 'Arquivo')).toHaveCount(0)
  await expect(favorite(page, 'Artigo 5º')).toHaveCount(0)

  await search.fill('artigo')
  const byId = (id: string) => panel(page).locator(`[data-favorite-id="${id}"]`)
  await byId(ids.weeklyArticle).click({ button: 'right' })
  await page.getByText('Mostrar na biblioteca', { exact: true }).click()
  const source = treeRow(page, 'Artigo 5º')
  await expect(source).toHaveAttribute('aria-selected', 'true')

  for (const [path, id] of [['Favoritos / Arquivo', ids.archivedArticle], ['Favoritos / Estudo / Semana', ids.weeklyArticle]]) {
    await source.click({ button: 'right' })
    await page.getByText('Encontrar nos Favoritos', { exact: true }).click()
    await page.getByRole('button', { name: path, exact: true }).click()
    await expect(byId(id)).toHaveAttribute('aria-selected', 'true')
    await star(page).click()
  }
})

test('soltar uma nota sobre a barra dos Favoritos não cria um atalho', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({
    favorites: Array.from({ length: 30 }, (_, i) => ({
      id: crypto.randomUUID(), parentId: null, kind: 'folder' as const, name: 'Pasta ' + i,
    })),
    autoHideLibraryScrollbars: true,
  }))
  await page.reload()
  await star(page).click()
  const favorites = page.getByRole('tree', { name: 'Árvore de favoritos' })
  const rail = await favorites.evaluate(el => {
    const box = el.getBoundingClientRect()
    return { x: box.left + el.clientWidth + 1, y: box.top + box.height / 2, width: box.width - el.clientWidth }
  })
  expect(rail.width).toBeGreaterThan(0)
  const source = treeRow(page, 'Artigo 5º')
  await source.scrollIntoViewIfNeeded()
  const start = (await source.boundingBox())!
  await page.mouse.move(start.x + 90, start.y + 12)
  await page.mouse.down()
  await page.mouse.move(rail.x - 50, rail.y, { steps: 6 })
  await expect(favorites.locator('.drop-inside, .drop-before, .drop-after')).toHaveCount(1)
  await page.mouse.move(rail.x, rail.y)
  await expect(favorites).not.toHaveClass(/drop-root/)
  await expect(favorites.locator('.drop-inside, .drop-before, .drop-after')).toHaveCount(0)
  await page.mouse.up()
  await expect(page.locator('.tree-drag-preview')).toHaveCount(0)
  await page.reload()
  expect((await page.evaluate(() => window.desktop.preferences())).favorites).toHaveLength(30)
})
