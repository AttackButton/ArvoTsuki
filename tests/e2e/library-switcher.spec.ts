import type { ElectronApplication, Page } from '@playwright/test'
import { mkdtemp, readFile, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lockLibrary } from '../../electron/library-session'
import { test, expect, closeTestApp, launch } from './electronFixture'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const selector = (page: Page, name = 'Minha biblioteca') => button(page, 'Alternar biblioteca · ' + name)
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function switchWindow(app: ElectronApplication, action: () => Promise<void>, name: string) {
  const [page] = await Promise.all([app.waitForEvent('window', { timeout: 10000 }), action()])
  await expect(selector(page, name)).toBeVisible()
  return page
}

async function newLibrary(page: Page, name: string) {
  await selector(page).click()
  await button(page, 'Nova biblioteca…').click()
  await page.getByRole('textbox', { name: 'Nome da biblioteca' }).fill(name)
}

test('alternar salva as duas notas, separa o estado e reabre a última biblioteca no mesmo perfil', async ({ app, page, dataDir }) => {
  const originalId = await page.evaluate(async () => {
    localStorage.setItem('local-test', 'original')
    return (await window.desktop.preferences()).lastPageId!
  })
  await editor(page).fill('Texto da primeira biblioteca')
  await newLibrary(page, 'Pesquisa')
  const other = await switchWindow(app, () => button(page, 'Criar').click(), 'Pesquisa')
  expect(await other.evaluate(() => localStorage.getItem('local-test'))).toBeNull()
  expect(await other.evaluate(() => window.desktop.list())).toEqual([])
  expect(await readFile(join(dataDir, 'pages', originalId + '.md'), 'utf8')).toContain('Texto da primeira biblioteca')
  await button(other, 'Nova nota').click()
  await other.getByRole('textbox', { name: 'Nome da nova nota' }).fill('Outra nota')
  await other.keyboard.press('Enter')
  await editor(other).fill('Rascunho da pesquisa')
  await selector(other, 'Pesquisa').click()
  await expect(button(other, 'Pesquisa')).toHaveAttribute('aria-current', 'true')
  const first = await switchWindow(app, () => button(other, 'Minha biblioteca').click(), 'Minha biblioteca')
  await expect(editor(first)).toHaveText('Texto da primeira biblioteca')
  expect(await first.evaluate(() => localStorage.getItem('local-test'))).toBe('original')
  await button(first, 'Recolher painel').click()
  await selector(first).click()
  const again = await switchWindow(app, () => button(first, 'Pesquisa').click(), 'Pesquisa')
  await expect(editor(again)).toHaveText('Rascunho da pesquisa')
  await expect(button(again, 'Recolher painel')).toBeVisible()
  expect(await app.evaluate(({ ipcMain }) => ipcMain.listenerCount('notes:close-result'))).toBe(1)
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const current = await reopened.firstWindow()
    await expect(selector(current, 'Pesquisa')).toBeVisible()
    await expect(editor(current)).toHaveText('Rascunho da pesquisa')
  } finally { await closeTestApp(reopened) }
})

