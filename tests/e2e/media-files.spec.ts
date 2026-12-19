import { mediaPath } from '../synthetic/paths'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { avMime } from '../../src/shared/av-media'
import { expect, test } from './studyFixture'

// Short synthetic clips. MP4 and MKV contain H.264/AAC, WebM contains VP9/Opus.
const samples = ['video.mp4', 'video.mkv', 'video.webm', 'audio.mp3', 'audio.m4a']
const editorOf = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function saved(page: Page) {
  return page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })
}

async function play(card: Locator, kind: 'video' | 'audio') {
  await card.getByRole('button', { name: /^Reproduzir/ }).click()
  const player = card.locator(kind)
  await expect(player).toBeVisible()
  await expect.poll(() => player.evaluate(el => (el as HTMLMediaElement).currentTime)).toBeGreaterThan(0.05)
  expect(await player.evaluate(el => (el as HTMLMediaElement).duration)).toBeGreaterThan(2)
  if (kind === 'video') expect(await player.evaluate(el => (el as HTMLVideoElement).videoWidth)).toBe(64)
  await player.evaluate(el => { (el as HTMLMediaElement).currentTime = 1.6 })
  await expect.poll(() => player.evaluate(el => (el as HTMLMediaElement).currentTime)).toBeGreaterThan(1.63)
}

