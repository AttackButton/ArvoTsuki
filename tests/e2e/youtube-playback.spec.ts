import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { once } from 'node:events'
import { expect, launch, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow } from './tree'
import { minimizeAndRestore } from './window-visibility'

const videoId = 'dQw4w9WgXcQ'
const videoURL = 'https://www.youtube.com/watch?v=' + videoId
const cardMarkdown = '[![Aula](https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg)](' + videoURL + ')'
const cards = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('figure.youtube-card')
const start = (card: Locator) => card.getByRole('button', { name: /^(Reproduzir|Retomar) na nota/ })
const player = (card: Locator) => card.locator('iframe.youtube-player')
const playerBody = (card: Locator) => player(card).contentFrame().locator('body')

// Only replace the provider. The Electron protocol, both cross-origin frames,
// the application's SDK callbacks and its note lifecycle run as in production.
const fakeSdk = `
window.YT = {
  PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 },
  Player: class {
    constructor(target, { events }) {
      this.element = typeof target === 'string' ? document.getElementById(target) : target
      this.events = events
      const url = new URL(this.element.src)
      this.seconds = Number(url.searchParams.get('start') || 0)
      this.state = -1
      window.simulatedPlayer = this
      queueMicrotask(() => {
        events.onReady({ target: this })
        if (url.searchParams.get('autoplay') === '1' && this.state === -1) this.playVideo()
        if (this.state === -1) this.change(5)
      })
    }
    getCurrentTime() { return this.seconds }
    getPlayerState() { return this.state }
    getVolume() { return this.volume ?? 100 }
    setVolume(volume) { this.volume = volume }
    isMuted() { return !!this.muted }
    mute() { this.muted = true }
    unMute() { throw Error('Unexpected unmute') }
    getPlaybackRate() { return this.rate || 1 }
    getAvailablePlaybackRates() { return [0.25, 0.5, 1, 1.25, 1.5, 2] }
    setPlaybackRate(rate) {
      if (!this.getAvailablePlaybackRates().includes(rate)) throw Error('Invalid speed')
      this.rate = rate
      document.body.dataset.rate = String(rate)
      this.events.onPlaybackRateChange({ target: this, data: rate })
    }
    getDuration() { return 600 }
    getIframe() { return this.element }
    playVideo() { this.change(1) }
    pauseVideo() { this.change(2) }
    finish() { this.seconds = this.getDuration(); this.change(0) }
    seekTo(seconds) { this.seconds = seconds; this.change(this.state) }
    change(state) {
      this.state = state
      this.transitions?.push(state)
      document.body.dataset.playback = String(state)
      document.body.dataset.seconds = String(this.seconds)
      this.events.onStateChange({ target: this, data: state })
    }
    fail() { this.events.onError({ target: this, data: 101 }) }
    destroy() { this.element.remove() }
  }
}
window.onYouTubeIframeAPIReady()
`

interface Simulator {
  seconds: number
  instanceTag?: string
  transitions?: number[]
  getPlayerState(): number
  playVideo(): void
  seekTo(seconds: number): void
  setPlaybackRate(rate: number): void
  pauseVideo(): void
  getVolume(): number
  setVolume(volume: number): void
  isMuted(): boolean
  mute(): void
  finish(): void
  fail(): void
}
declare global {
  interface Window { simulatedPlayer?: Simulator }
}

