import { mkdtemp, readFile, readdir, realpath, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { closeTestApp } from './electronFixture'
import { expect, launch, test as base } from './studyFixture'

const status = (page: Page) => page.evaluate(() => window.desktop.backupStatus())
const completed = (page: Page, folder: string) => expect.poll(() => status(page), { timeout: 10000 })
  .toMatchObject({ folder, running: false, error: null, lastBackup: expect.any(String) })
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function picker(app: ElectronApplication, paths: (string | null)[]) {
  await app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = async () => {
      const path = paths.shift()
      return path ? { canceled: false, filePaths: [path] } : { canceled: true, filePaths: [] }
    }
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
  }, paths)
}

type Drive = { folder: string; moved: string; other: string; first: string; completedAt: string }
const test = base.extend<{ drive: Drive }>({
  drive: async ({ app, page }, use) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'folio-e2e-backup-startup-')))
    try {
      const folder = await mkdtemp(join(root, 'original-'))
      const moved = folder + '-movida'
      const other = await mkdtemp(join(root, 'outra-'))
      await picker(app, [folder])
      await page.evaluate(() => window.desktop.chooseBackupFolder())
      await completed(page, folder)
      const { lastBackup, completedAt } = await status(page)
      await closeTestApp(app)
      await rename(folder, moved)
      await use({ folder, moved, other, first: lastBackup!, completedAt: completedAt! })
    } finally { await rm(root, { recursive: true, force: true, maxRetries: 3 }) }
  },
})

async function reopen(dataDir: string, check: (page: Page, alert: Locator, app: ElectronApplication) => Promise<void>) {
  const app = await launch(dataDir)
  try {
    const page = await app.firstWindow()
    await editor(page).press('Control+Home')
    const alert = page.getByRole('alert', { name: 'Pasta de backup indisponível' })
    await expect(alert).toBeVisible({ timeout: 12000 })
    await expect(editor(page)).toBeFocused()
    await check(page, alert, app)
  } finally { await closeTestApp(app) }
}

test('avisa antes do próximo backup, adia só até reabrir e reconhece a pasta original sem duplicar a cópia', async ({ dataDir, drive }) => {
  await reopen(dataDir, async (page, alert) => {
    await expect(alert).toContainText(drive.folder)
    await expect(alert.locator('time')).toHaveAttribute('datetime', drive.completedAt)
    await expect(readdir(drive.folder)).rejects.toMatchObject({ code: 'ENOENT' })
    await alert.getByRole('button', { name: 'Depois' }).click()
    await expect(alert).toBeHidden()
    await page.reload()
    await expect(editor(page)).toBeEditable()
    await expect(alert).toBeHidden()
    expect(await status(page)).toMatchObject({ folder: drive.folder, lastBackup: drive.first, destinationDismissed: true })
    await page.getByRole('button', { name: 'Arquivo', exact: true }).click()
    await page.getByRole('button', { name: 'Backup da biblioteca…' }).click()
    const panel = page.getByRole('dialog', { name: 'Backup da biblioteca' })
    await expect(panel.getByRole('alert')).toContainText('indisponível')
    await expect(panel.getByRole('button', { name: 'Verificar novamente' })).toBeEnabled()
    await panel.getByRole('button', { name: 'Depois' }).click()
    await expect(panel).toBeHidden()
    await expect(alert).toBeHidden()
  })
  await reopen(dataDir, async (page, alert) => {
    await rename(drive.moved, drive.folder)
    await alert.getByRole('button', { name: 'Verificar novamente' }).click()
    await expect(alert).toBeHidden()
    expect(await status(page)).toMatchObject({ folder: drive.folder, lastBackup: drive.first, running: false, error: null })
    expect(await readdir(drive.folder)).toEqual([basename(drive.first)])
  })
})

test('cancelar preserva o aviso e escolher outra pasta copia a edição recente sem alterar a pasta movida', async ({ dataDir, drive }) => {
  await reopen(dataDir, async (page, alert, app) => {
    await picker(app, [null, drive.other])
    const choose = alert.getByRole('button', { name: 'Escolher outra pasta…' })
    await choose.click()
    await expect(choose).toBeEnabled()
    expect(await status(page)).toMatchObject({ folder: drive.folder, lastBackup: drive.first })
    const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
    await editor(page).press('Control+Home')
    await page.keyboard.insertText('Edição após a mudança ')
    await choose.click()
    await completed(page, drive.other)
    await expect(alert).toBeHidden()
    const note = join('pages', id + '.md')
    expect(await readFile(join((await status(page)).lastBackup!, note), 'utf8')).toContain('Edição após a mudança')
    expect(await readFile(join(drive.moved, basename(drive.first), note), 'utf8')).not.toContain('Edição após a mudança')
  })
})
