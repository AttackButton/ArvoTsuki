import { mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'

test('um perfil Linux novo separa os diretórios XDG e reabre a mesma nota sem o cache', async () => {
  test.skip(process.platform !== 'linux', 'O layout XDG é específico do Linux.')
  // The standard Electron fixture forces a data directory. Here the app
  // must discover its own profile, both from source and from a Linux package.
  const home = await mkdtemp(resolve(tmpdir(), 'arvotsuki-xdg-'))
  const env = {
    PATH: '/usr/bin:/bin', HOME: home, TMPDIR: home, LANG: 'C.UTF-8',
    XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'),
    XDG_STATE_HOME: join(home, 'state'), XDG_DATA_HOME: join(home, 'data'),
  }
  const name = 'arvotsuki'
  const config = join(env.XDG_CONFIG_HOME, name)
  const cache = join(env.XDG_CACHE_HOME, name)
  const state = join(env.XDG_STATE_HOME, name)
  const library = join(env.XDG_DATA_HOME, name, 'libraries', 'original')
  const executablePath = process.env.ARVOTSUKI_TEST_EXE && resolve(process.env.ARVOTSUKI_TEST_EXE)
  const args = ['--ozone-platform=headless', '--disable-gpu', '--disable-audio-output', '--mute-audio',
    '--host-resolver-rules=MAP * ~NOTFOUND']
  if (!executablePath) args.push(resolve('.'))
  const title = 'Teste XDG'
  const text = 'Anotação persistente'
  const destination = join(home, 'backup')

  async function open(existingId?: string) {
    const instance = await electron.launch({ executablePath, env, cwd: home, args })
    try {
      const page = await instance.firstWindow()
      const paths = await instance.evaluate(({ app }) => ({
        home: app.getPath('home'), userData: app.getPath('userData'), sessionData: app.getPath('sessionData'),
        logs: app.getPath('logs'), crashDumps: app.getPath('crashDumps'), packaged: app.isPackaged,
        forced: app.commandLine.hasSwitch('user-data-dir') || Object.keys(process.env).some(key => key.endsWith('_DATA_DIR')),
      }))
      expect(paths).toMatchObject({
        home, userData: config, sessionData: join(state, 'chromium'), packaged: !!executablePath, forced: false,
      })
      for (const path of [paths.logs, paths.crashDumps]) expect(path.startsWith(state + '/')).toBe(true)
      expect((await stat(cache)).isDirectory()).toBe(true)
      const editor = page.getByRole('textbox', { name: /^(Note content|Conteúdo da nota)$/ })
      if (!existingId) await page.getByRole('button', { name: /^(Set up later|Configurar depois)$/ }).click()
      await expect(editor).toBeVisible()
      const catalog = await page.evaluate(() => window.desktop.libraryCatalog())
      expect(catalog.warning).toBeUndefined()
      expect(catalog.currentId).toBe('original')
      expect(catalog.entries).toMatchObject([{ id: 'original', path: library, original: true }])
      if (existingId) {
        await expect(editor).toHaveText(text)
        expect(await page.evaluate(async () => (await window.desktop.preferences()).lastPageId)).toBe(existingId)
        expect(await page.evaluate(() => window.desktop.backupStatus())).toMatchObject({ folder: destination, error: null })
        return existingId
      }
      await page.getByRole('button', { name: /^(New note|Nova nota)$/ }).click()
      const input = page.getByRole('textbox', { name: /^(New note name|Nome da nova nota)$/ })
      await input.fill(title)
      await input.press('Enter')
      await expect(editor).toBeEmpty()
      await editor.fill(text)
      await editor.press('Control+s')
      const id = await page.evaluate(async title => (await window.desktop.list()).find(item => item.name === title)!.id, title)
      await expect.poll(async () => (await readFile(join(library, 'pages', id + '.md'), 'utf8')).trim()).toBe(text)
      await mkdir(destination)
      await instance.evaluate(({ dialog }, folder) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
        dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
      }, destination)
      await page.evaluate(() => window.desktop.chooseBackupFolder())
      await expect.poll(() => page.evaluate(() => window.desktop.backupStatus()), { timeout: 15000 })
        .toMatchObject({ folder: destination, running: false, lastBackup: expect.any(String), error: null })
      const keys = await readdir(join(config, 'backups'))
      expect(keys).toHaveLength(1)
      const plan = JSON.parse(await readFile(join(config, 'backups', keys[0], 'backup-location.json'), 'utf8'))
      expect(plan).toMatchObject({ profile: library, folder: destination })
      expect(basename(plan.lastBackup)).toMatch(/^arvotsuki-/)
      const reminder = join(state, 'reminders', keys[0], 'backup-notice.json')
      expect(JSON.parse(await readFile(reminder, 'utf8')).configured).toBe(true)
      for (const folder of [library, plan.lastBackup]) {
        const files = await readdir(folder)
        expect(files).not.toContain('backup-location.json')
        expect(files).not.toContain('backup-notice.json')
      }
      return id
    } finally { await instance.close() }
  }

  try {
    const id = await open()
    const db = join(library, 'library.sqlite')
    const before = await stat(db, { bigint: true })
    await rm(env.XDG_CACHE_HOME, { recursive: true })
    await open(id)
    const after = await stat(db, { bigint: true })
    expect([after.dev, after.ino]).toEqual([before.dev, before.ino])
    expect((await readFile(join(library, 'pages', id + '.md'), 'utf8')).trim()).toBe(text)
  } finally { await rm(home, { recursive: true, force: true, maxRetries: 3 }) }
})
