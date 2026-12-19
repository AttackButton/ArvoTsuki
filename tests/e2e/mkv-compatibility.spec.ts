import { mediaPath } from '../synthetic/paths'
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { resolve } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Locator } from '@playwright/test'
import { expect, test } from './studyFixture'

// MPEG-4 Part 2 video + AAC. The Chromium engine in Electron 45 accepted
// the AAC and advanced playback with videoWidth=0 and no media error.
const fixture = () => mediaPath('playback/legacy-video.mkv')
const hasFFmpeg = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0

async function expectPlayback(card: Locator) {
  const player = card.locator('video')
  await expect.poll(() => player.evaluate(el => (el as HTMLVideoElement).getVideoPlaybackQuality().totalVideoFrames)).toBeGreaterThan(1)
  await expect.poll(() => player.evaluate(el => (el as HTMLVideoElement & { webkitAudioDecodedByteCount: number }).webkitAudioDecodedByteCount)).toBeGreaterThan(0)
  expect(await player.evaluate(el => (el as HTMLVideoElement).videoWidth)).toBe(64)
  expect(await player.evaluate(el => (el as HTMLVideoElement).loop)).toBe(true)
  const playback = await player.getAttribute('src')
  expect(playback).toMatch(/^folio-media:\/\/(compatible|local|web)\//)
  await player.evaluate(el => { (el as HTMLVideoElement).currentTime = 1 })
  await expect.poll(() => player.evaluate(el => (el as HTMLVideoElement).currentTime)).toBeGreaterThan(1.05)
}

test('um MKV com vídeo MPEG-4 Part 2 exibe miniatura e reproduz os quadros preservando o original', async ({ app, page, dataDir }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.fill('')
  await app.evaluate(({ clipboard }, file) => clipboard.writeText(file), fixture())
  await editor.press('Control+v')
  const card = editor.locator('figure.media-file')
  if (hasFFmpeg) {
    const thumbnail = card.locator('.media-video-thumbnail canvas, .media-video-thumbnail img')
    await expect(thumbnail).toBeVisible()
    expect(await thumbnail.evaluate(el => el instanceof HTMLImageElement ? el.naturalWidth : (el as HTMLCanvasElement).width)).toBeGreaterThan(0)
  }
  await card.getByRole('button', { name: /^Reproduzir/ }).click()
  if (hasFFmpeg) await expectPlayback(card)
  else {
    await expect.poll(() => card.evaluate(el => el.querySelector('video')!.videoWidth || el.textContent?.includes('Instale o FFmpeg'))).toBeTruthy()
  }
  await editor.press('Control+s')
  const saved = () => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })
  await expect.poll(saved).toContain('.mkv')
  const markdown = await saved()
  expect(markdown).not.toContain('compatible')
  expect(await readFile(resolve(dataDir, 'assets', markdown.match(/href="\.\.\/assets\/([\w-]+\.mkv)"/)![1]))).toEqual(await readFile(fixture()))
})

test('um MKV H.264 High 10 exibe a imagem no player e toca o áudio', async ({ app, page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.fill('')
  const movie = mediaPath('playback/high10.mkv')
  await app.evaluate(({ clipboard }, path) => clipboard.writeText(path), movie)
  await editor.press('Control+v')
  const card = editor.locator('figure.media-file')
  await card.getByRole('button', { name: /^Reproduzir/ }).click()
  const video = card.locator('video')
  await expect.poll(() => video.evaluate(el =>
    (el as HTMLVideoElement & { webkitAudioDecodedByteCount: number }).webkitAudioDecodedByteCount)).toBeGreaterThan(0)
  await expect.poll(async () => {
    const box = await video.boundingBox()
    if (!box) return false
    // The synthetic clip is red. Time and reported frame counts alone can advance on a black surface.
    const png = await page.screenshot({ clip: { x: box.x + box.width / 2, y: box.y + box.height / 3, width: 1, height: 1 } })
    return app.evaluate(({ nativeImage }, data) => {
      const [blue, green, red] = nativeImage.createFromBuffer(Buffer.from(data, 'base64')).toBitmap()
      return red > 160 && green < 90 && blue < 110
    }, png.toString('base64'))
  }).toBe(true)
})

test('reproduz também o MKV remoto após o clique, conservando seu endereço', async ({ app, page }) => {
  test.skip(!hasFFmpeg, 'Este teste de conversão remota usa o FFmpeg local.')
  const bytes = await readFile(fixture())
  let requests = 0
  const server = createServer((req, res) => {
    requests++
    if (req.url === '/aula.mkv') { res.writeHead(302, { Location: '/original' }).end(); return }
    res.writeHead(200, { 'Content-Type': 'video/x-matroska', 'Content-Length': bytes.length }).end(bytes)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/aula.mkv'
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await editor.fill('')
    await app.evaluate(({ clipboard }, url) => clipboard.writeText(url), url)
    await editor.press('Control+v')
    const card = editor.locator('figure.media-file')
    const play = card.getByRole('button', { name: /^Reproduzir/ })
    await expect(play).toBeVisible()
    expect(requests).toBe(0)
    await play.click()
    await expectPlayback(card)
    await card.getByRole('button', { name: /^Recolher/ }).click()
    await editor.press('Control+s')
    await expect.poll(() => page.evaluate(async () => {
      const api = window.desktop
      return (await api.readPage((await api.preferences()).lastPageId!)).markdown
    })).toContain(url)
  } finally { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())) }
})
