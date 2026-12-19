import type { Page } from '@playwright/test'
import { once } from 'node:events'
import { expect, launch, test } from './studyFixture'
import { treeRow } from './tree'

const trigger = (page: Page) => page.getByRole('button', { name: 'Recentes', exact: true })
const history = (page: Page) => page.getByRole('group', { name: 'Notas recentes', exact: true })
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

test('Recentes reabre manualmente as abas da última sessão e preserva as já abertas', async ({ page, app, dataDir }) => {
  const restore = (win: Page) => history(win).getByRole('button', { name: 'Abrir notas da última sessão', exact: true })
  const discardedId = await page.evaluate(async () => {
    await window.desktop.create('page', null, 'Rascunho')
    return (await window.desktop.create('page', null, 'Para arquivar')).id
  })
  await page.reload()
  await treeRow(page, 'ArcoVerde').click({ button: 'middle' })
  await treeRow(page, 'Para arquivar').click({ button: 'middle' })
  await page.getByRole('tab', { name: 'ArcoVerde', exact: true }).click()
  await expect(page.getByRole('tab')).toHaveText(['Artigo 5º', 'ArcoVerde', 'Para arquivar'])
  await trigger(page).click()
  await expect(history(page)).toBeVisible()
  await expect(restore(page)).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByRole('searchbox').fill('sessão')
  const automatic = dialog.getByRole('checkbox', { name: 'Reabrir as abas da última sessão ao iniciar' })
  await expect(automatic).toBeChecked()
  await automatic.uncheck()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('tab', { name: 'ArcoVerde', exact: true })).toHaveAttribute('aria-selected', 'true')

  const exited = once(app.process(), 'exit')
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await Promise.all([closed, exited])
  const reopened = await launch(dataDir)
  try {
    const win = await reopened.firstWindow()
    await expect(win.getByRole('heading', { name: 'Biblioteca aberta' })).toBeVisible()
    const tabs = win.getByRole('tab')
    await expect(tabs).toHaveCount(0)
    await treeRow(win, 'Rascunho').click()
    await expect(tabs).toHaveText(['Rascunho'])
    await win.evaluate(id => window.desktop.removeMany([id], true), discardedId)
    await win.reload()
    await expect(tabs).toHaveText(['Rascunho'])

    await trigger(win).click()
    await restore(win).click()
    await expect(tabs).toHaveText(['Rascunho', 'Artigo 5º', 'ArcoVerde'])
    const project = win.getByRole('tab', { name: 'ArcoVerde', exact: true })
    await expect(project).toHaveAttribute('aria-selected', 'true')
    await win.getByRole('tab', { name: 'Rascunho', exact: true }).click()
    await trigger(win).click()
    await restore(win).click()
    await expect(tabs).toHaveText(['Rascunho', 'Artigo 5º', 'ArcoVerde'])
    await expect(project).toHaveAttribute('aria-selected', 'true')
  } finally {
    await reopened.close()
  }
})

