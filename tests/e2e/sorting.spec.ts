import type { Page } from '@playwright/test'
import { expect, launch, test } from './studyFixture'
import { childNames, treeRow } from './tree'

const notebook = 'Arquivo de ensaio'
const originalOrder = ['Zênite', 'Boreal', 'Alfa', 'Delta', 'Meio', 'Açores']

async function seedTree(page: Page) {
  const ids = await page.evaluate(async (name) => {
    const api = window.desktop
    const projects = (await api.list()).find((node) => node.name === 'Projetos')!
    await api.create('page', projects.id, 'Apêndice')
    const parent = await api.create('notebook', null, name)
    const zenith = await api.create('page', parent.id, 'Zênite', 'Rascunho da aula')
    const branch = await api.create('notebook', parent.id, 'Boreal')
    await api.create('page', branch.id, 'Zeta interna', 'Nota dentro de Boreal')
    await api.create('notebook', branch.id, 'Subcaderno Boreal')
    await api.create('page', branch.id, 'Beta interna')
    await api.create('page', parent.id, 'Alfa')
    await api.create('notebook', parent.id, 'Delta')
    await api.create('page', parent.id, 'Meio')
    await api.create('notebook', parent.id, 'Açores')
    const prefs = await api.preferences()
    await api.setPreferences({ expanded: [...prefs.expanded, parent.id] })
    return { parent: parent.id, zenith: zenith.id }
  }, notebook)
  await page.reload()
  await expect(treeRow(page, 'Alfa')).toBeVisible()
  return ids
}

function unaffectedItems(page: Page, parent: string | null) {
  return page.evaluate(
    async (id) => (await window.desktop.list()).filter((node) => node.parentId !== id),
    parent,
  )
}

function selectedNames(page: Page) {
  return page.getByRole('treeitem', { selected: true })
    .evaluateAll((rows) => rows.map((row) => row.ariaLabel))
}

async function openSort(page: Page, type: 'cadernos' | 'notas') {
  await page.getByRole('button', { name: new RegExp('^Ordenar ' + type) }).click()
  const dialog = page.getByRole('dialog', { name: 'Ordenar irmãos' })
  await expect(dialog).toBeVisible()
  return dialog
}

test('ordena páginas entre seus irmãos e preserva as posições dos cadernos, a seleção e a edição', async ({
  page,
  app,
  dataDir,
}) => {
  const { parent, zenith } = await seedTree(page)
  const untouched = await unaffectedItems(page, parent)
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await treeRow(page, 'Zênite').click()
  const edit = 'Anotação editada antes de ordenar.'
  await editor.fill(edit)
  await treeRow(page, 'ArcoVerde').click({ modifiers: ['Control', 'Shift'] })
  await treeRow(page, 'Meio').click({ modifiers: ['Control', 'Shift'] })
  const selected = ['ArcoVerde', 'Zênite', 'Meio']
  expect(await selectedNames(page)).toEqual(selected)

  const sortButton = page.getByRole('button', { name: /^Ordenar notas/ })
  await expect(sortButton).toHaveAttribute('title', /nível 2.*Arquivo de ensaio/i)
  const dialog = await openSort(page, 'notas')
  await expect(dialog.getByLabel('Ordem das notas')).toHaveValue('asc')
  await expect(dialog.getByLabel('Ordem dos cadernos')).toHaveValue('keep')
  await expect(dialog.getByLabel('Posição dos cadernos e notas')).toHaveValue('keep')
  await dialog.getByRole('button', { name: 'Ordenar', exact: true }).click()

  const expected = ['Alfa', 'Boreal', 'Meio', 'Delta', 'Zênite', 'Açores']
  await expect.poll(() => childNames(page, notebook)).toEqual(expected)
  const groupId = await treeRow(page, notebook).getAttribute('aria-owns')
  const rendered = page.locator('#' + groupId).getByRole('treeitem', { level: 2 })
  await expect.poll(() => rendered.evaluateAll((rows) => rows.map((row) => row.ariaLabel)))
    .toEqual(expected)
  expect(await unaffectedItems(page, parent)).toEqual(untouched)
  expect((await selectedNames(page)).sort()).toEqual([...selected].sort())
  await expect(treeRow(page, 'Zênite')).toHaveAttribute('aria-current', 'page')
  await expect(editor).toHaveText(edit)
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed

  const reopened = await launch(dataDir)
  try {
    const win = await reopened.firstWindow()
    await expect(win.getByRole('textbox', { name: 'Conteúdo da nota' })).toHaveText(edit)
    await expect(treeRow(win, 'Zênite')).toHaveAttribute('aria-current', 'page')
    expect(await childNames(win, notebook)).toEqual(expected)
    const saved = await win.evaluate((id) => window.desktop.readPage(id), zenith)
    expect(saved.markdown).toContain(edit)
  } finally {
    await reopened.close()
  }
})

