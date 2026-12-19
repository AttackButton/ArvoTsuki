import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, launch, test } from './studyFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const copy = (page: Page) => page.getByRole('button', { name: 'Cópia de emergência…', exact: true })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Cópia de emergência' })

// Hold only the first request from this window. The real handler remains
// installed for all subsequent attempts, including the user-initiated retry.
async function stall(app: ElectronApplication, page: Page, operation: 'savePage' | 'protectPage') {
  await page.clock.install()
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2000))
  await app.evaluate(({ BrowserWindow, ipcMain }, operation) => {
    BrowserWindow.getAllWindows()[0].webContents.ipc.handleOnce('notes:' + operation, () =>
      new Promise((_resolve, reject) => ipcMain.once('test:release', () => reject(Error('Disco de teste indisponível')))))
  }, operation)
}

const release = (app: ElectronApplication) => app.evaluate(({ ipcMain }) => ipcMain.emit('test:release'))

test('uma gravação travada libera a janela para copiar o texto mais recente e salvar novamente', async ({ app, page }) => {
  await stall(app, page, 'savePage')
  try {
    await editor(page).press('Control+End')
    await page.keyboard.insertText(' Em edição')
    await expect(page.locator('.save-state')).toHaveText('Salvando…')
    await page.clock.runFor(4000)
    await expect(copy(page)).toBeHidden()
    await page.keyboard.insertText(' mais recente')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    await expect(editor(page)).toHaveAttribute('contenteditable', 'false')
    await page.clock.runFor(1000)
    await expect(page.locator('.save-state')).toHaveText('Gravação demorada')
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isEnabled())).toBe(true)
    await expect(editor(page)).toBeEditable()
    await copy(page).click()
    await dialog(page).getByRole('button', { name: 'Copiar Markdown' }).click()
    await expect(dialog(page)).toContainText('Conteúdo copiado')
    const source = await app.evaluate(({ clipboard }) => clipboard.readText())
    expect(source).toContain('**Direitos individuais**')
    expect(source).toContain('Em edição mais recente')
    await dialog(page).getByRole('button', { name: 'Concluir' }).click()
  } finally { await release(app) }
  // The second edit was still queued. Its successful automatic save also
  // clears the earlier warning without dropping the most recent text.
  await expect(page.locator('.save-state')).toHaveText('Salvo')
  await expect(page.getByRole('alert')).toBeHidden()
  await expect(copy(page)).toBeHidden()
  await page.reload()
  await expect(editor(page)).toContainText('Em edição mais recente')
})

test('se a proteção de uma limpeza travar, a cópia de emergência oferece o conteúdo anterior', async ({ app, page }) => {
  await stall(app, page, 'protectPage')
  try {
    await editor(page).press('Control+a')
    await page.keyboard.press('Backspace')
    await page.clock.runFor(5100)
    await copy(page).click()
    const source = dialog(page).getByLabel('Conteúdo para copiar')
    await expect(source).toHaveValue(/Direitos fundamentais/)
    await dialog(page).getByLabel('Versão da nota').selectOption('current')
    await expect(source).toHaveValue(/<p><\/p>/)
    await dialog(page).getByRole('button', { name: 'Concluir' }).click()
  } finally { await release(app) }
  await expect(page.locator('.save-state')).toHaveText('Falha ao salvar')
  await page.getByRole('button', { name: 'Tentar salvar' }).click()
  await expect(page.locator('.save-state')).toHaveText('Salvo')
  expect(await page.evaluate(() => window.desktop.listRecoveries())).toMatchObject([{ reason: 'cleared' }])
})

test('configurações truncadas são recuperadas na abertura com aviso e preservação dos bytes', async ({ dataDir }) => {
  const path = join(dataDir, 'preferences.json')
  const previous = JSON.parse(await readFile(path, 'utf8'))
  const invalid = '{"openPageIds":'
  await writeFile(path, invalid)
  const app = await launch(dataDir)
  try {
    const page = await app.firstWindow()
    await expect(editor(page)).toContainText('Direitos fundamentais')
    await expect(page.getByRole('alert')).toContainText('última cópia válida')
    await expect(page.getByRole('alert')).toContainText('preferences.json')
    await page.getByRole('button', { name: 'Fechar aviso de configurações' }).click()
    await expect(page.getByRole('alert')).toBeHidden()
    expect(JSON.parse(await readFile(path, 'utf8')).lastPageId).toBe(previous.lastPageId)
    const file = (await readdir(dataDir)).find(name => name.startsWith('preferences.invalid-'))
    expect(await readFile(join(dataDir, file!), 'utf8')).toBe(invalid)
  } finally { await app.close() }
})
