import { mediaPath } from '../synthetic/paths'
import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test as base } from './studyFixture'

function savedPosition(backup: string, src: string) {
  const file = pathToFileURL(join(backup, 'library.sqlite'))
  file.searchParams.set('immutable', '1')
  const db = new DatabaseSync(file.href, { readOnly: true })
  try {
    const row = db.prepare('SELECT data FROM attachment_documents WHERE src=? AND sourceId IS NULL').get(src)
    return row ? (JSON.parse(String(row.data)).position as number) : 0
  } finally { db.close() }
}

async function preparePlayback(app: ElectronApplication, page: Page, folder: string) {
  const src = await page.evaluate(async file => {
    const api = window.desktop
    const { src } = await api.importMedia(file)
    const id = (await api.preferences()).lastPageId!
    const other = await api.create('page', null, 'Resumo')
    const video = '<figure data-notarium="media"><a href="' + src + '">Aula.mp4</a></figure>'
    await api.savePage(id, video, (await api.readPage(id)).revision)
    await api.setPreferences({ lastPageId: id, openPageIds: [id, other.id], localMediaMode: 'click',
      showLocalVideoThumbnails: false, keepVideoPlaying: true })
    return src
  }, mediaPath('playback/video.mp4'))
  await page.reload()
  await page.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const video = page.locator('.media-file video')
  await expect(video).toHaveJSProperty('paused', false)
  // Slow the short fixture down without seeking or pausing, both of which save the position.
  await video.evaluate((player: HTMLVideoElement) => { player.playbackRate = .125 })
  const time = () => video.evaluate((player: HTMLVideoElement) => player.currentTime)
  async function advance() {
    const start = await time()
    await expect.poll(time, { intervals: [50, 100] }).toBeGreaterThan(start + .08)
    return time()
  }

  const picker = await app.evaluateHandle(({ dialog }) => {
    let answer: ((path: string | null) => void) | undefined
    dialog.showOpenDialog = () => new Promise<Electron.OpenDialogReturnValue>(resolve => {
      answer = path => {
        answer = undefined
        resolve({ canceled: !path, filePaths: path ? [path] : [] })
      }
    })
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
    return { pending: () => !!answer, finish: (path: string | null) => answer?.(path) }
  })
  const status = () => page.evaluate(() => window.desktop.backupStatus())
  const panel = page.getByRole('dialog', { name: 'Backup da biblioteca' })
  const choose = panel.getByRole('button', { name: 'Escolher pasta…' })
  const backup = panel.getByRole('button', { name: 'Fazer backup agora' })
  async function openPanel() {
    await page.getByRole('button', { name: 'Arquivo', exact: true }).click()
    await page.getByRole('button', { name: 'Backup da biblioteca…' }).click()
    await expect(panel).toBeVisible()
  }
  async function openPicker() {
    await choose.click()
    await expect.poll(() => picker.evaluate(p => p.pending())).toBe(true)
  }
  async function checkBackup(previous: string | null, before: number, action: string) {
    await expect.poll(async () => {
      const next = await status()
      return next.running || next.lastBackup === previous ? null : next.lastBackup
    }, { timeout: 10000 }).toEqual(expect.any(String))
    const next = await status()
    expect(next).toMatchObject({ folder, error: null, running: false })
    const saved = savedPosition(next.lastBackup!, src)
    expect.soft(saved, action).toBeGreaterThanOrEqual(before)
    expect(saved).toBeLessThanOrEqual(await time())
    await expect(video).toHaveJSProperty('paused', false)
    return next.lastBackup!
  }
  async function firstBackup() {
    await openPicker()
    // Capture a lower bound while the native chooser is still waiting for the user.
    const selectedAt = await advance()
    await picker.evaluate((p, path) => p.finish(path), folder)
    return checkBackup(null, selectedAt, 'Escolher pasta')
  }
  const cancel = () => picker.evaluate(p => p.finish(null))
  return { src, video, status, folder, panel, choose, backup, openPanel, openPicker, cancel, advance, firstBackup, checkBackup }
}

const test = base.extend<{ playback: Awaited<ReturnType<typeof preparePlayback>> }>({
  playback: async ({ app, page }, use) => {
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'folio-e2e-backup-player-')))
    try {
      const playback = await preparePlayback(app, page, folder)
      try { await use(playback) } finally { await playback.cancel() }
    } finally { await rm(folder, { recursive: true, force: true, maxRetries: 3 }) }
  },
})

