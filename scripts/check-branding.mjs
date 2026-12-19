// Exercise packaged executables in both directions, with no existing profile.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect } from '@playwright/test'
import branding from '../config/branding.json' with { type: 'json' }
import identity from '../config/identity.json' with { type: 'json' }
import compatibility from '../config/compatibility.json' with { type: 'json' }

const [first, second, secondName] = process.argv.slice(2)
if (!first || Boolean(second) !== Boolean(secondName))
  throw Error('Uso: node scripts/check-branding.mjs executável [outro-executável outra-marca]')

const root = await mkdtemp(join(tmpdir(), 'folio-brand-'))
const profile = join(root, 'profile')
const env = { ...process.env, XDG_CONFIG_HOME: root }
for (const prefix of [identity.environmentPrefix, ...compatibility.environmentPrefixes]) {
  env[prefix + '_DATA_DIR'] = profile
  env[prefix + '_LANGUAGE'] = 'pt-BR'
}

async function open(executable, name, check) {
  const app = await electron.launch({
    executablePath: resolve(executable), env,
    args: process.platform === 'linux' ? ['--ozone-platform=headless', '--disable-gpu', '--mute-audio'] : [],
  })
  try {
    const page = await app.firstWindow()
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile)
    assert.equal(await app.evaluate(({ app }) => app.getName()), name)
    await expect(page).toHaveTitle(name)
    await expect(page.locator('strong.brand')).toHaveText(name)
    await check(page)
    console.log(name, await app.evaluate(({ app }) => app.getVersion()), 'OK')
  } finally { await app.close() }
}

try {
  const { displayName } = branding
  let id, initial
  await open(first, displayName, async page => {
    await page.getByRole('button', { name: 'Configurar depois' }).click()
    await expect(page.locator('.tiptap').first()).toContainText(displayName)
    const link = await page.locator('.tiptap a').first().getAttribute('href')
    assert.ok(link.startsWith(identity.protocol + '://note/'))
    id = await page.evaluate(async link => {
      const api = window.desktop
      const note = await api.create('page', null, 'Teste de marca', '[Destino](' + link + ')\n')
      await api.setPreferences({ theme: 'light', plugins: {
        'notarium-calendar': { fingerprint: 'builtin', enabled: true, values: { expanded: true } },
      } })
      return note.id
    }, link)
    initial = await readFile(join(profile, 'pages', id + '.md'), 'utf8')
    assert.ok(initial.includes(link))
  })

  await open(second || first, secondName || displayName, async page => {
    await expect(page.getByRole('region', { name: 'Calendário', exact: true })).toBeVisible()
    const snapshot = await page.evaluate(async id => ({
      note: await window.desktop.readPage(id),
      theme: (await window.desktop.preferences()).theme,
      notebook: (await window.desktop.list()).find(item => item.name.startsWith('Exemplos do '))?.name,
    }), id)
    assert.equal(snapshot.theme, 'light')
    assert.equal(snapshot.notebook, 'Exemplos do ' + displayName)
    assert.equal(snapshot.note.markdown, initial)
    await page.evaluate(async ({ id, note }) => {
      await window.desktop.savePage(id, note.markdown + '\nReaberta\n', note.revision)
    }, { id, note: snapshot.note })
  })

  await open(first, displayName, async page => {
    const saved = await page.evaluate(id => window.desktop.readPage(id), id)
    assert.equal(saved.markdown, initial + '\nReaberta\n')
    assert.equal(saved.markdown, await readFile(join(profile, 'pages', id + '.md'), 'utf8'))
  })
} finally { await rm(root, { recursive: true, force: true, maxRetries: 3 }) }
