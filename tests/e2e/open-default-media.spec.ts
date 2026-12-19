import { raster } from '../synthetic/images'
import { mediaPath } from '../synthetic/paths'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, readFile, readdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { expect, test } from './electronFixture'

test('abre mídia no aplicativo padrão só pelo menu e mantém o player da nota disponível', async ({ app, page, dataDir }) => {
  const gif = raster('gif')
  const video = mediaPath('playback/video.mp4')
  const filename = '73913793-ba02-41dd-aa6e-24b009c9163c.mp4'
  await copyFile(video, join(dataDir, 'assets', filename))
  const initialAssets = (await readdir(join(dataDir, 'assets'))).sort()
  let requests = 0
  const server = createServer((_req, res) => {
    requests++
    res.writeHead(200, { 'Content-Type': 'image/gif', 'Content-Length': gif.length }).end(gif)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/quadro.gif'
    const note = await page.evaluate(async ({ url, filename }) => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      const markdown = ['![Figura](' + url + ')', '<figure data-notarium="media"><a href="../assets/' +
        filename + '">Aula.mp4</a></figure>'].join('\n\n')
      await api.savePage(id, markdown, (await api.readPage(id)).revision)
      return { id, markdown: (await api.readPage(id)).markdown }
    }, { url, filename })
    const opened = await app.evaluateHandle(({ shell }) => {
      const paths: string[] = []
      shell.openPath = async path => { paths.push(path); return '' }
      return paths
    })
    await page.reload()
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    const card = editor.locator('.media-file')
    const inNote = card.getByRole('button', { name: /^Reproduzir vídeo/ })
    const external = page.getByRole('button', { name: 'Abrir no aplicativo padrão', exact: true })
    await inNote.click()
    const player = card.locator('video')
    await expect.poll(() => player.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(.05)
    // The clip must still decode audio while the desktop receives no stream.
    await expect.poll(() => player.evaluate(el =>
      (el as HTMLVideoElement & { webkitAudioDecodedByteCount: number }).webkitAudioDecodedByteCount)).toBeGreaterThan(0)
    expect(await app.evaluate(({ app }) => app.commandLine.hasSwitch('disable-audio-output')
      && app.commandLine.hasSwitch('mute-audio'))).toBe(true)
    if (process.platform === 'linux') {
      // The Pulse client is Chromium's audio utility, not necessarily the main
      // process. The desktop instance may legitimately be playing.
      const result = spawnSync('pactl', ['-f', 'json', 'list', 'sink-inputs'], { encoding: 'utf8', timeout: 3000 })
      if (result.status === 0) {
        const pids = await app.evaluate(({ app }) => app.getAppMetrics().map(metric => metric.pid))
        const streams: { properties: Record<string, string> }[] = JSON.parse(result.stdout)
        const playing = streams.map(stream => Number(stream.properties['application.process.id']))
        expect(playing.filter(pid => pids.includes(pid))).toEqual([])
      }
    }
    await player.click({ button: 'right' })
    await expect(external).toHaveAttribute('title', 'Abrir este arquivo no aplicativo padrão do sistema')
    await external.click()
    await expect.poll(() => opened.jsonValue()).toHaveLength(1)
    expect(await readFile((await opened.jsonValue())[0])).toEqual(await readFile(video))
    expect(await player.evaluate((el: HTMLVideoElement) => el.paused)).toBe(false)
    expect(requests).toBe(0)
    await editor.locator('.animation-card').click({ button: 'right' })
    await expect(external).toHaveAttribute('title', 'Abrir este arquivo no aplicativo padrão do sistema')
    await external.click()
    await expect.poll(() => opened.jsonValue()).toHaveLength(2)
    const cached = (await opened.jsonValue())[1]
    expect(cached).toMatch(/\.gif$/i)
    expect(await readFile(cached)).toEqual(gif)
    expect(requests).toBe(1)
    expect((await readdir(join(dataDir, 'assets'))).sort()).toEqual(initialAssets)
    expect(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, note.id)).toBe(note.markdown)
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    const settings = page.getByRole('dialog', { name: 'Preferências' })
    const pref = settings.getByRole('checkbox', { name: /Abrir no aplicativo padrão/ })
    await expect(pref).toBeChecked()
    await pref.uncheck()
    await settings.getByRole('button', { name: 'Salvar', exact: true }).click()
    await page.reload()
    await card.locator('strong').click({ button: 'right' })
    await expect(page.getByRole('button', { name: 'Selecionar mídia', exact: true })).toBeVisible()
    await expect(external).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(inNote).toBeVisible()
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
