import { readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const vector = '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Planta" width="24" height="12" viewBox="0 0 24 12"><rect width="12" height="12" fill="#fc0000"/></svg>'
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function atEnd(page: Page) {
  await editor(page).press('Control+End')
  await editor(page).press('Enter')
}

async function savedMarkdown(page: Page) {
  return page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })
}

test('inserir um SVG conserva o original ao salvar e entrega pixels RGBA ao copiar', async ({ app, page, dataDir }) => {
  const original = join(dataDir, 'Desenho vetorial.svg')
  await writeFile(original, vector)
  const dialog = await app.evaluateHandle(({ dialog }, filePath) => {
    const info = { extensions: [] as string[] }
    const previous = dialog.showOpenDialog
    dialog.showOpenDialog = async (_win, options?: Electron.OpenDialogOptions) => {
      dialog.showOpenDialog = previous
      info.extensions = options?.filters?.flatMap(f => f.extensions) ?? []
      return { canceled: false, filePaths: [filePath] }
    }
    return info
  }, original)
  await atEnd(page)
  await page.getByRole('button', { name: 'Inserir imagem', exact: true }).click()
  const image = editor(page).getByRole('img', { name: 'Desenho vetorial' })
  await expect(image).toHaveAttribute('src', /^folio-asset:\/\/local\/[a-f\d-]+\.svg$/)
  expect((await dialog.jsonValue()).extensions).toContain('svg')
  const filename = basename((await image.getAttribute('src'))!)
  expect(await readFile(join(dataDir, 'assets', filename), 'utf8')).toBe(vector)
  const navigation = await app.evaluate(async ({ BrowserWindow }, name) => {
    const isolated = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
    try {
      await isolated.loadURL('folio-asset://local/' + name)
      return 'carregado'
    } catch (error) {
      return (error as { code?: string }).code
    } finally { isolated.destroy() }
  }, filename)
  expect(navigation).toBe('ERR_BLOCKED_BY_CLIENT')
  await unlink(original)
  await editor(page).press('Control+s')
  await expect.poll(() => savedMarkdown(page)).toContain('../assets/' + filename)
  await page.reload()
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(24)
  await image.click()
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(async ({ clipboard, nativeImage }) => {
    const [item] = await clipboard.read()
    if (!item?.types.includes('image/png')) return null
    const png = await item.getType('image/png')
    const bitmap = nativeImage.createFromBuffer(Buffer.from(await png.arrayBuffer()))
    const pixels = bitmap.toBitmap()
    return { size: bitmap.getSize(), opaque: pixels[3], transparent: pixels[23 * 4 + 3] }
  })).toEqual({ size: { width: 24, height: 12 }, opaque: 255, transparent: 0 })
  await atEnd(page)
  await editor(page).press('Control+v')
  await expect(image).toHaveCount(2)
  expect((await readdir(join(dataDir, 'assets'))).filter(name => name.endsWith('.svg'))).toEqual([filename])

  const output = join(dataDir, 'exportado.svg')
  await app.evaluate(({ dialog }, path) => {
    const previous = dialog.showSaveDialog
    dialog.showSaveDialog = async () => {
      dialog.showSaveDialog = previous
      return { canceled: false, filePath: path }
    }
  }, output)
  await image.first().click({ button: 'right' })
  await page.getByRole('button', { name: 'Salvar imagem como…' }).click()
  await expect(async () => expect(await readFile(output, 'utf8')).toBe(vector)).toPass()
})

test('uma conversa colada mantém um diagrama SVG em linha, sua fonte, legenda e texto ao redor', async ({ app, page, dataDir }) => {
  const url = 'https://example.org/planta'
  const html = '<article><p>Primeiro trecho</p><figure><a href="' + url + '">' + vector +
    '</a><figcaption>Vista superior</figcaption></figure><p>Último trecho</p></article>'
  await atEnd(page)
  await app.evaluate(({ clipboard, ClipboardItem }, html) =>
    clipboard.write([new ClipboardItem({ 'text/html': html, 'text/plain': 'Primeiro trecho\nVista superior\nÚltimo trecho' })]), html)
  await editor(page).press('Control+v')
  const link = editor(page).locator('a[href="' + url + '"]')
  const image = link.locator('img[src]')
  await expect(image).toHaveAttribute('src', /^folio-asset:\/\/local\/[a-f\d-]+\.svg$/)
  await expect(editor(page)).toContainText(/Primeiro trecho.*Vista superior.*Último trecho/s)
  await editor(page).press('Control+s')
  await expect.poll(() => savedMarkdown(page)).toContain('.svg')
  await page.reload()
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(24)
  const files = await readdir(join(dataDir, 'assets'))
  expect(files.filter(name => name.endsWith('.svg'))).toHaveLength(1)
})

test('colar o SVG copiado pelo navegador mantém o vetor quando também existe um rótulo de texto', async ({ app, page }) => {
  await atEnd(page)
  await app.evaluate(({ session }) => {
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'clipboard-sanitized-write')
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'clipboard-sanitized-write'))
  })
  try {
    await page.evaluate(async svg => navigator.clipboard.write([new ClipboardItem({
      'image/svg+xml': new Blob([svg], { type: 'image/svg+xml' }),
      'text/plain': new Blob(['Planta'], { type: 'text/plain' }),
    })]), vector)
  } finally {
    await app.evaluate(({ session }) => {
      session.defaultSession.setPermissionCheckHandler(() => false)
      session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    })
  }
  await editor(page).press('Control+v')
  const image = editor(page).locator('img[src$=".svg"]')
  await expect.poll(() => image.count()).toBe(1)
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(24)
})

test('uma URL de SVG se torna um anexo local e continua visível após desligar a origem', async ({ app, page }) => {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'image/svg+xml' })
    response.end(vector)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/mapa.svg'
  const image = editor(page).getByRole('img', { name: 'mapa' })
  try {
    await atEnd(page)
    await app.evaluate(({ clipboard }, url) => clipboard.writeText(url), url)
    await editor(page).press('Control+v')
    await expect(image).toHaveAttribute('src', /^folio-asset:\/\/local\/[a-f\d-]+\.svg$/)
    await editor(page).press('Control+s')
    await expect.poll(() => savedMarkdown(page)).toContain('.svg')
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
  await page.reload()
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(24)
})
