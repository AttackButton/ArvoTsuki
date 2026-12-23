import { raster } from '../synthetic/images'
import { mediaPath } from '../synthetic/paths'
import { once } from 'node:events'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { treeRow } from './tree'

const png = raster('png').toString('base64')
const localImage = /^folio-asset:\/\/local\/[a-f\d-]+\.png$/
const content = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function pasteText(app: ElectronApplication, page: Page, text: string) {
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), text)
  await content(page).press('Control+v')
}

async function expectAttached(image: Locator) {
  await expect(image).toHaveAttribute('src', localImage)
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(2)
}

async function settings(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  return page.getByRole('dialog', { name: 'Preferências' })
}

async function saveSettings(dialog: Locator) {
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

async function drop(page: Page, target: Locator, data: { files?: string[]; items: { mimeType: string; data: string }[] }) {
  await target.scrollIntoViewIfNeeded()
  const box = (await target.boundingBox())!
  const session = await page.context().newCDPSession(page)
  try {
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
      await session.send('Input.dispatchDragEvent', {
        type, x: box.x + 2, y: box.y + box.height / 2, data: { ...data, dragOperationsMask: 1 },
      })
    }
  } finally {
    await session.detach()
  }
}

async function savedText(page: Page) {
  return page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })
}

test.beforeEach(async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, '', (await api.readPage(id)).revision)
  })
  await page.reload()
  await expect(content(page).locator('p')).toHaveCount(1)
})

test('Ctrl+V cola os pixels de uma captura do clipboard, com desfazer e reabertura', async ({ page, app }) => {
  const editor = content(page)
  await editor.fill('')
  await app.evaluate(({ clipboard, ClipboardItem }, png) => {
    const bitmap = new Blob([Buffer.from(png, 'base64')], { type: 'image/png' })
    return clipboard.write([new ClipboardItem({ 'image/png': bitmap })])
  }, png)
  await editor.press('Control+v')
  const image = editor.locator('img[src]')
  await expectAttached(image)
  await editor.press('Control+z')
  await expect(image).toHaveCount(0)
  await editor.press('Control+y')
  await expectAttached(image)
  await editor.press('Control+s')
  await expect.poll(() => savedText(page)).toContain('../assets/')
  await page.reload()
  await expectAttached(image)
})