test('o backup manual inclui o instante do vídeo ao confirmar a pasta e ao fazer outra cópia', async ({ page, playback }) => {
  const { video, status, folder, panel, choose, backup, openPanel, openPicker, cancel, advance, firstBackup, checkBackup } = playback
  await openPanel()
  await openPicker()
  await cancel()
  await expect(choose).toBeEnabled()
  expect(await status()).toMatchObject({ folder: null, lastBackup: null, running: false })
  expect(await readdir(folder)).toEqual([])

  const first = await firstBackup()
  await panel.getByRole('button', { name: 'Concluir' }).click()

  // A player in another open tab must be saved too, even after the panel has been open for a while.
  await page.getByRole('tab', { name: 'Resumo', exact: true }).click()
  await expect(video).toBeHidden()
  await openPanel()
  await expect(backup).toBeEnabled()
  const requestedAt = await advance()
  await backup.click()
  await checkBackup(first, requestedAt, 'Fazer backup agora')
  expect(await readdir(folder)).toHaveLength(2)
})

test('falhar ao salvar o instante preserva o backup anterior e a nova tentativa captura o avanço', async ({ playback, dataDir, page }) => {
  const { folder, panel, backup, openPanel, status, advance, firstBackup, checkBackup } = playback
  await openPanel()
  const first = await firstBackup()
  const original = await readFile(join(first, 'library.sqlite'))

  // The first copy has already created the position record. Reject only updates
  // to the test video's data, leaving the folder and backup service available.
  const db = new DatabaseSync(join(dataDir, 'library.sqlite'), { timeout: 3000 })
  try {
    db.exec(`CREATE TRIGGER fail_video_position BEFORE UPDATE OF data ON attachment_documents
      WHEN OLD.src LIKE '%.mp4' BEGIN SELECT RAISE(ABORT, 'Falha simulada na gravação do vídeo'); END`)
    await advance()
    await backup.click()
    await expect(panel.getByRole('alert')).toContainText('posição de reprodução')
    expect(await status()).toMatchObject({ lastBackup: first, running: false, error: expect.any(String) })
    expect(await readdir(folder)).toEqual([basename(first)])
  } finally {
    try { db.exec('DROP TRIGGER IF EXISTS fail_video_position') } finally { db.close() }
  }

  const retryAt = await advance()
  await panel.getByRole('button', { name: 'Tentar novamente' }).click()
  await checkBackup(first, retryAt, 'Tentar novamente')
  expect(await readdir(folder)).toHaveLength(2)
  expect(await readFile(join(first, 'library.sqlite'))).toEqual(original)
  await expect(panel.getByRole('alert')).toBeHidden()
  await panel.getByRole('button', { name: 'Concluir' }).click()
  await expect(panel).toBeHidden()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('o backup diário registra o avanço do vídeo sem exigir pausa ou um comando manual', async ({ app, page, playback }) => {
  const { src, folder, panel, openPanel, firstBackup, advance, checkBackup } = playback
  await openPanel()
  // Capture only the daily callback armed after the first successful copy.
  // Neither the player's clock nor the remaining Electron timers are advanced.
  const daily = await app.evaluateHandle(() => {
    const original = globalThis.setTimeout
    let fire: (() => void) | undefined
    globalThis.setTimeout = new Proxy(original, {
      apply(schedule, receiver, args) {
        const timer = Reflect.apply(schedule, receiver, args)
        if (args[1] === 24 * 60 * 60 * 1000) {
          globalThis.setTimeout = original
          fire = () => { clearTimeout(timer); args[0]() }
        }
        return timer
      },
    })
    return {
      run() {
        if (!fire) throw Error('O primeiro backup não agendou a próxima cópia diária.')
        fire()
      },
      restore() { globalThis.setTimeout = original },
    }
  })
  try {
    const first = await firstBackup()
    const earlier = savedPosition(first, src)
    await panel.getByRole('button', { name: 'Concluir' }).click()
    await expect(panel).toBeHidden()
    // Ensure there is a change to back up even if the player checkpoint is missing.
    await page.evaluate(() => window.desktop.create('page', null, 'Depois da primeira cópia'))
    const before = await advance()
    expect(before).toBeGreaterThan(earlier)
    await daily.evaluate(timer => timer.run())
    await checkBackup(first, before, 'Backup diário')
    expect(savedPosition(first, src)).toBe(earlier)
    expect(await readdir(folder)).toHaveLength(2)
  } finally {
    await daily.evaluate(timer => timer.restore())
  }
})
