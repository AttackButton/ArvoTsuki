import { mediaPath } from '../synthetic/paths'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

async function preferences(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  return page.getByRole('dialog', { name: 'Preferências' })
}

test('miniaturas de vídeo mostram quadros pausados e só buscam links com a opção da web ativada', async ({ app, page }) => {
  const video = await readFile(mediaPath('playback/video.mp4'))
  let requests = 0
  const server = createServer((_req, res) => {
    requests++
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': video.length }).end(video)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/remoto.mp4'
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  try {
    await editor.fill('')
    const sources = ['video.webm', 'video.mkv', 'video.mp4'].map(name => mediaPath('playback/' + name))
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), [...sources, url].join('\n'))
    await editor.press('Control+v')
    const cards = editor.locator('figure.media-file')
    await expect(cards).toHaveCount(4)
    for (const index of [0, 1, 2]) {
      const card = cards.nth(index)
      await card.scrollIntoViewIfNeeded()
      const frame = card.locator('.media-video-thumbnail canvas')
      await expect(frame).toBeVisible()
      expect(await frame.evaluate((el: HTMLCanvasElement) => [el.width, el.height])).toEqual([64, 48])
    }
    await cards.last().scrollIntoViewIfNeeded()
    await expect(editor.locator('video, audio')).toHaveCount(0)
    await expect(cards.last().locator('.media-video-thumbnail')).toHaveCount(0)
    expect(requests).toBe(0)
    const dialog = await preferences(page)
    const local = dialog.getByLabel('Mostrar miniaturas de vídeos anexados')
    const web = dialog.getByLabel('Carregar miniaturas de vídeos por link')
    await expect(local).toBeChecked()
    await expect(web).not.toBeChecked()
    await local.uncheck()
    await web.check()
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(cards.first().locator('.media-video-thumbnail')).toHaveCount(0)
    const remotePreview = cards.last().getByRole('button', { name: /Miniatura de remoto/ })
    await cards.last().scrollIntoViewIfNeeded()
    await expect(remotePreview).toBeVisible()
    expect(requests).toBeGreaterThan(0)
    await remotePreview.click()
    const player = cards.last().locator('video')
    await expect.poll(() => player.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(0.05)
    await expect(remotePreview).toHaveCount(0)
    await cards.last().getByRole('button', { name: /^Recolher/ }).click()
    await expect(remotePreview).toBeVisible()
    await preferences(page)
    await dialog.getByLabel('Links diretos de áudio e vídeo').selectOption('file')
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(remotePreview).toHaveCount(0)
    const count = requests
    await page.reload()
    await expect(cards.last().getByRole('button', { name: /^Abrir link/ })).toBeVisible()
    await expect(editor.locator('.media-video-thumbnail')).toHaveCount(0)
    expect(requests).toBe(count)
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
