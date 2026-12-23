// Linux packaged builds. Each pair is an executable and its expected profile
// name. The first build must discover the profiles created by all the others.
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { _electron as electron, expect } from '@playwright/test'
import identity from '../config/identity.json' with { type: 'json' }
import compatibility from '../config/compatibility.json' with { type: 'json' }

const args = process.argv.slice(2)
if (process.platform !== 'linux' || !args.length || args.length % 2)
  throw Error('Linux · node scripts/check-profile-discovery.mjs executável perfil [executável-antigo perfil-antigo ...]')

const current = resolve(args[0])
const title = 'Teste de descoberta'
const initial = 'Primeira anotação'
const edited = initial + ' com edição salva'

async function verify(seed, name) {
  assert.ok(name && basename(name) === name && name !== '.' && name !== '..')
  // No inherited data directory, session or command-line profile override.
  const home = await mkdtemp(join(tmpdir(), 'folio-home-'))
  const env = { PATH: '/usr/bin:/bin', HOME: home, TMPDIR: home, LANG: 'C.UTF-8' }
  for (const prefix of [identity.environmentPrefix, ...compatibility.environmentPrefixes])
    env[prefix + '_LANGUAGE'] = 'pt-BR'
  const base = join(home, '.config')
  const profile = join(base, name)
  const db = join(profile, 'library.sqlite')
  let database, id
  const markdown = () => readFile(join(profile, 'pages', id + '.md'), 'utf8')

  async function open(executablePath, check) {
    const app = await electron.launch({
      executablePath, env, cwd: home,
      args: ['--ozone-platform=headless', '--disable-gpu', '--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND'],
    })
    try {
      const page = await app.firstWindow()
      const info = await app.evaluate(({ app }) => ({
        version: app.getVersion(), packaged: app.isPackaged, home: app.getPath('home'),
        base: app.getPath('appData'), profile: app.getPath('userData'),
        forced: app.commandLine.hasSwitch('user-data-dir') || Object.keys(process.env).some(k => k.endsWith('_DATA_DIR')),
      }))
      assert.equal(info.packaged, true)
      assert.equal(info.home, home)
      assert.equal(info.base, base)
      assert.equal(info.forced, false)
      assert.equal(info.profile, profile)
      await page.addLocatorHandler(page.getByRole('button', { name: 'Configurar depois' }), button => button.click())
      await check(page, page.getByRole('textbox', { name: 'Conteúdo da nota' }))
      console.log(info.version, name, id)
    } finally { await app.close() }

    const files = await readdir(home, { recursive: true, withFileTypes: true })
    const databases = files.filter(f => f.name === 'library.sqlite').map(f => join(f.parentPath, f.name))
    assert.deepEqual(databases, [db])
    const { dev, ino } = await stat(db, { bigint: true })
    database ??= { dev, ino }
    assert.deepEqual({ dev, ino }, database)
  }

  async function checkNote(page, editor, expected) {
    await expect(editor).toHaveText(expected)
    const { currentId, entries, warning } = await page.evaluate(() => window.desktop.libraryCatalog())
    assert.equal(warning, undefined)
    assert.equal(entries.length, 1)
    assert.equal(currentId, 'original')
    assert.equal(entries[0].path, profile)
    assert.equal(await page.evaluate(async () => (await window.desktop.preferences()).lastPageId), id)
    assert.equal(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id), await markdown())
  }

  try {
    await open(seed, async (page, editor) => {
      await page.getByRole('button', { name: 'Nova nota', exact: true }).click()
      const input = page.getByRole('textbox', { name: 'Nome da nova nota' })
      await input.fill(title)
      await input.press('Enter')
      await expect(editor).toBeEmpty()
      await editor.fill(initial)
      await page.keyboard.press('Control+s')
      // Older releases exposed their API under the lowercased product name.
      id = await page.evaluate(async ({ title, key }) => {
        const api = window.desktop ?? window[key]
        return (await api.list()).find(item => item.name === title)?.id
      }, { title, key: name.toLowerCase() })
      assert.ok(id)
      await expect.poll(async () => (await markdown()).trim()).toBe(initial)
    })
    assert.equal((await markdown()).trim(), initial)
    await open(current, async (page, editor) => {
      await checkNote(page, editor, initial)
      await editor.focus()
      await page.keyboard.press('Control+End')
      await page.keyboard.insertText(edited.slice(initial.length))
      await page.keyboard.press('Control+s')
      await expect.poll(async () => (await markdown()).trim()).toBe(edited)
    })
    assert.equal((await markdown()).trim(), edited)
    await open(current, (page, editor) => checkNote(page, editor, edited))
    assert.equal((await markdown()).trim(), edited)
    console.log('OK', name, '· mesmo banco e nota após reiniciar')
  } finally { await rm(home, { recursive: true, force: true, maxRetries: 3 }) }
}

for (let i = 0; i < args.length; i += 2) await verify(resolve(args[i]), args[i + 1])