test('arquivos do desktop entram pela URI, caminho copiado e arraste, e sobrevivem à remoção do original', async ({ app, page, dataDir }) => {
  const file = join(dataDir, 'Figura local #1.png')
  const txt = join(dataDir, 'Legenda #1.txt')
  await Promise.all([writeFile(file, Buffer.from(png, 'base64')), writeFile(txt, 'Primeira linha\nSegunda linha')])
  const dialog = await settings(page)
  await dialog.getByLabel('Colar o endereço da web abaixo da imagem').check()
  await saveSettings(dialog)
  const editor = content(page)
  await editor.fill('Ponto de soltura')
  await editor.press('Control+End')
  await editor.press('Enter')
  const images = editor.locator('img[src]')
  await pasteText(app, page, pathToFileURL(file).href)
  await expectAttached(images.first())
  await editor.press('Control+End')
  await editor.press('Enter')
  await pasteText(app, page, file)
  await expect(images).toHaveCount(2)
  await drop(page, editor.getByText('Ponto de soltura', { exact: true }), { files: [file, txt], items: [] })
  await expect(images).toHaveCount(3)
  await expect(editor.getByRole('link')).toHaveCount(0)
  await editor.press('Control+s')
  await expect.poll(async () => ((await savedText(page)).match(/\.\.\/assets\//g) ?? []).length).toBe(4)
  await Promise.all([unlink(file), unlink(txt)])
  await page.reload()
  for (const image of await images.all()) await expectAttached(image)
  await expect(images).toHaveCount(3)
  await editor.getByRole('button', { name: 'Abrir TXT na nota · Legenda #1.txt' }).click()
  await expect(editor.locator('figure.document-file pre')).toHaveText('Primeira linha\nSegunda linha')
})

test('Ctrl+V preserva documentos, imagem, áudio e WebM copiados juntos pelo gerenciador de arquivos GNOME', async ({ app, page, dataDir }) => {
  test.skip(process.platform !== 'linux')
  const file = join(dataDir, 'Imagem da área de trabalho.png')
  const md = join(dataDir, 'Resumo.markdown')
  await Promise.all([writeFile(file, Buffer.from(png, 'base64')), writeFile(md, '# Resumo')])
  await app.evaluate(({ clipboard, ClipboardItem }, uris) => {
    const mime = 'electron application/osclipboard;format="x-special/gnome-copied-files"'
    return clipboard.write([new ClipboardItem({ [mime]: new Blob(['copy\n' + uris.join('\n')]) })])
  }, [file, mediaPath('playback/audio.mp3'), md, mediaPath('playback/video.webm')].map(path => pathToFileURL(path).href))
  const editor = content(page)
  await editor.press('Control+v')
  await expectAttached(editor.locator('img[data-page-image]'))
  const card = editor.locator('figure.media-file')
  await expect(card.locator('strong')).toHaveText(['audio.mp3', 'video.webm'])
  await expect(editor.locator('figure > figcaption > strong')).toHaveText(['audio.mp3', 'Resumo.markdown', 'video.webm'])
  await card.getByRole('button', { name: /Reproduzir áudio/ }).click()
  await expect.poll(() => card.locator('audio').evaluate(el => (el as HTMLAudioElement).currentTime)).toBeGreaterThan(0)
})

test('Ctrl+V conserva a codificação original de um GIF quando o clipboard também oferece PNG', async ({ app, page, dataDir }) => {
  test.skip(process.platform !== 'linux')
  const gif = raster('gif').toString('base64')
  await app.evaluate(({ clipboard, ClipboardItem }, { png, gif }) => {
    const nativeGif = 'electron application/osclipboard;format="image/gif"'
    return clipboard.write([new ClipboardItem({
      'image/png': new Blob([Buffer.from(png, 'base64')], { type: 'image/png' }),
      [nativeGif]: new Blob([Buffer.from(gif, 'base64')], { type: 'image/gif' }),
    })])
  }, { png, gif })
  const editor = content(page)
  await editor.press('Control+v')
  await editor.press('Control+s')
  await expect.poll(() => savedText(page)).toMatch(/\.\.\/assets\/[a-f\d-]+\.gif/)
  const name = (await savedText(page)).match(/\.\.\/assets\/([a-f\d-]+\.gif)/)![1]
  expect(await readFile(join(dataDir, 'assets', name))).toEqual(Buffer.from(gif, 'base64'))
})

test('uma imagem web pode ser guardada como cópia local, com legenda de origem opcional', async ({ app, page, dataDir }) => {
  const bytes = Buffer.from(png, 'base64')
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'image/png' })
    response.end(bytes)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const original = origin + '/mapa?id=7'
  const direct = origin + '/outra.png'
  const editor = content(page)
  const images = editor.locator('img[src]')
  try {
    await editor.fill('Texto de destino')
    await drop(page, editor.getByText('Texto de destino', { exact: true }), { items: [
      { mimeType: 'text/html', data: '<img src="' + original + '" alt="Mapa regional">' },
      { mimeType: 'text/uri-list', data: original },
    ] })
    await expectAttached(images.first())
    await expect(editor.getByRole('link')).toHaveCount(0)
    const dialog = await settings(page)
    const source = dialog.getByLabel('Colar o endereço da web abaixo da imagem')
    await expect(source).not.toBeChecked()
    await source.check()
    await dialog.getByRole('switch', { name: 'Mostrar informações da imagem selecionada' }).check()
    await saveSettings(dialog)
    await editor.press('Control+End')
    await editor.press('Enter')
    await pasteText(app, page, direct)
    await editor.getByRole('button', { name: /^Mostrar imagem/ }).click()
    await expect(editor.locator('.image-properties')).toHaveText('PNG · 2 × 1 px')
    const tinyImage = (await images.last().boundingBox())!
    // At this size the selected image is covered by its resize handles.
    await page.mouse.click(tinyImage.x + tinyImage.width / 2, tinyImage.y + tinyImage.height / 2, { button: 'right' })
    const opened = await app.evaluateHandle(({ shell }) => {
      const urls: string[] = []
      shell.openExternal = async url => { urls.push(url) }
      return urls
    })
    await page.getByRole('button', { name: 'Abrir no navegador', exact: true }).click()
    await expect.poll(() => opened.jsonValue()).toEqual([direct])
    await editor.getByRole('button', { name: /^Guardar cópia na nota/ }).click()
    await expect(images).toHaveCount(2)
    await expectAttached(images.last())
    const link = editor.getByRole('link', { name: direct })
    await expect(link).toHaveAttribute('href', direct)
    const imageBox = (await images.last().boundingBox())!
    expect((await link.boundingBox())!.y).toBeGreaterThanOrEqual(imageBox.y + imageBox.height)
    const src = (await images.last().getAttribute('src'))!
    expect(await readFile(join(dataDir, 'assets', new URL(src).pathname.slice(1)))).toEqual(bytes)
    await editor.press('Control+End')
    await editor.press('Enter')
    await page.getByRole('button', { name: 'Mais formatação' }).click()
    await page.getByRole('button', { name: 'Imagem por endereço…' }).click()
    const byAddress = page.getByRole('dialog', { name: 'Imagem por endereço' })
    await byAddress.getByLabel('Endereço').fill(origin + '/download?id=8')
    await byAddress.getByRole('button', { name: 'Inserir' }).click()
    await expect(images).toHaveCount(3)
    await expectAttached(images.last())
    await editor.press('Control+s')
    await expect.poll(() => savedText(page)).toContain(direct)
    expect(await savedText(page)).toContain('data-source-url="' + original + '"')
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
  await page.reload()
  await expect(images).toHaveCount(3)
  for (const image of await images.all()) await expectAttached(image)
  await images.nth(1).click({ button: 'right' })
  await page.getByRole('button', { name: 'Copiar link', exact: true }).click()
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(direct)
  await expect(editor.getByRole('link', { name: direct })).toBeVisible()
})

test('colar o endereço do YouTube cria cartão com título clicável e endereço opcional, inclusive ao reabrir offline', async ({ page, app }) => {
  await app.evaluate(() => { globalThis.fetch = async () => { throw Error('offline') } })
  const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
  await page.route('https://i.ytimg.com/**', route => route.abort('internetdisconnected'))
  const opened = await app.evaluateHandle(({ shell }) => {
    const urls: string[] = []
    shell.openExternal = async url => { urls.push(url) }
    return urls
  })
  const editor = content(page)
  await editor.fill('')
  await pasteText(app, page, 'https://youtu.be/dQw4w9WgXcQ')
  const card = editor.locator('figure.youtube-card[data-video-id="dQw4w9WgXcQ"]')
  await expect(card).toBeVisible()
  await expect(card.getByRole('link', { name: url })).toHaveCount(0)
  await card.getByRole('link', { name: /Abrir no YouTube/ }).click()
  await expect.poll(() => opened.jsonValue()).toEqual([url])
  const dialog = await settings(page)
  const caption = dialog.getByLabel('Mostrar o endereço abaixo do vídeo do YouTube')
  await expect(caption).not.toBeChecked()
  await caption.check()
  await saveSettings(dialog)
  await expect(card.getByRole('link', { name: url })).toBeVisible()
  await editor.press('Control+s')
  await expect.poll(() => savedText(page)).toContain('dQw4w9WgXcQ')
  await page.reload()
  await expect(card.getByRole('link', { name: url })).toHaveAttribute('href', url)
  await expect(card.getByRole('button', { name: /Reproduzir na nota/ })).toBeVisible()
  expect(await opened.jsonValue()).toEqual([url])
})

test('trocar de nota durante o download conclui a colagem na seleção original', async ({ app, page }) => {
  const editor = content(page)
  await editor.fill('Começo. Fim.')
  await editor.getByText('Começo. Fim.', { exact: true }).evaluate(async paragraph => {
    getSelection()!.collapse(paragraph.firstChild!, 'Começo.'.length)
    await new Promise(requestAnimationFrame)
  })
  expect(await page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset]))
    .toEqual(['Começo. Fim.', 'Começo.'.length])
  let requested = false
  let release!: () => void
  const ready = new Promise<void>(resolve => { release = resolve })
  const server = createServer(async (_request, response) => {
    requested = true
    await ready
    response.writeHead(200, { 'Content-Type': 'image/png' })
    response.end(Buffer.from(png, 'base64'))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/imagem?id=lento'
    const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
    await app.evaluate(({ clipboard, ClipboardItem }, url) => clipboard.write([new ClipboardItem({
      'text/html': '<img src="' + url + '" alt="Figura">',
    })]), url)
    await editor.press('Control+v')
    // Move the selection and add text while the image is still in flight.
    await expect.poll(() => requested).toBe(true)
    await editor.locator('p').first().click({ position: { x: 1, y: 8 } })
    await expect.poll(() => page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset]))
      .toEqual(['Começo.', 0])
    await page.keyboard.insertText('Antes. ')
    await treeRow(page, 'ArcoVerde').click()
    release()
    await expect(page.getByRole('tab', { name: 'ArcoVerde' })).toHaveAttribute('aria-selected', 'true')
    await expect(editor.locator('img[src]')).toHaveCount(0)
    const markdown = await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
    expect(markdown).toMatch(/Antes\. Começo\.[\s\S]*<img [^>]*src="\.\.\/assets\/[^"]+"[^>]*>[\s\S]*Fim\./)
    expect(markdown).toContain('data-source-url="' + url + '"')
  } finally {
    release()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