test('recentes ordena apenas as notas abertas, inclusive pelo caderno, e permite abrir uma delas em outra aba', async ({ page }) => {
  const row = (name: string) => treeRow(page, name)
  const panel = history(page)
  const visited = panel.getByRole('button')
  const branch = row('Direito')
  await branch.getByRole('button', { name: 'Recolher Direito' }).click()
  await branch.getByRole('button', { name: 'Expandir Direito' }).click()
  await row('Informática').click()
  await expect(page.getByRole('heading', { name: 'Nenhuma nota neste caderno' })).toBeVisible()
  await trigger(page).click()
  await expect(panel.getByRole('status')).toHaveText('Nenhuma nota recente.')
  await expect(panel.getByRole('combobox')).toHaveCount(0)
  await page.keyboard.press('Escape')

  await row('Artigo 5º').click()
  await expect(editor(page)).toContainText('Direitos fundamentais')
  await row('Projetos').click()
  await expect(editor(page)).toContainText('Ideias para o meu espaço de anotações')
  await row('Informática').click()
  await expect(page.getByRole('heading', { name: 'Nenhuma nota neste caderno' })).toBeVisible()
  await trigger(page).click()
  await expect(visited).toHaveText(['ArcoVerde', 'Artigo 5º'])
  await page.keyboard.press('Escape')
  await row('Artigo 5º').click()
  await expect(editor(page)).toContainText('Direitos fundamentais')

  await trigger(page).click()
  await expect(visited).toHaveText(['Artigo 5º', 'ArcoVerde'])
  await panel.getByRole('button', { name: 'ArcoVerde', exact: true }).click({ modifiers: ['Control'] })
  await expect(panel).toBeHidden()
  await expect(row('ArcoVerde')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: 'Artigo 5º', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'ArcoVerde', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(editor(page)).toContainText('Ideias para o meu espaço de anotações')
  await trigger(page).click()
  await expect(visited).toHaveText(['ArcoVerde', 'Artigo 5º'])
})

test('o caminho distingue homônimas, acompanha mudanças da árvore e a visualização persiste', async ({ page }) => {
  const ids = await page.evaluate(async () => {
    const api = window.desktop
    const nodes = await api.list()
    const studies = nodes.find(n => n.name === 'Estudos')!
    const projects = nodes.find(n => n.name === 'Projetos')!
    const first = await api.create('page', studies.id, 'Revisão', 'Revisão dos estudos')
    const second = await api.create('page', projects.id, 'Revisão', 'Revisão dos projetos')
    return { first: first.id, second: second.id, projects: projects.id }
  })
  await page.reload()
  const tree = page.getByRole('tree')
  await tree.locator(`[data-id="${ids.second}"]`).click()
  await expect(editor(page)).toHaveText('Revisão dos projetos')
  await tree.locator(`[data-id="${ids.first}"]`).click()
  await expect(editor(page)).toHaveText('Revisão dos estudos')
  await trigger(page).click()
  const panel = history(page)
  const duplicates = panel.getByRole('button', { name: 'Revisão', exact: true })
  await expect(duplicates).toHaveText(['Revisão', 'Revisão'])
  await expect(duplicates.nth(0)).toHaveAttribute('title', /Estudos.*Revisão/)
  await expect(duplicates.nth(1)).toHaveAttribute('title', /Projetos.*Revisão/)
  await duplicates.nth(1).click()
  await expect(editor(page)).toHaveText('Revisão dos projetos')

  await trigger(page).click({ button: 'right' })
  const paths = page.getByRole('checkbox', { name: 'Mostrar caminho na lista', exact: true })
  await expect(paths).not.toBeChecked()
  await paths.check()
  await page.keyboard.press('Escape')
  await trigger(page).click()
  await expect(duplicates.first()).toContainText('Projetos')
  await expect.poll(() => page.evaluate(async () => (await window.desktop.preferences()).showRecentItemPaths)).toBe(true)

  await page.evaluate(async ({ first, second, projects }) => {
    await window.desktop.rename(first, 'Revisão final')
    await window.desktop.move(first, projects, 0)
    await window.desktop.removeMany([second], true)
  }, ids)
  await page.reload()
  await trigger(page).click()
  await expect(duplicates).toHaveCount(0)
  const moved = panel.getByRole('button', { name: 'Revisão final', exact: true })
  await expect(moved).toHaveAttribute('title', /Projetos.*Revisão final/)
  await expect(moved).toContainText('Projetos')
  await moved.click()
  await expect(editor(page)).toHaveText('Revisão dos estudos')
})

test('as trinta posições do histórico ficam disponíveis para notas ao visitar cadernos', async ({ page }) => {
  const { previous, newest } = await page.evaluate(async () => {
    const api = window.desktop
    const tree = await api.list()
    const article = tree.find(item => item.name === 'Artigo 5º')!
    const project = tree.find(item => item.name === 'ArcoVerde')!
    const previous = []
    for (let i = 0; i < 28; i++) {
      previous.push((await api.create('page', null, 'Registro ' + (i + 1))).id)
    }
    previous.push(article.id, project.id)
    const newest = await api.create('page', null, 'Nova visita')
    await api.setPreferences({ recentItemIds: previous })
    return { previous, newest: newest.id }
  })
  await page.reload()
  const savedIds = () => page.evaluate(async () => (await window.desktop.preferences()).recentItemIds)
  await treeRow(page, 'Projetos').click()
  await expect(editor(page)).toContainText('Ideias para o meu espaço de anotações')
  const reordered = [previous.at(-1)!, ...previous.slice(0, -1)]
  await expect.poll(savedIds).toEqual(reordered)
  await treeRow(page, 'Informática').click()
  await expect(page.getByRole('heading', { name: 'Nenhuma nota neste caderno' })).toBeVisible()
  expect(await savedIds()).toEqual(reordered)
  await treeRow(page, 'Nova visita').click()
  await expect.poll(savedIds).toEqual([newest, ...reordered.slice(0, 29)])
})