test('marca um trecho pelo botão direito e reproduz o áudio local pelo menu de marcadores no modo arquivo', async ({ page }) => {
  await page.evaluate(async file => {
    const api = window.desktop
    const ref = await api.importMedia(file)
    const id = (await api.preferences()).lastPageId!
    const figure = '<figure data-notarium="media" data-playback-mode="file"><a href="' + ref.src + '">' + ref.name + '</a></figure>'
    await api.savePage(id, figure, (await api.readPage(id)).revision)
    await api.attachmentDocument(ref, { type: 'position', position: 0.3 })
  }, mediaPath('playback/audio.mp3'))
  await page.reload()
  const card = editorOf(page).locator('figure.media-file')
  const original = await saved(page)
  await card.locator('strong').click({ button: 'right' })
  await page.getByText('Marcar este instante (0:00)', { exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Marcar este instante' })
  await form.getByLabel('Instante', { exact: true }).fill('0:01')
  await form.getByLabel('Título (opcional)').fill('Segundo trecho')
  await form.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(form).toHaveCount(0)
  await expect(card.locator('audio')).toHaveCount(0)
  await page.reload()
  await card.getByRole('button', { name: 'Marcadores de tempo' }).click()
  await page.getByText('Marcadores desta mídia', { exact: true }).click()
  const list = page.getByRole('dialog', { name: 'Marcadores desta mídia' })
  // The short fixture loops. Capture its first playing event independently of polling delays.
  await card.evaluate(element => {
    element.addEventListener('playing', event => {
      const audio = event.target as HTMLAudioElement
      element.setAttribute('data-playing-at', String(audio.currentTime))
      audio.pause()
    }, { capture: true, once: true })
  })
  await list.getByRole('button', { name: /0:01.*Segundo trecho/ }).click()
  await expect(list).toHaveCount(0)
  await expect(card.locator('audio')).toBeVisible()
  await expect(card).toHaveAttribute('data-playing-at', /\d/)
  const started = Number(await card.getAttribute('data-playing-at'))
  expect(started).toBeGreaterThanOrEqual(0.99)
  expect(started).toBeLessThan(1.5)
  await card.getByRole('button', { name: /^Recolher áudio/ }).click()
  await expect(card.locator('audio')).toHaveCount(0)
  expect(await saved(page)).toBe(original)
})

test('cola áudio e vídeo juntos, preserva os originais e reproduz cada anexo após reabrir', async ({ app, page, dataDir }) => {
  const editor = editorOf(page)
  await editor.fill('')
  const files = await Promise.all(samples.map(async name => ({
    name, mime: avMime[name.split('.')[1] as keyof typeof avMime], data: (await readFile(mediaPath('playback/' + name))).toString('base64'),
  })))
  await editor.evaluate((el, files) => {
    const data = new DataTransfer()
    for (const file of files) {
      const bytes = Uint8Array.from(atob(file.data), s => s.charCodeAt(0))
      data.items.add(new File([bytes], file.name, { type: file.mime }))
    }
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
  }, files)
  const cards = editor.locator('figure.media-file')
  await expect(cards.locator('strong')).toHaveText(samples)
  await expect(editor.locator('audio,video')).toHaveCount(0)
  await editor.press('Control+z')
  await expect(cards).toHaveCount(0)
  await editor.press('Control+y')
  await editor.press('Control+s')
  await expect.poll(() => saved(page)).toContain('audio.m4a')
  const original = await saved(page)
  const assets = [...original.matchAll(/href="\.\.\/assets\/([^"]+)"/g)].map(match => match[1])
  expect(assets).toHaveLength(samples.length)
  for (const [index, asset] of assets.entries()) {
    expect(await readFile(join(dataDir, 'assets', asset))).toEqual(Buffer.from(files[index].data, 'base64'))
  }
  await page.reload()
  for (const [index, name] of samples.entries()) {
    const card = cards.nth(index)
    await play(card, name.startsWith('video') ? 'video' : 'audio')
    await card.getByRole('button', { name: /^Recolher/ }).click()
  }
  const output = join(dataDir, 'Cópia.mkv')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, output)
  await cards.nth(1).getByRole('button', { name: /^Salvar arquivo/ }).click()
  await expect(async () => expect(await readFile(output)).toEqual(Buffer.from(files[1].data, 'base64'))).toPass()
  expect(await saved(page)).toBe(original)
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByLabel('Áudio e vídeo anexados').selectOption('auto')
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await page.reload()
  await expect.poll(() => cards.first().locator('video').evaluate(el => (el as HTMLMediaElement).currentTime)).toBeGreaterThan(0.05)
  await expect(cards.locator('audio,video')).toHaveCount(1)
})

for (const format of ['mkv', 'webm'] as const) test('link de ' + format.toUpperCase() + ' só acessa o site ao clicar, segue redirecionamento e pode ser guardado offline', async ({ app, page }) => {
  const bytes = await readFile(mediaPath('playback/video.' + format))
  const requests: { path: string; range?: string; cookie?: string; referer?: string }[] = []
  const server = createServer((req, res) => {
    const path = req.url!
    requests.push({ path, range: req.headers.range, cookie: req.headers.cookie, referer: req.headers.referer })
    if (path !== '/conteudo/7') {
      res.writeHead(302, { Location: '/conteudo/7', 'Set-Cookie': 'play=1' }).end()
      return
    }
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
    const start = range ? Number(range[1]) : 0
    const end = Math.min(Number(range?.[2] || bytes.length - 1), bytes.length - 1)
    res.writeHead(range ? 206 : 200, { 'Content-Type': avMime[format], 'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1, ...(range && { 'Content-Range': 'bytes ' + start + '-' + end + '/' + bytes.length }),
    }).end(bytes.subarray(start, end + 1))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/filme.' + format.toUpperCase() + '?v=1'
  const editor = editorOf(page)
  const card = editor.locator('figure.media-file')
  async function changeMode(mode: 'auto' | 'file') {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Preferências' })
    await dialog.getByLabel('Links diretos de áudio e vídeo').selectOption(mode)
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  }
  try {
    await editor.fill('')
    await app.evaluate(({ clipboard }, url) => clipboard.writeText(url), url)
    await editor.press('Control+v')
    await expect(card).toBeVisible()
    await editor.press('Control+s')
    await expect.poll(() => saved(page)).toContain(url)
    await page.reload()
    await expect(card.getByRole('button', { name: /^Reproduzir/ })).toBeVisible()
    expect(requests).toHaveLength(0)
    await play(card, 'video')
    expect(requests.some(req => req.path === '/conteudo/7' && req.range?.startsWith('bytes='))).toBe(true)
    expect(requests.every(req => !req.cookie && !req.referer)).toBe(true)

    await changeMode('file')
    await expect(card.locator('video')).toHaveCount(0)
    const count = requests.length
    await page.reload()
    await expect(card.getByRole('button', { name: /^Abrir link/ })).toBeVisible()
    expect(requests).toHaveLength(count)
    await changeMode('auto')
    await expect.poll(() => card.locator('video').evaluate(el => (el as HTMLVideoElement).currentTime)).toBeGreaterThan(0.05)
    await card.getByRole('button', { name: /^Guardar cópia na nota/ }).click()
    await expect(card.getByRole('button', { name: /^Salvar arquivo/ })).toBeVisible()
    await editor.press('Control+s')
    await expect.poll(() => saved(page)).toContain('data-source-url="' + url + '"')
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
  await page.reload()
  await play(card, 'video')
  await card.locator('strong').click({ button: 'right' })
  await page.getByRole('button', { name: 'Copiar link', exact: true }).click()
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(url)
})