test('permite agrupar sem alfabetizar e escolher ordens opostas para páginas e cadernos', async ({
  page,
}) => {
  const { parent } = await seedTree(page)
  const untouched = await unaffectedItems(page, parent)
  await treeRow(page, 'Boreal').click()
  const dialog = await openSort(page, 'cadernos')
  const books = dialog.getByLabel('Ordem dos cadernos')
  const pages = dialog.getByLabel('Ordem das notas')
  const grouping = dialog.getByLabel('Posição dos cadernos e notas')
  const preview = dialog.getByRole('list', { name: 'Prévia da ordem' }).getByRole('listitem')
  await expect(books).toHaveValue('asc')
  await expect(pages).toHaveValue('keep')
  await books.selectOption('keep')
  await grouping.selectOption('pages-first')
  await expect(preview).toHaveText(['Zênite', 'Alfa', 'Meio', 'Boreal'])
  expect(await childNames(page, notebook)).toEqual(originalOrder)
  await dialog.getByRole('button', { name: 'Ordenar', exact: true }).click()
  await expect.poll(() => childNames(page, notebook))
    .toEqual(['Zênite', 'Alfa', 'Meio', 'Boreal', 'Delta', 'Açores'])

  await openSort(page, 'cadernos')
  await books.selectOption('asc')
  await pages.selectOption('desc')
  await grouping.selectOption('notebooks-first')
  await expect(preview).toHaveText(['Açores', 'Boreal', 'Delta', 'Zênite'])
  await dialog.getByRole('button', { name: 'Ordenar', exact: true }).click()
  await expect.poll(() => childNames(page, notebook))
    .toEqual(['Açores', 'Boreal', 'Delta', 'Zênite', 'Meio', 'Alfa'])
  expect(await unaffectedItems(page, parent)).toEqual(untouched)
  await expect(treeRow(page, 'Boreal')).toHaveAttribute('aria-selected', 'true')
})

test('quando a raiz contém apenas cadernos, a ordenação oferece esse tipo e cancelar mantém a ordem', async ({ page }) => {
  await seedTree(page)
  const untouched = await unaffectedItems(page, null)
  const roots = page.getByRole('treeitem', { level: 1 })
  const names = () => roots.evaluateAll((rows) => rows.map((row) => row.ariaLabel))
  const before = await names()
  await treeRow(page, notebook).click()
  const dialog = await openSort(page, 'cadernos')
  await expect(dialog.getByRole('combobox')).toHaveCount(1)
  await expect(dialog.getByLabel('Ordem dos cadernos')).toHaveValue('asc')
  await dialog.getByLabel('Ordem dos cadernos').selectOption('desc')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  expect(await names()).toEqual(before)
  await openSort(page, 'cadernos')
  await dialog.getByLabel('Ordem dos cadernos').selectOption('desc')
  await dialog.getByRole('button', { name: 'Ordenar', exact: true }).click()
  await expect.poll(names).toEqual(['Projetos', 'Estudos', notebook])
  expect(await unaffectedItems(page, null)).toEqual(untouched)
})

test('o duplo clique mantém a seleção individual e o menu seleciona apenas irmãos diretos', async ({
  page,
}) => {
  await seedTree(page)
  const branch = treeRow(page, 'Boreal')
  await expect(branch).toHaveAttribute('aria-expanded', 'false')
  await branch.getByText('Boreal', { exact: true }).dblclick()
  await expect(branch).toHaveAttribute('aria-expanded', 'false')
  expect(await selectedNames(page)).toEqual(['Boreal'])
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toHaveText('Nota dentro de Boreal')
  await branch.getByRole('button', { name: 'Expandir Boreal' }).click()
  await expect(treeRow(page, 'Subcaderno Boreal')).toBeVisible()
  await treeRow(page, 'ArcoVerde').click({ modifiers: ['Control', 'Shift'] })
  await branch.click({ button: 'right' })
  await page.getByRole('button', { name: 'Selecionar irmãos', exact: true }).click()
  expect(await selectedNames(page)).toEqual(originalOrder)
  await expect(treeRow(page, 'Subcaderno Boreal')).toHaveAttribute('aria-selected', 'false')
  await expect(editor).toHaveText('Nota dentro de Boreal')

  await treeRow(page, 'Zênite').getByText('Zênite', { exact: true }).dblclick()
  expect(await selectedNames(page)).toEqual(['Zênite'])
  await expect(editor).toHaveText('Rascunho da aula')
})
