import { mkdtemp, readFile, readdir, realpath, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test as base } from './studyFixture'

const status = (page: Page) => page.evaluate(() => window.desktop.backupStatus())
const completed = (page: Page, folder: string) => expect.poll(() => status(page), { timeout: 10000 })
  .toMatchObject({ folder, running: false, error: null, lastBackup: expect.any(String) })

type Drive = { folder: string; offline: string; other: string; first: string }
const test = base.extend<{ drive: Drive }>({
  drive: async ({ app, page }, use) => {
    const root = await mkdtemp(join(tmpdir(), 'folio-e2e-backup-failure-'))
    try {
      const folder = await realpath(await mkdtemp(join(root, 'original-')))
      const offline = folder + '-offline'
      const other = await realpath(await mkdtemp(join(root, 'outra-')))
      await app.evaluate(({ dialog }, paths) => {
        dialog.showOpenDialog = async () => {
          const path = paths.shift()
          return path ? { canceled: false, filePaths: [path] } : { canceled: true, filePaths: [] }
        }
        dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
      }, [folder, null, other])
      await page.evaluate(() => window.desktop.chooseBackupFolder())
      await completed(page, folder)
      const first = (await status(page)).lastBackup!
      await rename(folder, offline)
      await use({ folder, offline, other, first })
    } finally { await rm(root, { recursive: true, force: true, maxRetries: 3 }) }
  },
})

async function failBackup(page: Page) {
  await page.evaluate(() => window.desktop.backupNow())
  const alert = page.getByRole('alert', { name: 'Falha no backup' })
  await expect(alert).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Backup da biblioteca' })).toBeHidden()
  return alert
}

test('a falha preserva o foco, volta após Depois e permite repetir o backup com a última edição', async ({ page, drive }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
  await editor.press('Control+Home')
  const alert = await failBackup(page)
  await expect(editor).toBeFocused()
  await alert.getByRole('button', { name: 'Depois' }).click()
  await expect(alert).toBeHidden()
  expect(await status(page)).toMatchObject({ folder: drive.folder, lastBackup: drive.first, error: expect.any(String) })

  await failBackup(page)
  await rename(drive.offline, drive.folder)
  await editor.press('Control+Home')
  await page.keyboard.insertText('Revisão recém-digitada ')
  await alert.getByRole('button', { name: 'Tentar novamente' }).click()
  await completed(page, drive.folder)
  await expect(alert).toBeHidden()
  const latest = (await status(page)).lastBackup!
  expect(latest).not.toBe(drive.first)
  expect(await readFile(join(latest, 'pages', id + '.md'), 'utf8')).toContain('Revisão recém-digitada')
  expect(await readdir(drive.folder)).toHaveLength(2)
})

test('cancelar mantém o aviso e trocar a pasta cria outra cópia sem alterar a anterior', async ({ page, drive }) => {
  const alert = await failBackup(page)
  const choose = alert.getByRole('button', { name: 'Escolher outra pasta…' })
  await choose.click()
  await expect(choose).toBeEnabled()
  expect(await status(page)).toMatchObject({ folder: drive.folder, lastBackup: drive.first, error: expect.any(String) })
  await choose.click()
  await completed(page, drive.other)
  await expect(alert).toBeHidden()
  expect(await readdir(drive.other)).toHaveLength(1)
  await rename(drive.offline, drive.folder)
  expect(await readdir(drive.folder)).toHaveLength(1)
  expect(await readdir(drive.first)).toContain('library.sqlite')
})

test('a pasta inválida mantém as ações e o painel permite adiar sem repetir o aviso', async ({ app, page, drive, dataDir }) => {
  const alert = await failBackup(page)
  await page.reload()
  await expect(alert).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(1)
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, dataDir)
  await alert.getByRole('button', { name: 'Escolher outra pasta…' }).click()
  await expect(alert).toContainText('fora da biblioteca')
  await expect(page.getByRole('alert')).toHaveCount(1)
  await page.getByRole('button', { name: 'Arquivo', exact: true }).click()
  await page.getByRole('button', { name: 'Backup da biblioteca…' }).click()
  const panel = page.getByRole('dialog', { name: 'Backup da biblioteca' })
  await expect(panel.getByRole('button', { name: 'Tentar novamente' })).toBeEnabled()
  await expect(panel.getByRole('button', { name: 'Escolher outra pasta…' })).toBeEnabled()
  await panel.getByRole('button', { name: 'Depois' }).click()
  await expect(panel).toBeHidden()
  await expect(alert).toBeHidden()
  expect(await status(page)).toMatchObject({ folder: drive.folder, lastBackup: drive.first, error: expect.any(String) })
})

test('uma falha com o painel aberto oferece a nova tentativa no próprio painel', async ({ page, drive }) => {
  await page.getByRole('button', { name: 'Arquivo', exact: true }).click()
  await page.getByRole('button', { name: 'Backup da biblioteca…' }).click()
  const panel = page.getByRole('dialog', { name: 'Backup da biblioteca' })
  await panel.getByRole('button', { name: 'Fazer backup agora' }).click()
  await expect(panel.getByRole('alert')).toContainText('indisponível')
  await expect(page.getByRole('alert')).toHaveCount(1)
  await rename(drive.offline, drive.folder)
  await panel.getByRole('button', { name: 'Tentar novamente' }).click()
  await completed(page, drive.folder)
  expect((await status(page)).lastBackup).not.toBe(drive.first)
  await expect(panel.getByRole('alert')).toBeHidden()
  await panel.getByRole('button', { name: 'Concluir' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
