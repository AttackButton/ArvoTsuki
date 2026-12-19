import { mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { Library } from '../../electron/storage'
import { expect, launch, test } from './electronFixture'

const intro = (page: Page) => page.getByRole('dialog', { name: 'Proteja suas anotações' })
const status = (page: Page) => page.evaluate(() => window.desktop.backupStatus())

// Launch directly to observe first use before the standard editor fixture
// dismisses the introductory dialog.
async function session(dataDir: string, check: (page: Page, app: ElectronApplication) => Promise<void>) {
  const app = await launch(dataDir)
  try {
    await check(await app.firstWindow(), app)
  } finally { await app.close() }
}

async function expectGuide(page: Page) {
  await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' })).toBeEditable()
  await expect(intro(page)).toBeHidden()
}

for (const action of ['Configurar depois', 'Fechar', 'Escape']) {
  test(action + ' dispensa o convite sem configurar backups nem repeti-lo ao reabrir', async ({ dataDir }) => {
    await session(dataDir, async page => {
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await expect(intro(page)).toHaveCSS('animation-name', 'surface-in')
      await expect(intro(page)).toHaveCSS('opacity', '1')
      // Hold the short fade until we can verify it no longer intercepts input.
      await page.addStyleTag({ content: 'dialog[data-leaving] { animation-play-state: paused !important }' })
      if (action === 'Escape') await page.keyboard.press('Escape')
      else await intro(page).getByRole('button', { name: action }).click()
      const fading = page.locator('dialog[data-leaving][aria-label="Proteja suas anotações"]')
      await expect(fading).toHaveCSS('animation-name', 'surface-out')
      await expect(fading).toHaveJSProperty('inert', true)
      await fading.evaluate(dialog => dialog.getAnimations().forEach(animation => animation.finish()))
      await expect(fading).toHaveCount(0)
      await expectGuide(page)
      expect((await status(page)).folder).toBeNull()
      await page.reload()
      await expectGuide(page)
    })
    await session(dataDir, expectGuide)
  })
}

test('uma biblioteca já inicializada abre sem convite de primeira execução', async ({ dataDir }) => {
  const library = await Library.open(dataDir)
  await library.close()
  await session(dataDir, expectGuide)
})

test('o convite respeita a preferência por movimento reduzido', async ({ dataDir }) => {
  await session(dataDir, async page => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(intro(page)).toHaveCSS('animation-name', 'none')
    await page.keyboard.press('Escape')
    await expectGuide(page)
    await expect(page.locator('dialog[data-leaving]')).toHaveCount(0)
  })
})

test('o convite mantém o backup desligado ao cancelar ou escolher uma pasta dentro da biblioteca', async ({ dataDir }) => {
  await session(dataDir, async (page, app) => {
    const choose = intro(page).getByRole('button', { name: 'Escolher pasta…' })
    await app.evaluate(({ dialog }, inside) => {
      let first = true
      dialog.showOpenDialog = async () => {
        if (!first) return { canceled: false, filePaths: [inside] }
        first = false
        return { canceled: true, filePaths: [] }
      }
    }, join(dataDir, 'pages'))
    await choose.click()
    await expect(choose).toBeEnabled()
    await expect(intro(page).getByRole('alert')).toBeHidden()
    expect((await status(page)).folder).toBeNull()
    await choose.click()
    await expect(intro(page)).toContainText('fora da biblioteca')
    expect((await status(page)).folder).toBeNull()
    expect(await readdir(dataDir)).not.toContain('backup-location.json')
  })
})

test('o aviso da mesma unidade permite cancelar, escolher outra pasta e aceitar a primeira cópia', async ({ dataDir }) => {
  const folders = await Promise.all(['a', 'b'].map(key => mkdtemp(join(tmpdir(), 'folio-intro-' + key + '-'))))
  try {
    await session(dataDir, async (page, app) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      const decisions = await app.evaluateHandle(({ dialog }, [first, second]) => {
        const prompts: string[][] = []
        const paths = [first, first, second]
        const answers = ['Cancelar', 'Escolher outra pasta…', 'Usar esta pasta']
        dialog.showOpenDialog = async () => {
          const path = paths.shift()
          return path ? { canceled: false, filePaths: [path] } : { canceled: true, filePaths: [] }
        }
        dialog.showMessageBox = async (...args: [Electron.MessageBoxOptions] | [Electron.BaseWindow, Electron.MessageBoxOptions]) => {
          const { buttons = [] } = args.length === 2 ? args[1] : args[0]
          prompts.push(buttons)
          return { response: buttons.indexOf(answers.shift() ?? 'Cancelar'), checkboxChecked: false }
        }
        return prompts
      }, folders)
      const choose = intro(page).getByRole('button', { name: 'Escolher pasta…' })
      await choose.click()
      await expect.poll(() => decisions.evaluate(prompts => prompts.length)).toBe(1)
      await expect(choose).toBeEnabled()
      expect((await status(page)).folder).toBeNull()
      expect(await readdir(folders[0])).toEqual([])
      await choose.click()
      const panel = page.getByRole('dialog', { name: 'Backup da biblioteca' })
      await expect(panel).toHaveCSS('animation-name', 'surface-in')
      await expect(panel).toContainText('Último backup completo', { timeout: 10000 })
      expect(await decisions.jsonValue()).toEqual(Array(3).fill(['Usar esta pasta', 'Escolher outra pasta…', 'Cancelar']))
      expect(await readdir(folders[0])).toEqual([])
      const [backup] = await readdir(folders[1])
      expect(backup).toMatch(/^folio-local-/)
      expect(await status(page)).toMatchObject({
        folder: await realpath(folders[1]), lastBackup: await realpath(join(folders[1], backup)), running: false, error: null,
      })
    })
    await writeFile(join(dataDir, 'backup-notice.json'), JSON.stringify({ configured: true, last: 1, shownCount: 0 }))
    await session(dataDir, async page => {
      await expectGuide(page)
      const reminder = page.getByRole('region', { name: 'Lembrete de backup' })
      await expect(reminder).toContainText('mesmo volume')
      await reminder.getByRole('button', { name: 'Não lembrar novamente' }).click()
      await expect(reminder).toBeHidden()
      expect(await page.evaluate(() => window.desktop.preferences())).toMatchObject({
        backupSetupReminder: true, backupDriveReminder: false,
      })
      expect((await status(page)).folder).toBe(await realpath(folders[1]))
    })
  } finally {
    for (const folder of folders) await rm(folder, { recursive: true, force: true, maxRetries: 3 })
  }
})
