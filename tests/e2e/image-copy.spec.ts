import { raster } from '../synthetic/images'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

// 96 × 32, opaque red on the left and half-transparent green on the right.
const png = raster('alphaPng').toString('base64')
const webp = raster('alphaWebp').toString('base64')

async function openImage(page: Page, encoded: string, ext: string) {
  await page.evaluate(async ({ encoded, ext }) => {
    const api = window.desktop
    const { src } = await api.importImage({
      kind: 'bytes', bytes: Uint8Array.from(atob(encoded), c => c.charCodeAt(0)), name: 'Esboço.' + ext,
    })
    const id = (await api.preferences()).lastPageId!
    const html = '<p><a href="https://example.org/arte"><img src="' + src + '" alt="Esboço" width="48"></a></p>\n\nDestino'
    await api.savePage(id, html, (await api.readPage(id)).revision)
  }, { encoded, ext })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const image = editor.getByRole('img', { name: 'Esboço' })
  await image.click()
  return { editor, image }
}

async function clipboardBitmap(app: ElectronApplication) {
  return app.evaluate(async ({ clipboard, nativeImage }) => {
    const item = (await clipboard.read()).find(entry => entry.types.includes('image/png'))
    if (!item) return null
    const blob = await item.getType('image/png')
    if (!(blob instanceof Blob)) return null
    const image = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()))
    return { ...image.getSize(), pixels: image.toBitmap().toString('base64') }
  })
}

test('Ctrl+C copia os pixels originais e cola novamente na nota com o link e o tamanho exibido', async ({ page, app, dataDir }) => {
  const { editor, image } = await openImage(page, png, 'png')
  await expect(image).toHaveAttribute('width', '48')
  const src = await image.getAttribute('src')
  const originals = await readdir(join(dataDir, 'assets'))
  await page.keyboard.press('Control+c')
  const expected = await app.evaluate(({ nativeImage }, png) =>
    nativeImage.createFromBuffer(Buffer.from(png, 'base64')).toBitmap().toString('base64'), png)
  await expect.poll(() => clipboardBitmap(app)).toEqual({ width: 96, height: 32, pixels: expected })
  await editor.getByText('Destino').click()
  await editor.press('End')
  await editor.press('Control+v')
  const copies = editor.getByRole('link', { name: 'Esboço' })
  await expect(copies).toHaveCount(2)
  await expect(copies.last()).toHaveAttribute('href', 'https://example.org/arte')
  const pasted = copies.last().getByRole('img', { name: 'Esboço' })
  await expect(pasted).toHaveAttribute('src', src!)
  await expect(pasted).toHaveAttribute('width', '48')
  expect(await readdir(join(dataDir, 'assets'))).toEqual(originals)
})

test('Ctrl+X oferece os pixels de um WebP com transparência e permite desfazer o recorte', async ({ page, app }) => {
  const { editor, image } = await openImage(page, webp, 'webp')
  await page.keyboard.press('Control+x')
  await expect(image).toHaveCount(0)
  await expect.poll(() => clipboardBitmap(app)).toMatchObject({ width: 12, height: 8 })
  const bitmap = (await clipboardBitmap(app))!
  expect(Buffer.from(bitmap.pixels, 'base64')[3]).toBe(128)
  await editor.press('Control+z')
  await expect(image).toHaveCount(1)
})

test('Ctrl+C rasteriza um SVG pelo viewBox, incluindo rótulos HTML de diagramas e transparência', async ({ page, app }) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 16">' +
    '<foreignObject width="12" height="16"><div xmlns="http://www.w3.org/1999/xhtml" ' +
    'style="height:16px;background:#ff0000">A</div></foreignObject></svg>'
  await openImage(page, Buffer.from(svg).toString('base64'), 'svg')
  await page.keyboard.press('Control+c')
  await expect.poll(() => clipboardBitmap(app)).toMatchObject({ width: 24, height: 16 })
  const pixels = Buffer.from((await clipboardBitmap(app))!.pixels, 'base64')
  expect(pixels[(14 * 24 + 10) * 4 + 3]).toBe(255)
  expect(pixels[(14 * 24 + 22) * 4 + 3]).toBe(0)
})
