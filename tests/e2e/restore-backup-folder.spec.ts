import { mkdtemp, realpath, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from './electronFixture'

test('Restaurar backup começa no destino ativo ou na pasta pessoal e cancelar preserva o plano', async ({ app, page }) => {
  const root = await mkdtemp(join(tmpdir(), 'arvo-restore-picker-'))
  try {
    const folder = await realpath(await mkdtemp(join(root, 'destino-')))
    const requests = await app.evaluateHandle(({ app, dialog }, folder) => {
      const paths: (string | null)[] = []
      dialog.showOpenDialog = async (_win, options?: Electron.OpenDialogOptions) => {
        const path = options?.defaultPath
        paths.push(path === app.getPath('home') ? 'home' : path ?? null)
        return paths.length === 1 ? { canceled: false, filePaths: [folder] } : { canceled: true, filePaths: [] }
      }
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
      return paths
    }, folder)
    const status = () => page.evaluate(() => window.desktop.backupStatus())
    const cancel = () => page.evaluate(() => window.desktop.libraryAction({ type: 'previewBackup' }))
    await page.evaluate(() => window.desktop.chooseBackupFolder())
    await expect.poll(status).toMatchObject({ folder, running: false, lastBackup: expect.any(String) })
    const plan = await status()
    expect(await cancel()).toBeNull()
    expect(await page.evaluate(() => window.desktop.libraryAction({ type: 'open' }))).toBeNull()
    await rename(folder, folder + '-offline')
    expect(await cancel()).toBeNull()
    await rename(folder + '-offline', folder)
    expect(await cancel()).toBeNull()
    expect(await status()).toEqual(plan)
    await page.evaluate(() => window.desktop.disableBackup())
    expect(await cancel()).toBeNull()
    expect(await requests.jsonValue()).toEqual([null, folder, null, 'home', folder, 'home'])
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 3 }) }
})
