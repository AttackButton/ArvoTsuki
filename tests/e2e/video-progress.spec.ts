import { mediaPath } from '../synthetic/paths'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

type Clip = { x: number; y: number; width: number; height: number }

async function timeline(app: ElectronApplication, page: Page, clip: Clip) {
  const png = await page.screenshot({ clip, scale: 'css' })
  return app.evaluate(({ nativeImage }, data) => {
    const image = nativeImage.createFromBuffer(Buffer.from(data, 'base64'))
    const { width, height } = image.getSize()
    const pixels = image.toBitmap()
    const light = (x: number, y: number) => {
      const i = (y * width + x) * 4
      return Math.min(pixels[i], pixels[i + 1], pixels[i + 2])
    }
    // The bar moves vertically with zoom. Find the continuous white stripe
    // before the first seek point, ignoring the buttons and time above it.
    const xs = Array.from({ length: width }, (_, x) => x)
    const sample = xs.slice(Math.round(width * .09), Math.round(width * .17))
    const rows = Array.from({ length: height }, (_, y) => y)
      .filter(y => sample.every(x => light(x, y) > 225))
    if (!rows.length) throw Error('A linha branca ainda não apareceu.')
    const top = rows[0], bottom = rows.at(-1)!
    const y = Math.floor((top + bottom) / 2)
    const start = xs.findIndex(x => light(x, y) > 225)
    const end = xs.findLastIndex(x => light(x, y) > 225) + 1
    // Only the round thumb extends both above and below the bar.
    const thumb = xs.filter(x => light(x, top - 1) > 225 && light(x, bottom + 1) > 225)
    const center = thumb.length ? (thumb[0] + thumb.at(-1)! + 1) / 2 : null
    return { start, end, y, center, ahead: light(end + 16, y) }
  }, png.toString('base64'))
}

test('a linha branca do MKV termina no centro do marcador em diferentes níveis de zoom da nota', async ({ app, page }) => {
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.evaluate(async file => {
    const api = window.desktop
    const { src } = await api.importMedia(file)
    const id = (await api.preferences()).lastPageId!
    const clip = '<figure data-notarium="media"><a href="' + src + '">Aula</a></figure>'
    await api.savePage(id, clip, (await api.readPage(id)).revision)
  }, mediaPath('playback/video.mkv'))
  await page.reload()
  const card = page.locator('figure.media-file')
  await card.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const video = card.locator('video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) =>
    v.buffered.length && v.buffered.end(0) / v.duration)).toBeGreaterThan(.99)

  for (const zoom of [.7, 1, 1.2, 1.5]) await test.step('Zoom ' + zoom * 100 + '%', async () => {
    await video.evaluate((v, z) => v.closest<HTMLElement>('.paper')!.style.setProperty('--page-zoom', String(z)), zoom)
    await video.scrollIntoViewIfNeeded()
    const box = (await video.boundingBox())!
    const clip = { x: Math.round(box.x), y: Math.round(box.y + box.height) - 45, width: Math.round(box.width), height: 45 }
    for (const ratio of [.25, .75]) {
      await page.mouse.move(0, 0)
      await video.evaluate((v: HTMLVideoElement, fraction) => { v.currentTime = v.duration * fraction }, ratio)
      await expect(video).toHaveJSProperty('seeking', false)
      const position = await video.evaluate((v: HTMLVideoElement) => v.currentTime / v.duration)
      expect(position).toBeCloseTo(ratio, 3)
      // If the fading thumb still covers the tip, repeat both measurements.
      await expect(async () => {
        await page.mouse.move(0, 0)
        const hidden = await timeline(app, page, clip)
        const { start, end, y } = hidden
        expect(hidden.center).toBeNull()
        expect(Math.abs((end - start) / (clip.width - 2 * start) - position)).toBeLessThan(.02)
        expect(hidden.ahead).toBeLessThan(140)
        await page.mouse.move(clip.x + end, clip.y + y)
        await expect(async () => {
          const shown = await timeline(app, page, clip)
          expect(shown.center).not.toBeNull()
          expect(Math.abs(shown.center! - end)).toBeLessThanOrEqual(2)
          expect(shown.ahead).toBeLessThan(140)
        }).toPass({ timeout: 900 })
      }).toPass({ timeout: 4000 })
    }
  })
})