test('gerenciar renomeia só na lista e permite reabrir a pasta removida sem apagar o conteúdo', async ({ app, page }) => {
  const folder = await mkdtemp(join(tmpdir(), 'library-external-'))
  try {
    await newLibrary(page, 'Viagens')
    await page.getByLabel('Escolher outra pasta').check()
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, folder)
    const other = await switchWindow(app, () => button(page, 'Escolher pasta…').click(), 'Viagens')
    const item = await other.evaluate(() => window.desktop.create('page', null, 'Itinerário'))
    await selector(other, 'Viagens').click()
    await button(other, 'Gerenciar bibliotecas…').click()
    await expect(button(other, 'Remover Viagens da lista')).toHaveCount(0)
    await button(other, 'Renomear Viagens').click()
    await other.getByRole('textbox', { name: 'Nome da biblioteca' }).fill('Roteiros')
    await button(other, 'Salvar').click()
    const manager = other.getByRole('dialog', { name: 'Gerenciar bibliotecas' })
    await expect(manager.getByRole('group', { name: 'Roteiros' })).toBeVisible()
    const first = await switchWindow(app, () => manager.getByRole('button', { name: 'Alternar biblioteca · Minha biblioteca' }).click(), 'Minha biblioteca')
    await selector(first).click()
    await button(first, 'Gerenciar bibliotecas…').click()
    await button(first, 'Remover Roteiros da lista').click()
    await button(first, 'Remover da lista').click()
    await expect(first.getByRole('group', { name: 'Roteiros' })).toHaveCount(0)
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
    }, join(folder, 'Viagens'))
    await button(first, 'Abrir biblioteca…').click()
    await expect(button(first, 'Abrir biblioteca…')).toBeEnabled()
    expect((await first.evaluate(() => window.desktop.libraryCatalog())).entries).toHaveLength(1)
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    })
    const restored = await switchWindow(app, () => button(first, 'Abrir biblioteca…').click(), 'Viagens')
    expect((await restored.evaluate(() => window.desktop.list())).map(row => row.id)).toEqual([item.id])
  } finally {
    await closeTestApp(app)
    await rm(folder, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('uma falha ao salvar cancela a troca e o editor volta a aceitar alterações', async ({ app, page }) => {
  await newLibrary(page, 'Rascunhos')
  await app.evaluate(({ ipcMain }) => {
    const channel = 'notes:close-result'
    const listener = ipcMain.listeners(channel)[0] as (event: Electron.IpcMainEvent, saved: boolean, id: number) => void
    ipcMain.removeListener(channel, listener)
    ipcMain.once(channel, (event, _saved, id) => {
      ipcMain.on(channel, listener)
      listener(event, false, id)
    })
  })
  await button(page, 'Criar').click()
  await expect(page.getByRole('alert')).toContainText('A biblioteca atual continua aberta')
  await expect(page.getByRole('group', { name: 'Rascunhos' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(editor(page)).toHaveAttribute('contenteditable', 'true')
  await editor(page).fill('Posso continuar editando')
  await selector(page).click()
  await switchWindow(app, () => button(page, 'Rascunhos').click(), 'Rascunhos')
})

test('ao iniciar com o volume ausente, avisa na biblioteca original e preserva o caminho salvo', async ({ app, page, dataDir }) => {
  await newLibrary(page, 'Móvel')
  await switchWindow(app, () => button(page, 'Criar').click(), 'Móvel')
  await closeTestApp(app)
  const path = join(dataDir, 'libraries', 'Móvel')
  await rename(path, path + '-offline')
  const fallback = await launch(dataDir)
  try {
    const view = await fallback.firstWindow()
    await expect(selector(view)).toBeVisible()
    await expect(view.getByText(/Não foi possível abrir “Móvel”/)).toBeVisible()
    await expect(readFile(join(path, 'library.sqlite'))).rejects.toMatchObject({ code: 'ENOENT' })
  } finally { await closeTestApp(fallback) }
  await rename(path + '-offline', path)
  const reconnected = await launch(dataDir)
  try { await expect(selector(await reconnected.firstWindow(), 'Móvel')).toBeVisible() }
  finally { await closeTestApp(reconnected) }
})

test('uma pasta em uso por outro perfil não impede o acesso à original nem recebe novas gravações', async ({ app, page, dataDir }) => {
  await newLibrary(page, 'Ocupada')
  await switchWindow(app, () => button(page, 'Criar').click(), 'Ocupada')
  await closeTestApp(app)
  const release = await lockLibrary(join(dataDir, 'libraries', 'Ocupada'))
  try {
    const fallback = await launch(dataDir)
    try {
      const view = await fallback.firstWindow()
      await expect(selector(view)).toBeVisible()
      await expect(view.getByText(/Não foi possível abrir “Ocupada”/)).toBeVisible()
      const message = await view.evaluate(async () => {
        const { entries } = await window.desktop.libraryCatalog()
        try { await window.desktop.libraryAction({ type: 'switch', id: entries[1].id }) }
        catch (error) { return String(error) }
      })
      expect(message).toContain('já está aberta')
      await expect(editor(view)).toBeEditable()
      await editor(view).fill('Anotação da biblioteca original')
    } finally { await closeTestApp(fallback) }
  } finally { release() }
})