async function simulateProvider(page: Page) {
  await page.route('https://i.ytimg.com/**', route => route.abort('internetdisconnected'))
  await page.route('https://www.youtube.com/iframe_api', route =>
    route.fulfill({ contentType: 'application/javascript', body: fakeSdk }))
  await page.route('https://www.youtube-nocookie.com/embed/**', route =>
    route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>YouTube</title>
      <a href="${videoURL}" target="_blank">Assistir no YouTube</a>` }))
}

async function closeWindow(app: ElectronApplication) {
  const exit = once(app.process(), 'exit')
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await Promise.all([closed, exit])
}

function recordExternalLinks(app: ElectronApplication) {
  return app.evaluateHandle(({ shell }) => {
    const urls: string[] = []
    shell.openExternal = async url => { urls.push(url) }
    return urls
  })
}

async function reopenLibrary(dataDir: string) {
  // An expanded card may load during startup, before firstWindow resolves.
  // Block external traffic and reload once the provider routes are installed.
  const app = await launch(dataDir, ['--host-resolver-rules=MAP *.ytimg.com ~NOTFOUND, MAP *.youtube.com ~NOTFOUND, MAP *.youtube-nocookie.com ~NOTFOUND'])
  const page = await app.firstWindow()
  await simulateProvider(page)
  await expect(cards(page).first()).toBeVisible()
  await page.reload()
  return { app, page }
}

async function seed(page: Page, markdown = cardMarkdown) {
  await simulateProvider(page)
  const snapshot = await page.evaluate(async ({ cardMarkdown, markdown }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const other = (await api.list()).find(node => node.name === 'ArcoVerde' && node.kind === 'page')!
    const revision = await api.savePage(id, markdown + '\n', (await api.readPage(id)).revision)
    await api.savePage(other.id, cardMarkdown + '\n', (await api.readPage(other.id)).revision)
    return { id, revision }
  }, { cardMarkdown, markdown })
  await page.reload()
  await expect(cards(page).first()).toBeVisible()
  return snapshot
}

async function play(card: Locator, expectedSeconds: number) {
  await start(card).click()
  await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
  await expect(playerBody(card)).toHaveAttribute('data-seconds', String(expectedSeconds))
}

async function expectPaused(card: Locator, seconds: number) {
  await expect(playerBody(card)).toHaveAttribute('data-playback', /^(2|5)$/)
  await expect(playerBody(card)).toHaveAttribute('data-seconds', String(seconds))
}

async function changePlayback(page: Page, card: Locator, action: 'seek' | 'pause' | 'finish', seconds: number) {
  // Wait for the isolated frame to report what the user did in the player
  // before changing notes, independent of the SDK's polling interval.
  const state = { seek: 1, pause: 2, finish: 0 }[action]
  const progress = page.evaluate(({ state, seconds }) => new Promise<void>(resolve => {
    const listener = (event: MessageEvent) => {
      if (event.data?.type !== 'folio-youtube-progress' || event.data.seconds !== seconds ||
          event.data.state !== state) return
      window.removeEventListener('message', listener)
      resolve()
    }
    window.addEventListener('message', listener)
  }), { state, seconds })
  await playerBody(card).evaluate((_, { action, seconds }) => {
    const mock = window.simulatedPlayer!
    if (action === 'pause') mock.pauseVideo()
    else if (action === 'finish') mock.finish()
    else mock.seekTo(seconds)
  }, { action, seconds })
  await progress
}

test('cola dois trechos do mesmo vídeo, retoma cada um e preserva o instante original após reiniciar', async ({ page, app, dataDir }) => {
  await app.evaluate(() => { globalThis.fetch = async () => Response.json({ title: 'Aula' }) })
  await simulateProvider(page)
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.fill('')
  await app.evaluate(({ clipboard }, id) => clipboard.writeText(
    'https://youtu.be/' + id + '?t=191\nhttps://www.youtube.com/watch?v=' + id + '&t=7m'
  ), videoId)
  await editor.press('Control+v')
  await expect(cards(page)).toHaveCount(2)
  const first = cards(page).first()
  const second = cards(page).last()
  const opened = await recordExternalLinks(app)
  await first.getByRole('link', { name: /Abrir no YouTube/ }).click()
  await expect.poll(() => opened.jsonValue()).toEqual([videoURL + '&t=191s'])
  await play(first, 191)
  await changePlayback(page, first, 'seek', 505)
  await play(second, 420)
  await changePlayback(page, second, 'seek', 490)
  await closeWindow(app)

  const { app: reopened, page: win } = await reopenLibrary(dataDir)
  try {
    const original = cards(win).first()
    const other = cards(win).last()
    await expect(cards(win)).toHaveCount(2)
    await expectPaused(other, 490)
    await expect(original.getByRole('link', { name: /Abrir no YouTube/ })).toHaveAttribute('href', videoURL + '&t=191s')
    await play(original, 505)
    const collapse = original.getByRole('button', { name: 'Recolher vídeo' })
    await collapse.click()
    await original.getByRole('button', { name: 'Voltar a 3:11' }).click()
    await expect(playerBody(original)).toHaveAttribute('data-playback', '1')
    await expect(playerBody(original)).toHaveAttribute('data-seconds', '191')
    await changePlayback(win, original, 'seek', 598)
    await changePlayback(win, original, 'finish', 0)
    await collapse.click()
    await play(original, 191)
    await play(other, 490)
  } finally {
    await reopened.close()
  }
})

async function videoMenu(card: Locator) {
  await card.locator('.youtube-poster').click({ button: 'right' })
  return card.page().getByRole('menu', { name: 'Opções do vídeo' })
}

test('o YouTube oferece as velocidades do SDK, confirma a taxa e pausa para passos aproximados', async ({ page, app }) => {
  await seed(page, cardMarkdown.replace(videoURL, videoURL + '&t=191s'))
  const card = cards(page).first()
  const dots = card.getByRole('button', { name: 'Marcadores de tempo' })
  const menu = page.getByRole('menu', { name: 'Opções do vídeo' })
  const speeds = page.getByRole('group', { name: 'Velocidade de reprodução' })
  await dots.click()
  for (const [name, key] of [['Recuar um quadro', '['], ['Avançar um quadro', ']']]) {
    const shortcut = menu.getByRole('menuitem', { name, exact: true }).locator('kbd')
    await expect(shortcut).toBeVisible()
    await expect(shortcut).toHaveText(key)
  }
  await menu.getByRole('menuitem', { name: 'Velocidade de reprodução' }).click()
  await expect(speeds.getByRole('button', { name: '0,25×' })).toBeVisible()
  for (const name of ['0,1×', '4×']) await expect(speeds.getByRole('button', { name })).toHaveCount(0)
  await speeds.getByRole('button', { name: '1,5×' }).click()
  const body = playerBody(card)
  await expect(body).toHaveAttribute('data-rate', '1.5')
  await expectPaused(card, 191)
  await dots.click()
  await menu.getByRole('menuitem', { name: 'Controles de precisão' }).click()
  const controls = card.locator('.precision-controls')
  const previous = controls.getByRole('button', { name: 'Recuar um quadro', exact: true })
  const next = controls.getByRole('button', { name: 'Avançar um quadro', exact: true })
  await expect(previous).toHaveAttribute('title', 'Recuar um quadro · [')
  await expect(next).toHaveAttribute('title', 'Avançar um quadro · ]')
  const rate = controls.getByRole('button', { name: 'Velocidade de reprodução' })
  await expect(rate).toHaveText('1,5×')
  await body.evaluate(() => window.simulatedPlayer!.setPlaybackRate(.5))
  await expect(rate).toHaveText('0,5×')
  await controls.getByRole('button', { name: 'Reproduzir', exact: true }).click()
  await expect(body).toHaveAttribute('data-playback', '1')
  await next.click()
  await expect(body).toHaveAttribute('data-playback', '2')
  const current = async () => Number(await body.getAttribute('data-seconds'))
  await expect.poll(current).toBeCloseTo(191 + 1 / 30, 4)
  await expect(controls).toContainText('Passo aproximado')
  await previous.click()
  await expect.poll(current).toBeCloseTo(191, 4)
  await body.evaluate(() => window.simulatedPlayer!.playVideo())
  await player(card).contentFrame().locator('iframe').contentFrame().getByRole('link').focus()
  // CDP key events skip Electron's before-input-event. Use the desktop
  // input path to verify the focused cross-origin player receives the command.
  const press = (keyCode: string) => app.evaluate(({ BrowserWindow }, keyCode) => {
    const wc = BrowserWindow.getAllWindows()[0].webContents
    wc.sendInputEvent({ type: 'keyDown', keyCode })
    wc.sendInputEvent({ type: 'keyUp', keyCode })
  }, keyCode)
  await press(']')
  await expect(body).toHaveAttribute('data-playback', '2')
  await expect.poll(current).toBeCloseTo(191 + 1 / 30, 4)
  await press('[')
  await expect.poll(current).toBeCloseTo(191, 4)
})

test('os marcadores do YouTube capturam o instante do menu e acompanham o vídeo entre notas após reiniciar', async ({ page, app, dataDir }) => {
  const { id, revision } = await seed(page, cardMarkdown.replace(videoURL, videoURL + '&t=191s'))
  const card = cards(page).first()
  await play(card, 191)
  await changePlayback(page, card, 'seek', 400)
  await card.getByRole('button', { name: 'Marcadores de tempo' }).click()
  const mark = page.getByRole('menuitem', { name: 'Marcar este instante (6:40)' })
  await expect(mark).toBeVisible()
  await changePlayback(page, card, 'seek', 505)
  await mark.click()
  const form = page.getByRole('dialog', { name: 'Marcar este instante' })
  await expect(form.getByLabel('Instante', { exact: true })).toHaveValue('6:40')
  await form.getByLabel('Título (opcional)').fill('Exemplo')
  await form.getByRole('button', { name: 'Salvar' }).click()
  await expect(form).toHaveCount(0)
  await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
  await changePlayback(page, card, 'pause', 505)
  await card.locator('.youtube-title').click({ button: 'right' })
  await page.getByRole('button', { name: 'Marcar este instante (8:25)' }).click()
  await form.getByLabel('Instante', { exact: true }).fill('0:45')
  await form.getByRole('button', { name: 'Salvar' }).click()
  await expect(form).toHaveCount(0)
  await card.getByRole('button', { name: 'Recolher vídeo' }).click()
  await expect(card.locator('.youtube-position')).toHaveText('Retomar em 8:25')
  await expect(card.getByRole('button', { name: 'Voltar a 3:11' })).toBeVisible()
  expect(await page.evaluate(async id => (await window.desktop.readPage(id)).revision, id)).toBe(revision)
  await closeWindow(app)
  const { app: reopened, page: win } = await reopenLibrary(dataDir)
  try {
    const original = cards(win).first()
    await expect(original.locator('.youtube-position')).toHaveText('Retomar em 8:25')
    await openTreeNoteInNewTab(win, 'ArcoVerde')
    await expect(win.getByRole('tab', { name: 'ArcoVerde' })).toHaveAttribute('aria-selected', 'true')
    const other = cards(win).first()
    const menu = await videoMenu(other)
    await menu.getByRole('menuitem', { name: 'Marcadores desta mídia' }).click()
    const list = win.getByRole('dialog', { name: 'Marcadores desta mídia' })
    await expect(list.locator('li strong')).toHaveText(['0:45', '6:40'])
    await list.getByRole('button', { name: 'Editar marcador em 6:40' }).click()
    const edit = win.getByRole('dialog', { name: 'Editar marcador' })
    await edit.getByLabel('Instante', { exact: true }).fill('401')
    await edit.getByRole('button', { name: 'Salvar' }).click()
    await list.getByRole('button', { name: 'Copiar link em 6:41' }).click()
    await expect(list.getByRole('status')).toHaveText('Link copiado.')
    expect(await reopened.evaluate(({ clipboard }) => clipboard.readText())).toBe(videoURL + '&t=401s')
    await list.getByRole('button', { name: 'Excluir marcador em 0:45' }).click()
    await win.getByRole('dialog', { name: 'Excluir marcador?' }).getByRole('button', { name: 'Excluir' }).click()
    await expect(list.locator('li')).toHaveCount(1)
    await list.getByRole('button', { name: /6:41.*Exemplo/ }).click()
    await expect(playerBody(other)).toHaveAttribute('data-playback', '1')
    await expect(playerBody(other)).toHaveAttribute('data-seconds', '401')
  } finally {
    await reopened.close()
  }
})

async function editStart(card: Locator) {
  const menu = await videoMenu(card)
  await menu.getByRole('menuitem', { name: 'Editar início…' }).click()
  const dialog = card.page().getByRole('dialog', { name: 'Editar início do vídeo' })
  return {
    time: dialog.getByRole('textbox', { name: 'Instante do link' }),
    resume: dialog.getByRole('checkbox', { name: 'Retomar de onde parei' }),
    alwaysFromStart: dialog.getByRole('button', { name: 'Sempre do início' }),
    cancel: dialog.getByRole('button', { name: 'Cancelar' }),
    save: dialog.getByRole('button', { name: 'Salvar' }),
    error: dialog.getByRole('alert'),
  }
}

test('editar o título com o vídeo tocando mantém o mesmo player, a posição e o histórico', async ({ page }) => {
  await seed(page, cardMarkdown.replace(videoURL, videoURL + '&t=191s'))
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const card = cards(page).first()
  const link = card.locator('.youtube-title')
  await play(card, 191)
  await changePlayback(page, card, 'seek', 263)
  await playerBody(card).evaluate(() => { window.simulatedPlayer!.instanceTag = 'original' })

  await link.click({ button: 'right' })
  await page.getByRole('button', { name: 'Editar título…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Editar título do vídeo' })
  const input = dialog.getByRole('textbox', { name: 'Título' })
  await expect(input).toHaveValue('Aula')
  const title = 'Aula de Física & Óptica'
  await input.fill(title)
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(dialog).toHaveCount(0)
  for (const [key, name] of [['', title], ['Control+z', 'Aula'], ['Control+Shift+z', title]]) {
    if (key) await editor.press(key)
    await expect(link).toHaveText(name)
    await expect(link).toHaveAccessibleName('Abrir no YouTube: ' + name)
    await expect(link).toHaveAttribute('href', videoURL + '&t=191s')
    await expect(player(card)).toHaveAttribute('title', 'Player do YouTube: ' + name)
    await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
    await expect(playerBody(card)).toHaveAttribute('data-seconds', '263')
    expect(await playerBody(card).evaluate(() => window.simulatedPlayer?.instanceTag)).toBe('original')
  }
  const media = await openMedia(page)
  await expect(media.getByRole('button', { name: 'Ir para ' + title })).toBeVisible()
  await page.keyboard.press('Escape')
  await changePlayback(page, card, 'seek', 320)
  await card.getByRole('button', { name: 'Recolher vídeo' }).click()
  await play(card, 320)
})

test('edita o início de um vídeo antigo, desfaz e refaz a mudança e mantém a retomada desligada ao reiniciar', async ({ page, app, dataDir }) => {
  await seed(page)
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const card = cards(page).first()
  const link = card.getByRole('link', { name: /Abrir no YouTube/ })
  const cancelled = await editStart(card)
  await expect(cancelled.resume).toBeChecked()
  await cancelled.time.fill('1:15')
  await cancelled.resume.uncheck()
  await cancelled.cancel.click()
  await expect(link).toHaveAttribute('href', videoURL)

  const edit = await editStart(card)
  await expect(edit.resume).toBeChecked()
  await expect(edit.time).toHaveValue(/^0?0:00$/)
  await edit.time.fill('3:92')
  await edit.save.click()
  await expect(edit.error).toBeVisible()
  await edit.time.fill('3:11')
  await edit.resume.uncheck()
  await edit.save.click()
  await expect(link).toHaveAttribute('href', videoURL + '&t=191s')
  await editor.press('Control+z')
  await expect(link).toHaveAttribute('href', videoURL)
  await editor.press('Control+Shift+z')
  await expect(link).toHaveAttribute('href', videoURL + '&t=191s')
  await play(card, 191)
  await changePlayback(page, card, 'seek', 300)
  await card.getByRole('button', { name: 'Recolher vídeo' }).click()
  await play(card, 191)
  await changePlayback(page, card, 'seek', 505)
  await card.getByRole('button', { name: 'Recolher vídeo' }).click()
  await closeWindow(app)

  const { app: reopened, page: win } = await reopenLibrary(dataDir)
  try {
    const restored = cards(win).first()
    await expect(restored.getByRole('link', { name: /Abrir no YouTube/ })).toHaveAttribute('href', videoURL + '&t=191s')
    const settings = await editStart(restored)
    await expect(settings.time).toHaveValue(/^0?3:11$/)
    await expect(settings.resume).not.toBeChecked()
    await settings.cancel.click()
    await play(restored, 191)
  } finally {
    await reopened.close()
  }
})

test('a ação avulsa do menu ignora o progresso sem desativar a retomada do cartão', async ({ page }) => {
  await seed(page, cardMarkdown + '\n\n' + cardMarkdown.replace(videoURL, videoURL + '&t=191s'))
  for (const [index, seconds, action] of [[0, 0, 'Reproduzir do início'], [1, 191, 'Reproduzir a partir de 3:11']] as const) {
    const card = cards(page).nth(index)
    const collapse = card.getByRole('button', { name: 'Recolher vídeo' })
    await play(card, seconds)
    await changePlayback(page, card, 'seek', 350)
    await collapse.click()
    const menu = await videoMenu(card)
    await menu.getByRole('menuitem', { name: action }).click()
    await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
    await expect(playerBody(card)).toHaveAttribute('data-seconds', String(seconds))
    await changePlayback(page, card, 'seek', 228)
    await collapse.click()
    await play(card, 228)
    await collapse.click()
  }

  const marked = cards(page).last()
  const edit = await editStart(marked)
  await edit.alwaysFromStart.click()
  await expect(edit.time).toHaveValue(/^0?0:00$/)
  await expect(edit.resume).not.toBeChecked()
  await edit.save.click()
  await expect(marked.getByRole('link', { name: /Abrir no YouTube/ })).toHaveAttribute('href', videoURL)
  await play(marked, 0)
  await changePlayback(page, marked, 'seek', 45)
  await marked.getByRole('button', { name: 'Recolher vídeo' }).click()
  await play(marked, 0)
})

test('reproduz na nota e lembra a posição por ocorrência e página após reiniciar', async ({ page, app, dataDir }) => {
  const snapshot = await seed(page, cardMarkdown + '\n\n' + cardMarkdown)
  const first = cards(page).first()
  await expect(page.locator('iframe')).toHaveCount(0)
  const width = (await first.boundingBox())!.width
  await play(first, 0)
  expect((await first.boundingBox())!.width).toBeGreaterThan(width)
  expect(await playerBody(first).evaluate(() => typeof window.desktop)).toBe('undefined')
  await changePlayback(page, first, 'seek', 74)
  await first.getByRole('button', { name: 'Recolher vídeo' }).click()
  await expect(player(first)).toHaveCount(0)
  await expect(start(first)).toBeFocused()
  await expect(first.getByText('Retomar em 1:14')).toBeVisible()
  await play(first, 74)
  await playerBody(first).evaluate(() => { window.simulatedPlayer!.instanceTag = 'mesmo player' })

  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(page.getByRole('tab', { name: 'ArcoVerde' })).toHaveAttribute('aria-selected', 'true')
  const floating = page.locator('.floating-youtube')
  await expect(player(floating)).toBeVisible()
  await expect(playerBody(floating)).toHaveAttribute('data-playback', '1')
  expect(await playerBody(floating).evaluate(() => window.simulatedPlayer?.instanceTag)).toBe('mesmo player')
  await floating.getByRole('button', { name: 'Ir à nota' }).click()
  await expect(playerBody(first)).toHaveAttribute('data-playback', '1')
  expect(await playerBody(first).evaluate(() => window.simulatedPlayer?.instanceTag)).toBe('mesmo player')
  await page.getByRole('tab', { name: 'ArcoVerde' }).click()
  await expect(player(floating)).toBeVisible()
  await play(cards(page).first(), 0)
  await expect(floating).toHaveCount(0)
  await changePlayback(page, cards(page).first(), 'seek', 32)
  await page.getByRole('tab', { name: /Artigo 5º$/ }).click()
  await expectPaused(first, 74)
  const opened = await recordExternalLinks(app)
  await first.getByRole('link', { name: /Abrir no YouTube/ }).click()
  await expect.poll(() => opened.jsonValue()).toEqual([videoURL + '&t=74s'])
  await expectPaused(first, 74)
  await play(cards(page).nth(1), 0)
  await changePlayback(page, cards(page).nth(1), 'seek', 16)
  expect((await page.evaluate(id => window.desktop.readPage(id), snapshot.id)).revision).toBe(snapshot.revision)

  await closeWindow(app)
  const { app: reopened, page: win } = await reopenLibrary(dataDir)
  try {
    await expect(cards(win)).toHaveCount(2)
    await expectPaused(cards(win).nth(1), 16)
    await expect(player(cards(win).nth(0))).toHaveCount(0)
    await play(cards(win).nth(0), 74)
    await play(cards(win).nth(1), 16)
    await win.getByRole('tab', { name: 'ArcoVerde' }).click()
    await expectPaused(cards(win).first(), 32)
  } finally {
    await reopened.close()
  }
})

test('inserir linhas acima mantém a reprodução e fechar a aba encerra o player flutuante', async ({ page }) => {
  await seed(page, 'Antes\n\n' + cardMarkdown)
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const card = cards(page).first()
  await play(card, 0)
  await changePlayback(page, card, 'seek', 60)
  await playerBody(card).evaluate(() => { window.simulatedPlayer!.instanceTag = 'original' })
  await editor.getByText('Antes', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Nova linha')
  await expect(editor).toContainText('Nova linha')
  await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
  expect(await playerBody(card).evaluate(() => window.simulatedPlayer!.instanceTag)).toBe('original')
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  const floating = page.locator('.floating-youtube')
  await expect(playerBody(floating)).toHaveAttribute('data-seconds', '60')
  await page.getByRole('tab', { name: /Artigo 5º$/ }).click({ button: 'middle' })
  await expect(floating).toHaveCount(0)
  await expect(page.locator('iframe')).toHaveCount(0)
})

for (const paused of [false, true]) {
  test(`editar linhas vizinhas mantém o YouTube ${paused ? 'pausado' : 'tocando'} sem recarregar`, async ({ page }) => {
    await page.route(/^https?:/, route => route.abort('internetdisconnected'))
    await seed(page, ['Antes', cardMarkdown, 'Depois'].join('\n\n'))
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    const card = cards(page).first()
    const rows = editor.locator(':scope > p')
    let seconds = 87.25
    await play(card, 0)
    await changePlayback(page, card, 'seek', seconds)
    if (paused) await changePlayback(page, card, 'pause', seconds)
    await playerBody(card).evaluate(() => {
      window.simulatedPlayer!.instanceTag = 'original'
      window.simulatedPlayer!.transitions = []
    })
    const provider = player(card).contentFrame().locator('iframe').contentFrame().getByRole('link', { name: 'Assistir no YouTube' })
    await provider.evaluate(link => { link.dataset.session = 'original' })
    const checkPlayer = async () => {
      await expect(provider).toHaveAttribute('data-session', 'original')
      // Advance the simulated clock by one tick only while the SDK is playing.
      // A pause/restart or compensating seek would also leave a transition.
      if (!paused) seconds++
      expect(await playerBody(card).evaluate(() => {
        const mock = window.simulatedPlayer!
        const state = mock.getPlayerState()
        if (state === 1) mock.seconds++
        return { instanceTag: mock.instanceTag, seconds: mock.seconds, transitions: mock.transitions, state }
      })).toEqual({ instanceTag: 'original', seconds, transitions: [], state: paused ? 2 : 1 })
    }
    for (const line of ['Antes', 'Depois']) {
      const index = line === 'Antes' ? 0 : 1
      const atEnd = async () => {
        await editor.getByText(line, { exact: true }).click()
        await page.keyboard.press('End')
      }
      await atEnd()
      for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
      await expect(rows).toHaveCount(5)
      await checkPlayer()
      await page.keyboard.press('Backspace')
      await expect(rows).toHaveCount(4)
      await checkPlayer()
      await atEnd()
      await page.keyboard.press('Delete')
      await expect(rows).toHaveCount(3)
      await checkPlayer()
      await page.keyboard.press('Delete')
      await expect(rows).toHaveText(['Antes', 'Depois'])
      await checkPlayer()
      for (const content of ['Um', 'Dois', 'Três']) {
        await page.keyboard.press('Enter')
        await page.keyboard.insertText(content)
      }
      await expect(rows.nth(index + 3)).toHaveText('Três')
      await checkPlayer()
      // End the selection inside the last paragraph, before the card boundary.
      await rows.evaluateAll((paragraphs, index) => {
        const first = paragraphs[index].firstChild!
        const last = paragraphs[index + 3].firstChild!
        getSelection()!.setBaseAndExtent(first, first.textContent!.length, last, last.textContent!.length)
      }, index)
      await page.keyboard.press('Backspace')
      await expect(rows).toHaveText(['Antes', 'Depois'])
      await checkPlayer()
    }
  })
}

for (const [kind, prefix] of [['lista', '- Antes\n- '], ['citação', '> Antes\n>\n> ']]) {
  test(`reconstruir a ${kind} ao editar acima do cartão preserva o player do YouTube`, async ({ page }) => {
    await page.route(/^https?:/, route => route.abort('internetdisconnected'))
    await seed(page, prefix + cardMarkdown + '\n\nDepois')
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    const card = cards(page).first()
    await play(card, 0)
    await changePlayback(page, card, 'seek', 42.5)
    await playerBody(card).evaluate(() => { window.simulatedPlayer!.instanceTag = 'original' })
    await editor.getByText('Antes', { exact: true }).click()
    for (const key of ['End', 'Enter', 'A', 'Enter', 'B', 'Enter', 'Backspace', 'Control+z', 'Control+y'])
      await page.keyboard.press(key)
    await expect(playerBody(card)).toHaveAttribute('data-seconds', '42.5')
    await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
    expect(await playerBody(card).evaluate(() => window.simulatedPlayer!.instanceTag)).toBe('original')
  })
}

test('minimizar pausa o YouTube sem recarregar o vídeo na nota ou no player flutuante', async ({ page, app }) => {
  await seed(page)
  const card = cards(page).first()
  await play(card, 0)
  await changePlayback(page, card, 'seek', 63.25)
  await playerBody(card).evaluate(() => { window.simulatedPlayer!.instanceTag = 'original' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].blur())
  expect(await page.evaluate(() => document.hidden)).toBe(false)
  await expect(playerBody(card)).toHaveAttribute('data-playback', '1')

  await minimizeAndRestore(app, page, () => expectPaused(card, 63.25))
  await expectPaused(card, 63.25)
  expect(await playerBody(card).evaluate(() => window.simulatedPlayer?.instanceTag)).toBe('original')
  await playerBody(card).evaluate(() => window.simulatedPlayer!.playVideo())
  await changePlayback(page, card, 'seek', 70.5)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  const floating = page.locator('.floating-youtube')
  await expect(playerBody(floating)).toHaveAttribute('data-playback', '1')
  await minimizeAndRestore(app, page, () => expectPaused(floating, 70.5))
  await expectPaused(floating, 70.5)
  await floating.getByRole('button', { name: 'Ir à nota' }).click()
  await expectPaused(card, 70.5)
  expect(await playerBody(card).evaluate(() => window.simulatedPlayer?.instanceTag)).toBe('original')
})

async function prepareTabSwitch(page: Page, resume: boolean, floating = true) {
  await page.evaluate(({ resume, floating }) => window.desktop.setPreferences({
    resumeYoutubeOnReturn: resume, keepYoutubePlaying: floating,
  }), { resume, floating })
  await seed(page)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  const origin = page.getByRole('tab', { name: /Artigo 5º$/ })
  await origin.click()
  const card = cards(page).first()
  await play(card, 0)
  await changePlayback(page, card, 'seek', 6.25)
  await playerBody(card).evaluate(() => { window.simulatedPlayer!.instanceTag = 'original' })
  return { card, origin, panel: page.locator('.floating-youtube') }
}

async function minimizeDuringSwitch(page: Page, whileHidden: () => Promise<void>) {
  // Deliver the visibility event in the same task as the click, before
  // the asynchronous tab switch can finish deactivating the old note.
  await page.getByRole('tab', { name: 'ArcoVerde' }).evaluate((target: HTMLElement) => {
    target.click()
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  try {
    await expect(page.getByRole('tab', { name: 'ArcoVerde', selected: true })).toBeVisible()
    await whileHidden()
  } finally {
    await page.evaluate(() => {
      Reflect.deleteProperty(document, 'hidden')
      document.dispatchEvent(new Event('visibilitychange'))
    })
  }
}

for (const resume of [false, true]) {
  test('minimizar durante a troca de aba conserva o flutuante, retomada ' + resume, async ({ page }) => {
    const { card, panel } = await prepareTabSwitch(page, resume)
    await minimizeDuringSwitch(page, () => expectPaused(panel, 6.25))
    await expect(playerBody(panel)).toHaveAttribute('data-playback', resume ? '1' : '2')
    await panel.getByRole('button', { name: 'Ir à nota' }).click()
    await expect(playerBody(card)).toHaveAttribute('data-seconds', '6.25')
    await expect(playerBody(card)).toHaveAttribute('data-playback', resume ? '1' : '2')
    expect(await playerBody(card).evaluate(() => window.simulatedPlayer!.instanceTag)).toBe('original')
    await expect(page.locator('iframe.youtube-player')).toHaveCount(1)
  })
}

test('a pausa manual antes de minimizar durante a troca de aba não cria um flutuante', async ({ page }) => {
  const { card, origin } = await prepareTabSwitch(page, true)
  await changePlayback(page, card, 'pause', 6.25)
  await minimizeDuringSwitch(page, () => expect(page.locator('iframe.youtube-player, .floating-youtube')).toHaveCount(0))
  await origin.click()
  await expectPaused(card, 6)
})

test('sem continuidade, minimizar durante a troca de aba libera o player e guarda a posição', async ({ page }) => {
  const { card, origin } = await prepareTabSwitch(page, false, false)
  await minimizeDuringSwitch(page, () => expect(page.locator('iframe.youtube-player, .floating-youtube')).toHaveCount(0))
  await origin.click()
  await expectPaused(card, 6)
})

test('fechar a aba de origem enquanto a janela está minimizada cancela a retomada do flutuante', async ({ page }) => {
  const { card, origin, panel } = await prepareTabSwitch(page, true)
  await minimizeDuringSwitch(page, async () => {
    await expectPaused(panel, 6.25)
    await origin.dispatchEvent('auxclick', { button: 1 })
    await expect(origin).toHaveCount(0)
    await expect(page.locator('iframe.youtube-player, .floating-youtube')).toHaveCount(0)
  })
  await openTreeNoteInNewTab(page, 'Artigo 5º')
  await expectPaused(card, 6)
})

test('a retomada após minimizar respeita a pausa manual e a substituição da nota', async ({ page, app }) => {
  await page.evaluate(() => window.desktop.setPreferences({ resumeYoutubeOnReturn: true }))
  await seed(page)
  const card = cards(page).first()
  await play(card, 0)
  await changePlayback(page, card, 'seek', 52)
  await minimizeAndRestore(app, page, () => expectPaused(card, 52))
  await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  const floating = page.locator('.floating-youtube')
  await expect(playerBody(floating)).toHaveAttribute('data-playback', '1')
  await minimizeAndRestore(app, page, () => expectPaused(floating, 52))
  await expect(playerBody(floating)).toHaveAttribute('data-playback', '1')
  await changePlayback(page, floating, 'pause', 52)
  await minimizeAndRestore(app, page, () => expectPaused(floating, 52))
  await floating.getByRole('button', { name: 'Ir à nota' }).click()
  await expectPaused(card, 52)
  await page.getByRole('tab', { name: 'ArcoVerde' }).click({ button: 'middle' })
  await playerBody(card).evaluate(() => window.simulatedPlayer!.playVideo())
  await changePlayback(page, card, 'seek', 90)
  await treeRow(page, 'ArcoVerde').click()
  await expect(page.getByRole('tab', { name: 'ArcoVerde', selected: true })).toBeVisible()
  await expect(page.locator('iframe.youtube-player, .floating-youtube')).toHaveCount(0)
  await treeRow(page, 'Artigo 5º').click()
  await expectPaused(card, 90)
})

test('a retomada opcional só religa um vídeo que estava tocando na aba', async ({ page, app, dataDir }) => {
  await seed(page)
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  const floating = dialog.getByRole('switch', { name: /Continuar o YouTube/ })
  await expect(floating).toBeChecked()
  await floating.uncheck()
  const resume = dialog.getByLabel('Retomar o vídeo ao voltar à aba')
  await expect(resume).not.toBeChecked()
  await resume.check()
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  const card = cards(page).first()
  await play(card, 0)
  await changePlayback(page, card, 'seek', 88)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.getByRole('tab', { name: /Artigo 5º$/ }).click()
  await expect(playerBody(card)).toHaveAttribute('data-seconds', '88')
  await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
  await changePlayback(page, card, 'pause', 88)
  await page.getByRole('tab', { name: 'ArcoVerde' }).click()
  await page.getByRole('tab', { name: /Artigo 5º$/ }).click()
  await expectPaused(card, 88)
  await card.getByRole('button', { name: 'Recolher vídeo' }).click()
  await page.getByRole('tab', { name: 'ArcoVerde' }).click()
  await page.getByRole('tab', { name: /Artigo 5º$/ }).click()
  await expect(start(card)).toBeVisible()
  await expect(player(card)).toHaveCount(0)
  await play(card, 88)
  await closeWindow(app)
  const reopened = await reopenLibrary(dataDir)
  try {
    await expectPaused(cards(reopened.page).first(), 88)
  } finally {
    await reopened.app.close()
  }
})

test('uma restrição de incorporação oferece o título para abrir o vídeo no navegador', async ({ page, app }) => {
  await seed(page)
  const opened = await recordExternalLinks(app)
  const card = cards(page).first()
  await play(card, 0)
  await playerBody(card).evaluate(() => window.simulatedPlayer!.fail())
  await expect(player(card)).toHaveCount(0)
  await expect(card.getByRole('status')).toBeVisible()
  expect(await opened.jsonValue()).toEqual([])
  await card.getByRole('link', { name: /Abrir no YouTube/ }).click()
  await expect.poll(() => opened.jsonValue()).toEqual([videoURL])
})

for (const control of ['título do cartão', 'link do player'] as const) {
  test(`abrir o YouTube pelo ${control} pausa a nota e envia o ponto atual`, async ({ page, app }) => {
    await seed(page)
    const card = cards(page).first()
    const opened = await recordExternalLinks(app)
    await play(card, 0)
    await changePlayback(page, card, 'seek', 48)
    // Time advanced after the last SDK state change. Use the precise position
    // at the click rather than copying the embed link (which starts at zero).
    await playerBody(card).evaluate(() => { window.simulatedPlayer!.seconds = 73.8 })
    const link = control === 'título do cartão' ? card.getByRole('link', { name: /Abrir no YouTube/ })
      : player(card).contentFrame().frameLocator('iframe').getByRole('link', { name: 'Assistir no YouTube' })
    await link.click()
    await expect.poll(() => opened.jsonValue()).toEqual([videoURL + '&t=73s'])
    await expect(playerBody(card)).toHaveAttribute('data-playback', '2')
    await card.getByRole('button', { name: 'Recolher vídeo' }).click()
    await expect(card.getByText('Retomar em 1:13')).toBeVisible()
    await play(card, 73)
  })
}

test('a alça no vídeo em execução respeita o zoom e o tamanho salvo pode ser restaurado no rodapé',
  async ({ page, app, dataDir }) => {
    await page.setViewportSize({ width: 1800, height: 1100 })
    await seed(page)
    // At 150% the resized video needs 712 unzoomed pixels, wider than the
    // default note. Give the drag room to finish without hitting the edge.
    await page.getByRole('button', { name: 'Largura do texto', exact: true }).click()
    await page.getByRole('button', { name: 'Ampla', exact: true }).click()
    await page.keyboard.press('Escape')
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    const card = cards(page).first()
    const posterWidth = (await card.boundingBox())!.width
    for (let i = 0; i < 5; i++) await editor.press('Control+=')
    await expect(page.getByRole('button', { name: /^Zoom da nota/ })).toHaveText('150%')
    await play(card, 0)
    const original = (await card.boundingBox())!.width
    await changePlayback(page, card, 'seek', 89)
    const handle = card.getByRole('slider', { name: 'Largura do vídeo' })
    await handle.scrollIntoViewIfNeeded()
    const grip = (await handle.boundingBox())!
    const x = grip.x + grip.width / 2
    const y = grip.y + grip.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 108, y, { steps: 6 })
    await page.mouse.up()
    await expect.poll(async () => Math.round((await card.boundingBox())!.width)).toBe(Math.round(original) + 108)
    const move = page.getByRole('button', { name: 'Mover bloco', exact: true })
    await expect(move).toBeVisible()
    const corner = (await card.boundingBox())!
    expect((await move.boundingBox())!.x).toBeCloseTo(corner.x + corner.width + 5, 0)
    const resized = (await player(card).boundingBox())!
    expect(resized.width / resized.height).toBeCloseTo(16 / 9, 2)
    await expect(playerBody(card)).toHaveAttribute('data-seconds', '89')
    await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
    await card.getByRole('button', { name: 'Recolher vídeo' }).click()
    await editor.press('Control+0')
    const resizedWidth = Math.round((original + 108) / 1.5)
    await expect.poll(async () => Math.round((await card.boundingBox())!.width)).toBe(resizedWidth)
    await play(card, 89)

    await closeWindow(app)
    const { app: reopened, page: win } = await reopenLibrary(dataDir)
    try {
      await win.setViewportSize({ width: 1800, height: 1100 })
      const restored = cards(win).first()
      await expectPaused(restored, 89)
      await playerBody(restored).evaluate(() => window.simulatedPlayer!.playVideo())
      await expect.poll(async () => Math.round((await restored.boundingBox())!.width)).toBe(resizedWidth)
      await restored.locator('figcaption').click({ button: 'right', position: { x: 4, y: 4 } })
      const options = win.getByRole('menu', { name: 'Opções do vídeo' })
      await expect(options.getByRole('menuitem', { name: /Tamanho do objeto|Restaurar tamanho automático/ })).toHaveCount(0)
      await options.getByRole('menuitem', { name: 'Redimensionar', exact: true }).click()
      const resize = win.getByRole('menu', { name: 'Redimensionar', exact: true })
      await expect(resize.getByRole('menuitem')).toHaveText([
        'Tamanho do objeto…', 'Reduzir largura à metade', 'Restaurar tamanho automático',
        'Ajustar este objeto à maior largura da nota', 'Ajustar este objeto à menor largura da nota',
        'Ajustar este objeto à maior altura da nota', 'Ajustar este objeto à menor altura da nota',
        'Aplicar esta largura aos demais objetos da nota', 'Aplicar esta altura aos demais objetos da nota',
      ])
      const relative = resize.getByRole('menuitem', { name: /^(Ajustar este objeto|Aplicar esta)/ })
      await expect(relative).toHaveCount(6)
      for (const action of await relative.all()) await expect(action).toBeDisabled()
      await resize.getByRole('menuitem', { name: 'Reduzir largura à metade' }).click()
      await expect.poll(async () => Math.round((await restored.boundingBox())!.width)).toBe(Math.max(360, Math.round(resizedWidth / 2)))
      await expect(playerBody(restored)).toHaveAttribute('data-playback', '1')
      await restored.locator('figcaption').click({ button: 'right', position: { x: 4, y: 4 } })
      await options.getByRole('menuitem', { name: 'Redimensionar', exact: true }).click()
      await resize.getByRole('menuitem', { name: 'Restaurar tamanho automático' }).click()
      await expect.poll(async () => Math.round((await restored.boundingBox())!.width)).toBe(Math.round(original / 1.5))
      await expect(playerBody(restored)).toHaveAttribute('data-playback', '1')
      await restored.getByRole('button', { name: 'Recolher vídeo' }).click()
      await expect.poll(async () => (await restored.boundingBox())!.width).toBe(posterWidth)
      const edit = win.getByRole('textbox', { name: 'Conteúdo da nota' })
      await edit.press('Control+s')
      await expect.poll(() => win.evaluate(async () => {
        const api = window.desktop
        return (await api.readPage((await api.preferences()).lastPageId!)).markdown
      })).toBe(cardMarkdown + '\n')
    } finally {
      await reopened.close()
    }
  })

test('recuar e mover um cartão numerado em reprodução mantém o vídeo no mesmo instante', async ({ page }) => {
  await seed(page, '# Antes\n\n7. ' + cardMarkdown + '\n\nDepois')
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const card = cards(page).first()
  const left = () => card.evaluate(el => el.getBoundingClientRect().left)
  const order = () => editor.evaluate(el => [...el.children].map(block =>
    block.querySelector('figure') ? 'vídeo' : block.textContent))
  const stillPlaying = async (marker = '7.') => {
    await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
    await expect(playerBody(card)).toHaveAttribute('data-seconds', '97')
    expect(await playerBody(card).evaluate(() => window.simulatedPlayer?.instanceTag)).toBe('original')
    await expect(card.locator('xpath=ancestor::li[1]')).toHaveAttribute('data-list-marker', marker)
  }
  await play(card, 0)
  await playerBody(card).evaluate(() => { window.simulatedPlayer!.instanceTag = 'original' })
  await changePlayback(page, card, 'seek', 97)
  const initial = await left()
  // The card's interactive controls retain normal keyboard focus traversal.
  const title = card.getByRole('link', { name: /Abrir no YouTube/ })
  await title.focus()
  await page.keyboard.press('Tab')
  await expect(title).not.toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(title).toBeFocused()
  expect(await left()).toBe(initial)
  await stillPlaying()
  await card.locator('figcaption').click({ position: { x: 4, y: 4 } })
  await expect(card).toHaveClass(/ProseMirror-selectednode/)
  await page.keyboard.press('Tab')
  await expect.poll(left).toBeGreaterThan(initial + 5)
  await stillPlaying('g.')
  await page.keyboard.press('Shift+Tab')
  await expect.poll(left).toBe(initial)
  await stillPlaying()
  await page.keyboard.press('Alt+ArrowUp')
  await expect.poll(order).toEqual(['vídeo', 'Antes', 'Depois'])
  await stillPlaying()
  await page.keyboard.press('Alt+ArrowDown')
  await expect.poll(order).toEqual(['Antes', 'vídeo', 'Depois'])
  await stillPlaying()
  await changePlayback(page, card, 'pause', 97)
  await card.locator('figcaption').click({ position: { x: 4, y: 4 } })
  await page.keyboard.press('Tab')
  await expect.poll(left).toBeGreaterThan(initial + 5)
  await expectPaused(card, 97)
  expect(await playerBody(card).evaluate(() => window.simulatedPlayer?.instanceTag)).toBe('original')
})

test('mover o bloco pai também preserva o player e seu tempo de reprodução', async ({ page }) => {
  await seed(page, '# Antes\n\n1. Bloco pai\n   - ' + cardMarkdown + '\n\nDepois')
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const card = cards(page).first()
  await play(card, 0)
  await changePlayback(page, card, 'seek', 139)
  await editor.getByText('Bloco pai', { exact: true }).click()
  await page.keyboard.press('Alt+ArrowUp')
  await expect(editor.locator(':scope > *').first()).toContainText('Bloco pai')
  await expect(editor.locator(':scope > *').first().locator('figure')).toHaveCount(1)
  await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
  await expect(playerBody(card)).toHaveAttribute('data-seconds', '139')
})

test('Ctrl e Shift na área aberta do YouTube selecionam o cartão e mantêm a pausa e o ponto assistido', async ({ page }) => {
  await seed(page, ['Antes', cardMarkdown, 'Entre', cardMarkdown, 'Depois'].join('\n\n'))
  const first = cards(page).first()
  const second = cards(page).last()
  await play(second, 0)
  await changePlayback(page, second, 'seek', 47)
  await changePlayback(page, second, 'pause', 47)
  const frame = player(second)
  await frame.focus()
  const pick = async (key: 'Control' | 'Shift') => {
    await frame.scrollIntoViewIfNeeded()
    const rect = (await frame.boundingBox())!
    await page.keyboard.down(key)
    await expect(frame).toHaveCSS('pointer-events', 'none')
    await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2)
    await page.keyboard.up(key)
    await expect(frame).toHaveCSS('pointer-events', 'auto')
    await expectPaused(second, 47)
  }
  await pick('Control')
  await expect(second).toHaveClass(/ProseMirror-selectednode/)
  await first.locator('.youtube-play').click({ modifiers: ['Control'] })
  await expect(cards(page).and(page.locator('.media-range-selected'))).toHaveCount(2)
  await first.locator('figcaption').click({ position: { x: 4, y: 4 } })
  await pick('Shift')
  await expect(cards(page).and(page.locator('.media-range-selected'))).toHaveCount(2)
  await expect(player(first)).toHaveCount(0)
})

test('uma seleção entre dois vídeos mantém a reprodução na ocorrência escolhida', async ({ page }) => {
  await seed(page, ['Antes', cardMarkdown, '<p data-indent="2"></p>', cardMarkdown, 'Depois'].join('\n\n'))
  const first = cards(page).first()
  const second = cards(page).nth(1)
  await play(second, 0)
  await changePlayback(page, second, 'seek', 53)
  await playerBody(second).evaluate(() => { window.simulatedPlayer!.instanceTag = 'segundo' })
  await first.locator('figcaption').click({ position: { x: 4, y: 4 } })
  await second.locator('figcaption').click({ modifiers: ['Shift'], position: { x: 4, y: 4 } })
  for (const key of ['Alt+ArrowRight', 'Alt+ArrowUp', 'Alt+ArrowDown', 'Alt+ArrowLeft']) {
    await page.keyboard.press(key)
    await expect(cards(page).and(page.locator('.media-range-selected'))).toHaveCount(2)
    await expect(player(first)).toHaveCount(0)
    await expect(playerBody(second)).toHaveAttribute('data-playback', '1')
    await expect(playerBody(second)).toHaveAttribute('data-seconds', '53')
    expect(await playerBody(second).evaluate(() => window.simulatedPlayer?.instanceTag)).toBe('segundo')
  }
})

async function openMedia(page: Page) {
  await page.getByRole('button', { name: 'Exibir', exact: true }).click()
  await page.getByRole('button', { name: /^Mídias abertas/ }).click()
  return page.getByRole('dialog', { name: 'Mídias abertas' })
}

test('Mídias abertas mantém a pausa na origem e retoma o YouTube suspenso só na ocorrência escolhida', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({ resumeYoutubeOnReturn: true }))
  await seed(page, [cardMarkdown, cardMarkdown].join('\n\n'))
  const second = cards(page).nth(1)
  await play(second, 0)
  await changePlayback(page, second, 'seek', 79)
  await changePlayback(page, second, 'pause', 79)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  const dialog = await openMedia(page)
  await expect(dialog.getByRole('button', { name: 'Retomar todas' })).toBeDisabled()
  await expect(page.locator('iframe.youtube-player, .floating-youtube')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Ir para Aula' }).click()
  await expectPaused(second, 79)

  await page.getByRole('tab', { name: 'ArcoVerde' }).click()
  await openMedia(page)
  const resume = dialog.getByRole('button', { name: 'Retomar na nota: Aula', exact: true })
  await expect(resume).toBeVisible()
  await expect(page.locator('iframe.youtube-player, .floating-youtube')).toHaveCount(0)
  await resume.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('tab', { name: /Artigo 5º$/, selected: true })).toBeVisible()
  await expect(second).toHaveClass(/ProseMirror-selectednode/)
  await expect(playerBody(second)).toHaveAttribute('data-playback', '1')
  await expect(playerBody(second)).toHaveAttribute('data-seconds', '79')
  await expect(page.locator('iframe.youtube-player')).toHaveCount(1)
})

test('Retomar na nota encerra o outro YouTube antes de o SDK confirmar a reprodução', async ({ page }) => {
  await seed(page)
  const card = cards(page).first()
  await play(card, 0)
  await changePlayback(page, card, 'seek', 79)
  await changePlayback(page, card, 'pause', 79)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await play(card, 0)
  await changePlayback(page, card, 'seek', 26)

  // Hold the next play request. The real player can already be audible
  // before its first PLAYING notification arrives in the editor.
  await page.addInitScript(() => {
    if (location.protocol !== 'folio-player:') return
    window.addEventListener('message', event => {
      if (event.source === parent && event.data?.type === 'folio-youtube-resume') {
        event.stopImmediatePropagation()
        document.body.dataset.resumeRequested = 'true'
      }
    })
  })
  const dialog = await openMedia(page)
  await dialog.getByRole('button', { name: 'Retomar na nota: Aula', exact: true }).click()
  await expect(playerBody(card)).toHaveAttribute('data-resume-requested', 'true')
  await expect(page.locator('.floating-youtube')).toHaveCount(0)
  await expect(page.locator('iframe.youtube-player')).toHaveCount(1)
  await playerBody(card).evaluate(() => window.simulatedPlayer!.playVideo())
  await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
  await expect(playerBody(card)).toHaveAttribute('data-seconds', '79')
  await page.getByRole('tab', { name: 'ArcoVerde' }).click()
  await expectPaused(card, 26)
})

async function twoYoutubeNotes(page: Page) {
  await seed(page)
  const card = cards(page).first()
  await play(card, 0)
  await changePlayback(page, card, 'seek', 6)
  await playerBody(card).evaluate(() => {
    window.simulatedPlayer!.setVolume(35)
    window.simulatedPlayer!.mute()
  })
  await changePlayback(page, card, 'pause', 6)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await play(card, 0)
  await changePlayback(page, card, 'seek', 47)
  return card
}

test('a retomada entre dois cartões idênticos para o áudio anterior durante a espera e preserva o som de cada nota', async ({ page }) => {
  await page.evaluate(() => window.desktop.create('page', null, 'Resumo'))
  const card = await twoYoutubeNotes(page)
  await openTreeNoteInNewTab(page, 'Resumo')
  for (const seconds of [6, 47]) {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    await page.route('https://www.youtube.com/iframe_api', async route => {
      await gate
      await route.fulfill({ contentType: 'application/javascript', body: fakeSdk })
    }, { times: 1 })
    const dialog = await openMedia(page)
    try {
      await dialog.getByRole('button', { name: 'Retomar na nota: Aula' }).click()
      await expect(player(card)).toHaveCount(1)
      await expect(page.locator('.floating-youtube')).toHaveCount(0)
      await openMedia(page)
      await expect(dialog).toContainText('Carregando…')
      await expect(dialog.getByRole('button', { name: /^Em reprodução/ })).toHaveCount(0)
      await expect(dialog.getByRole('button', { name: 'Pausar todas' })).toBeEnabled()
      await expect(dialog.getByRole('button', { name: 'Retomar todas' })).toBeDisabled()
    } finally {
      release()
    }
    await expect(dialog).toContainText('Em reprodução')
    await expect(playerBody(card)).toHaveAttribute('data-seconds', String(seconds))
    const audio = await playerBody(card).evaluate(() => {
      const player = window.simulatedPlayer!
      return [player.isMuted(), player.getVolume()]
    })
    expect(audio).toEqual(seconds === 6 ? [true, 35] : [false, 100])
    const active = dialog.locator('.open-media-row[data-playing=true]')
    if (seconds === 6) await expect(active).toContainText('Som desativado no YouTube')
    else await expect(active).not.toContainText('Som desativado no YouTube')
    await page.keyboard.press('Escape')
    await page.getByRole('tab', { name: 'Resumo' }).click()
    await expect(page.locator('.floating-youtube')).toHaveCount(1)
  }
})

test('se o SDK não responde, tentar novamente no cartão descarta a espera anterior', async ({ page }) => {
  const card = await twoYoutubeNotes(page)
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('https://www.youtube.com/iframe_api', async route => {
    await gate
    await route.abort()
  }, { times: 1 })
  try {
    const dialog = await openMedia(page)
    await dialog.getByRole('button', { name: 'Retomar na nota: Aula' }).click()
    const retry = card.getByRole('button', { name: 'Tentar novamente' })
    await expect(retry).toBeVisible({ timeout: 16000 })
    await expect(page.locator('.floating-youtube')).toHaveCount(0)
    await retry.click()
    await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
    await expect(playerBody(card)).toHaveAttribute('data-seconds', '6')
    await expect(retry).toHaveCount(0)
    await expect(page.locator('iframe.youtube-player')).toHaveCount(1)
  } finally {
    release()
  }
})

test('bloqueio do YouTube oferece nova tentativa só na nota escolhida, sem perder posição ou reativar som', async ({ page }) => {
  const card = await twoYoutubeNotes(page)
  await page.route('https://www.youtube.com/iframe_api', route => route.fulfill({
    contentType: 'application/javascript',
    body: fakeSdk.replace('playVideo() { this.change(1) }', 'playVideo() { this.events.onAutoplayBlocked({ target: this }) }'),
  }), { times: 1 })
  const dialog = await openMedia(page)
  await dialog.getByRole('button', { name: 'Retomar na nota: Aula' }).click()
  await expect(card.getByRole('button', { name: 'Tentar novamente' })).toBeVisible()
  await openMedia(page)
  await expect(dialog).toContainText('O YouTube bloqueou a reprodução automática.')
  await expect(dialog.getByRole('button', { name: 'Retomar todas' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Tentar novamente Aula' }).click()
  await expect(playerBody(card)).toHaveAttribute('data-playback', '1')
  await expect(playerBody(card)).toHaveAttribute('data-seconds', '6')
  await expect(dialog).toContainText('Em reprodução · Som desativado no YouTube')
  await expect(dialog.getByRole('button', { name: /Tentar novamente/ })).toHaveCount(0)
  await expect(page.locator('iframe.youtube-player')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'ArcoVerde' }).click()
  await expectPaused(card, 47)
})

test('Mídias abertas conta o YouTube flutuante uma vez, pausa e recolhe sem perder o ponto assistido', async ({ page }) => {
  const { id } = await seed(page)
  const card = cards(page).first()
  await play(card, 0)
  await changePlayback(page, card, 'seek', 79)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  const floating = page.locator('.floating-youtube')
  await expect(playerBody(floating)).toHaveAttribute('data-seconds', '79')
  const dialog = await openMedia(page)
  await expect(dialog.getByRole('button', { name: /^Todas/ })).toContainText('1')
  await expect(dialog.getByRole('button', { name: /^YouTube/ })).toContainText('1')
  await expect(dialog.getByRole('button', { name: /^Ir para Aula/ })).toHaveCount(1)
  await expect(dialog).toContainText(/flutuante/i)
  await dialog.getByRole('button', { name: /^Pausar Aula/ }).click()
  await expect(playerBody(floating)).toHaveAttribute('data-playback', '2')
  await expect(playerBody(floating)).toHaveAttribute('data-seconds', '79')
  await expect(dialog).toContainText('Pausado · flutuante')
  await expect(dialog.getByRole('button', { name: 'Retomar na nota: Aula' })).toHaveCount(0)
  await dialog.getByRole('button', { name: /^Retomar Aula/ }).click()
  await expect(playerBody(floating)).toHaveAttribute('data-playback', '1')
  await expect(playerBody(floating)).toHaveAttribute('data-seconds', '79')
  await dialog.getByRole('button', { name: 'Pausar todas' }).click()
  await expect(playerBody(floating)).toHaveAttribute('data-playback', '2')
  await dialog.getByRole('button', { name: 'Retomar todas' }).click()
  await expect(playerBody(floating)).toHaveAttribute('data-playback', '1')
  await expect(playerBody(floating)).toHaveAttribute('data-seconds', '79')
  await dialog.getByRole('button', { name: /^Fechar Aula/ }).click()
  await expect(floating).toHaveCount(0)
  await expect.poll(() => page.evaluate(async id => (await window.desktop.preferences()).expandedYoutubeCards[id], id))
    .toBeUndefined()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: /Artigo 5º$/ }).click()
  await expect(player(card)).toHaveCount(0)
  await play(card, 79)
})

test('pausar no flutuante conserva o ponto ao substituir outra nota e depois a própria origem', async ({ page }) => {
  await page.evaluate(() => window.desktop.create('page', null, 'Resumo'))
  await seed(page)
  const card = cards(page).first()
  await play(card, 0)
  await changePlayback(page, card, 'seek', 64)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  const floating = page.locator('.floating-youtube')
  await changePlayback(page, floating, 'pause', 64)

  // Replace the other tab while the paused player's own tab is still open.
  await treeRow(page, 'Resumo').click()
  await expect(page.getByRole('tab', { name: 'Resumo', selected: true })).toBeVisible()
  await expectPaused(floating, 64)
  await floating.getByRole('button', { name: 'Ir à nota' }).click()
  await expectPaused(card, 64)
  await expect(floating).toHaveCount(0)

  // Replacing the origin releases its player. Returning restores it paused.
  await treeRow(page, 'ArcoVerde').click()
  await expect(page.getByRole('tab', { name: 'ArcoVerde', selected: true })).toBeVisible()
  await expect(page.locator('iframe.youtube-player, .floating-youtube')).toHaveCount(0)
  await treeRow(page, 'Artigo 5º').click()
  await expectPaused(card, 64)
  await expect(page.locator('iframe.youtube-player')).toHaveCount(1)
})
