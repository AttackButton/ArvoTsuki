import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { settingsFileName } from '../../src/shared/settings-file'
import { expect, test as desktopTest } from './electronFixture'

const test = desktopTest.extend<{ folder: string }>({
  folder: async ({}, use) => {
    const path = await mkdtemp(join(tmpdir(), 'folio-settings-'))
    try { await use(path) }
    finally { await rm(path, { recursive: true, force: true, maxRetries: 3 }) }
  },
})

async function choose(app: ElectronApplication, path: string) {
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] })
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
  }, path)
}

async function preferences(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  return page.getByRole('dialog', { name: 'Preferências', exact: true })
}

test('exporta o rascunho sem alterar a biblioteca e permite descartar a importação antes de salvar', async ({ app, page, folder }) => {
  const file = join(folder, settingsFileName)
  await choose(app, file)
  const dialog = await preferences(page)
  const indicator = dialog.getByRole('switch', { name: 'Mostrar indicador de seleção' })
  const cancel = dialog.getByRole('button', { name: 'Cancelar', exact: true })
  await indicator.uncheck()
  await dialog.getByRole('button', { name: 'Exportar configurações…' }).click()
  await expect(dialog).toContainText('Configurações exportadas.')
  const saved = JSON.parse(await readFile(file, 'utf8'))
  expect(saved.settings.showSelectionIndicator).toBe(false)
  expect(saved.settings).not.toHaveProperty('lastPageId')
  expect(saved.settings).not.toHaveProperty('openPageIds')
  expect((await page.evaluate(() => window.desktop.preferences())).showSelectionIndicator).toBe(true)
  await cancel.click()
  await preferences(page)
  await expect(indicator).toBeChecked()
  await dialog.getByRole('button', { name: 'Importar configurações…' }).click()
  const review = page.getByRole('dialog', { name: 'Importar configurações?' })
  await expect(review.getByRole('checkbox', { name: 'Aparência e navegação' })).toBeChecked()
  await review.getByRole('button', { name: 'Revisar alterações' }).click()
  await expect(indicator).not.toBeChecked()
  await cancel.click()
  await expect(dialog).toBeHidden()
  await page.reload()
  await preferences(page)
  await expect(indicator).toBeChecked()
})

test('recupera só os grupos escolhidos de um backup sem alterar a nota ou o destino das cópias', async ({ app, page, folder }) => {
  const before = await page.evaluate(() => window.desktop.preferences())
  const id = before.lastPageId!
  const note = await page.evaluate(id => window.desktop.readPage(id), id)
  const theme = before.theme === 'light' ? 'dark' : 'light'
  await choose(app, folder)
  await page.evaluate(async dark => {
    await window.desktop.setPreferences({ theme: dark ? 'dark' : 'light', showWebVideoThumbnails: true, useTrash: false, previewMarkdown: false })
    await window.desktop.chooseBackupFolder()
  }, theme === 'dark')
  await expect.poll(() => page.evaluate(async () => (await window.desktop.backupStatus()).running)).toBe(false)
  const backup = await page.evaluate(() => window.desktop.backupStatus())
  expect(backup.error).toBeNull()
  const file = join(backup.lastBackup!, settingsFileName)
  const original = await readFile(file, 'utf8')
  await page.evaluate(before => window.desktop.setPreferences({
    theme: before.theme, showWebVideoThumbnails: before.showWebVideoThumbnails,
    useTrash: before.useTrash, previewMarkdown: before.previewMarkdown,
  }), before)
  await choose(app, file)
  const dialog = await preferences(page)
  await dialog.getByRole('button', { name: 'Importar configurações…' }).click()
  const review = page.getByRole('dialog', { name: 'Importar configurações?' })
  await expect(review.getByRole('checkbox', { name: 'Aparência e navegação' })).toBeChecked()
  await expect(review.getByRole('checkbox', { name: 'Conexões externas' })).not.toBeChecked()
  await expect(review.getByRole('checkbox', { name: 'Exclusão e histórico' })).not.toBeChecked()
  await review.getByRole('checkbox', { name: 'Mídia e anexos' }).uncheck()
  await review.getByRole('button', { name: 'Revisar alterações' }).click()
  await expect(review).toBeHidden()
  expect((await page.evaluate(() => window.desktop.preferences())).theme).toBe(before.theme)
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toBeHidden()
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' })).toBeVisible()
  expect(await page.evaluate(() => window.desktop.preferences())).toMatchObject({
    theme, showWebVideoThumbnails: false, useTrash: true, previewMarkdown: true, lastPageId: id,
  })
  expect((await page.evaluate(id => window.desktop.readPage(id), id)).revision).toBe(note.revision)
  expect(await page.evaluate(() => window.desktop.backupStatus())).toMatchObject({
    folder: backup.folder, lastBackup: backup.lastBackup,
  })
  expect(await readFile(file, 'utf8')).toBe(original)
})

test('recusa um arquivo inválido e protege os arquivos da biblioteca sem perder o rascunho', async ({ app, page, dataDir, folder }) => {
  const file = join(folder, settingsFileName)
  await writeFile(file, '{"format":')
  await choose(app, file)
  const dialog = await preferences(page)
  const indicator = dialog.getByRole('switch', { name: 'Mostrar indicador de seleção' })
  await indicator.uncheck()
  await dialog.getByRole('button', { name: 'Importar configurações…' }).click()
  await expect(dialog).toContainText('Arquivo de configurações inválido ou incompatível.')
  const protectedFile = join(dataDir, 'protegido.json')
  await writeFile(protectedFile, '{}')
  await choose(app, protectedFile)
  await dialog.getByRole('button', { name: 'Exportar configurações…' }).click()
  await expect(dialog).toContainText('Escolha um arquivo JSON fora das bibliotecas e dos backups existentes.')
  expect(await readFile(protectedFile, 'utf8')).toBe('{}')
  await expect(indicator).not.toBeChecked()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toBeHidden()
  expect((await page.evaluate(() => window.desktop.preferences())).showSelectionIndicator).toBe(false)
})
