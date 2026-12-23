import { raster, animation as animatedImage } from '../synthetic/images'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow } from './tree'
import type { AnimationMode } from '../../src/shared/api'

// 64 × 40 images. The animated fixtures alternate red and blue.
const images = [
  { name: 'Pisca.gif', data: animatedImage('gif').toString('base64') },
  { name: 'Quadros.webp', data: animatedImage('webp').toString('base64') },
  { name: 'Fixa.webp', data: raster('webp').toString('base64') },
]

const editorOf = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function settings(page: Page, label: string, mode: AnimationMode) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByLabel(label).selectOption(mode)
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

async function saved(page: Page) {
  return page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })
}

async function expectMovingFrames(page: Page, app: ElectronApplication, image: Locator) {
  await expect(image).toBeVisible()
  await image.scrollIntoViewIfNeeded()
  const box = (await image.boundingBox())!
  const clip = { x: Math.floor(box.x + box.width / 2), y: Math.floor(box.y + box.height / 2), width: 1, height: 1 }
  const colors = new Set<string>()
  await expect.poll(async () => {
    const png = await page.screenshot({ clip })
    const color = await app.evaluate(({ nativeImage }, data) => {
      const [blue, , red] = nativeImage.createFromBuffer(Buffer.from(data, 'base64')).toBitmap()
      return red > 230 && blue < 25 ? 'red' : blue > 230 && red < 25 ? 'blue' : ''
    }, png.toString('base64'))
    if (color) colors.add(color)
    return colors.size
  }, { intervals: [70, 110, 130] }).toBe(2)
}

async function pauseOnBlue(card: Locator) {
  // Pause in the same task that sees blue. A return to the poster would
  // produce red, even if the button text and the panel said "Pausado".
  await expect.poll(() => card.evaluate(el => {
    const canvas = el.querySelector('canvas')!
    const blue = canvas.getContext('2d')!.getImageData(10, 10, 1, 1).data[2]
    if (blue > 230) el.querySelector<HTMLButtonElement>('button[aria-label^="Pausar"]')!.click()
    return blue
  }), { intervals: [40, 70, 100] }).toBeGreaterThan(230)
  await expect(card.getByRole('button', { name: /^Retomar/ })).toBeVisible()
}

test('Pausar mantém o segundo quadro de GIF e WebP, Retomar volta a animar e Parar libera os quadros', async ({ app, page }) => {
  await page.evaluate(async files => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const refs = []
    for (const { name, data } of files) {
      const bytes = Uint8Array.from(atob(data), value => value.charCodeAt(0))
      const { src } = await api.importImage({ kind: 'bytes', bytes })
      refs.push('![' + name + '](' + src + ')')
    }
    await api.savePage(id, refs.join('\n\n') + '\n', (await api.readPage(id)).revision)
  }, images.slice(0, 2))
  await page.reload()
  const editor = editorOf(page)
  const cards = editor.locator('.animation-card')
  await expect(cards.locator('canvas')).toHaveCount(2)
  const original = await saved(page)
  for (const card of await cards.all()) await pauseOnBlue(card)
  await page.waitForTimeout(360)
  for (const card of await cards.all()) {
    const img = card.locator('img')
    const canvas = card.locator('canvas')
    expect(await canvas.boundingBox()).toEqual(await img.boundingBox())
    expect(await canvas.evaluate((el: HTMLCanvasElement) =>
      el.getContext('2d')!.getImageData(10, 10, 1, 1).data[2])).toBeGreaterThan(230)
    await card.getByRole('button', { name: /^Retomar/ }).click()
    await expectMovingFrames(page, app, img)
    await card.getByRole('button', { name: /^Parar/ }).click()
    await expect(canvas).toHaveCount(0)
    await expect(img).toBeVisible()
  }
  expect(await saved(page)).toBe(original)
})

test('a continuidade de GIF e WebP preserva pausas entre abas e respeita a reprodução de todos ao entrar', async ({ page }) => {
  await page.evaluate(async files => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const refs = []
    for (const { name, data } of files) {
      const bytes = Uint8Array.from(atob(data), value => value.charCodeAt(0))
      const { src } = await api.importImage({ kind: 'bytes', bytes })
      refs.push('![' + name + '](' + src + ')')
    }
    await api.savePage(id, refs.join('\n\n') + '\n', (await api.readPage(id)).revision)
    await api.setPreferences({ localAnimationMode: 'click' })
  }, images.slice(0, 2))
  await page.reload()
  const editor = editorOf(page)
  const play = editor.getByRole('button', { name: /^Reproduzir/ })
  const stop = editor.getByRole('button', { name: /^Parar/ })
  await expect(play).toHaveCount(2)
  await play.first().click()
  await expect(stop).toHaveCount(1)
  await treeRow(page, 'ArcoVerde').click()
  await expect(page.locator('.animation-card canvas')).toHaveCount(0)
  await treeRow(page, 'Artigo 5º').click()
  await expect(play).toHaveCount(2)
  await play.first().click()
  await expect(stop).toHaveCount(1)
  const source = await editor.locator('.animation-card img').first().getAttribute('src')
  const back = page.getByRole('tab', { name: /Artigo 5º$/ })
  const other = page.getByRole('tab', { name: 'ArcoVerde' })
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await back.click()
  await expect(stop).toHaveCount(1)
  await expect(editor.locator('.animation-card img').first()).toHaveAttribute('src', source!)
  const webp = editor.locator('.animation-card').last()
  await play.click()
  await expect(webp.locator('canvas')).toBeVisible()
  await pauseOnBlue(webp)
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  const open = async () => {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    await dialog.getByRole('searchbox').fill('GIFs')
  }
  const save = dialog.getByRole('button', { name: 'Salvar', exact: true })
  const all = dialog.getByRole('switch', { name: /Reproduzir todos os GIFs/ })
  const keep = dialog.getByRole('switch', { name: /Continuar GIFs/ })
  await open()
  await expect(all).not.toBeChecked()
  await expect(keep).toBeChecked()
  await keep.uncheck()
  await save.click()
  await other.click()
  const panel = page.getByRole('dialog', { name: 'Mídias abertas' })
  const showPanel = async () => {
    await page.getByRole('button', { name: 'Exibir', exact: true }).click()
    await page.getByRole('button', { name: /^Mídias abertas/ }).click()
    await expect(panel.getByRole('button', { name: /^Pausadas/ })).toContainText('2')
    await expect(panel.getByRole('button', { name: 'Retomar todas', exact: true })).toBeDisabled()
  }
  await showPanel()
  await page.keyboard.press('Escape')
  await back.click()
  await expect(editor.getByRole('button', { name: /^Retomar/ })).toHaveCount(2)
  await expect(editor.locator('.animation-card img').first()).toHaveAttribute('src', source!)
  expect(await webp.locator('canvas').evaluate((el: HTMLCanvasElement) =>
    el.getContext('2d')!.getImageData(10, 10, 1, 1).data[2])).toBeGreaterThan(230)
  await other.click()
  await showPanel()
  await panel.getByRole('button', { name: /Retomar na nota.*Pisca/ }).click()
  await expect(panel).toHaveCount(0)
  await expect(back).toHaveAttribute('aria-selected', 'true')
  await expect(editor.getByRole('button', { name: /^Pausar.*Pisca/ })).toBeVisible()
  await expect(webp.getByRole('button', { name: /^Retomar/ })).toBeVisible()
  await webp.getByRole('button', { name: /^Parar/ }).click()
  await expect(play).toHaveCount(1)
  await open()
  await all.check()
  await expect(keep).toBeDisabled()
  await save.click()
  await expect(stop).toHaveCount(2)
  await stop.first().click()
  await expect(stop).toHaveCount(1)
  await other.click()
  await back.click()
  await expect(stop).toHaveCount(2)
  await page.reload()
  await expect(stop).toHaveCount(2)
  await open()
  await expect(keep).toBeDisabled()
  await all.uncheck()
  await expect(keep).toBeEnabled()
  await expect(keep).not.toBeChecked()
})

test('colar vários arquivos conserva os quadros, a ordem e o modo escolhido ao reabrir', async ({ app, page, dataDir }) => {
  const editor = editorOf(page)
  await editor.fill('')
  await editor.evaluate((el, files) => {
    const transfer = new DataTransfer()
    for (const { name, data } of files) {
      const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0))
      transfer.items.add(new File([bytes], name, { type: name.endsWith('.gif') ? 'image/gif' : 'image/webp' }))
    }
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }))
  }, images)
  const stop = editor.getByRole('button', { name: /^Parar/i })
  const play = editor.getByRole('button', { name: /^Reproduzir/i })
  await expect(stop).toHaveCount(2)
  await expectMovingFrames(page, app, editor.getByAltText('Pisca'))
  await expectMovingFrames(page, app, editor.getByAltText('Quadros'))
  await expect(editor.getByAltText('Fixa')).toBeVisible()
  await editor.press('Control+z')
  await expect(editor.locator('img')).toHaveCount(0)
  await editor.press('Control+y')
  await expect(stop).toHaveCount(2)
  await editor.press('Control+s')
  await expect.poll(() => saved(page)).toContain('![Fixa]')
  const markdown = await saved(page)
  const assets = [...markdown.matchAll(/!\[([^\]]+)\]\(\.\.\/assets\/([a-f\d-]+\.(?:gif|webp))\)/g)]
  expect(assets.map(match => match[1])).toEqual(['Pisca', 'Quadros', 'Fixa'])
  for (const [index, match] of assets.entries()) {
    expect(await readFile(join(dataDir, 'assets', match[2]))).toEqual(Buffer.from(images[index].data, 'base64'))
  }

  await settings(page, 'GIFs e WebPs anexados', 'click')
  await expect(play).toHaveCount(2)
  for (const name of ['Pisca', 'Quadros']) {
    const preview = editor.getByAltText(name)
    await expect(preview).toBeVisible()
    await expect.poll(() => preview.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(64)
  }
  await play.first().click()
  await expect(stop).toHaveCount(1)
  await stop.click()
  await expect(play).toHaveCount(2)
  await settings(page, 'GIFs e WebPs anexados', 'file')
  const files = editor.getByRole('button', { name: /^Salvar arquivo/i })
  await expect(files).toHaveCount(2)
  await page.reload()
  await expect(files).toHaveCount(2)
  await expect(editor.getByAltText('Fixa')).toBeVisible()
  const output = join(dataDir, 'Cópia.gif')
  await app.evaluate(({ dialog }, filePath) => {
    const original = dialog.showSaveDialog
    dialog.showSaveDialog = async () => {
      dialog.showSaveDialog = original
      return { canceled: false, filePath }
    }
  }, output)
  await editor.getByRole('button', { name: /Salvar arquivo.*Pisca\.gif/ }).click()
  await expect(async () => expect(await readFile(output)).toEqual(Buffer.from(images[0].data, 'base64'))).toPass()
  expect(await saved(page)).toBe(markdown)
})

test('um endereço direto espera o clique, permite tentar de novo e respeita o modo web ao reabrir', async ({ app, page }) => {
  let requests = 0
  const server = createServer((_request, response) => {
    requests++
    response.writeHead(requests === 1 ? 503 : 200, { 'Content-Type': 'image/webp', 'Cache-Control': 'no-store' })
    response.end(Buffer.from(images[1].data, 'base64'))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/quadros.WEBP?t=1'
  const editor = editorOf(page)
  const play = editor.getByRole('button', { name: /^Reproduzir|^Tentar/i })
  const stop = editor.getByRole('button', { name: /^Parar/i })
  try {
    await editor.fill('')
    await app.evaluate(({ clipboard }, value) => clipboard.writeText(value), url)
    await editor.press('Control+v')
    await expect(play).toBeVisible()
    await editor.press('Control+s')
    await expect.poll(() => saved(page)).toContain(url)
    const markdown = await saved(page)
    await page.reload()
    await expect(play).toBeVisible()
    expect(requests).toBe(0)

    await play.click()
    await expect.poll(() => requests).toBe(1)
    await expect(play).toBeEnabled()
    await play.click()
    await expect(stop).toBeVisible()
    expect(requests).toBe(2)

    await settings(page, 'Links diretos de imagens', 'file')
    await page.reload()
    const opened = await app.evaluateHandle(({ shell }) => {
      const urls: string[] = []
      shell.openExternal = async value => { urls.push(value) }
      return urls
    })
    await editor.getByRole('button', { name: /^Abrir link/i }).click()
    await expect.poll(() => opened.jsonValue()).toEqual([url])
    expect(requests).toBe(2)
    await settings(page, 'Links diretos de imagens', 'auto')
    await expect(stop).toBeVisible()
    await page.reload()
    await expect(stop).toBeVisible()
    expect(requests).toBe(4)
    expect(await saved(page)).toBe(markdown)
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})

test('mede a miniatura das notas fechadas e mantém WebP estático como referência no modo arquivo', async ({ page }) => {
  const id = await page.evaluate(async ([gif, still]) => {
    const api = window.desktop
    const bytes = Uint8Array.from(atob(gif.data), char => char.charCodeAt(0))
    // Enlarge the GIF's logical screen to 512 × 160 around the 64 × 40 frames.
    const header = new DataView(bytes.buffer)
    header.setUint16(6, 512, true)
    header.setUint16(8, 160, true)
    const animation = await api.importImage({ kind: 'bytes', bytes, name: gif.name })
    const fixed = await api.importImage({ kind: 'bytes', bytes: Uint8Array.from(atob(still.data), c => c.charCodeAt(0)), name: still.name })
    const note = await api.create('page', null, 'Mídia de referência',
      '![Animação](' + animation.src + ')\n\n![Fixa](' + fixed.src + ')')
    return note.id
  }, [images[0], images[2]])
  const markdown = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
  async function matchLargest() {
    await page.getByRole('button', { name: 'Mais formatação', exact: true }).click()
    await page.getByRole('button', { name: 'Tamanho das imagens', exact: true }).click()
    await page.getByRole('button', { name: 'Aplicar em outras notas…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Tamanho das imagens' })
    await dialog.getByLabel('Ajuste').selectOption('maxWidth')
    await dialog.getByLabel('Aplicar em').selectOption('library')
    await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  }
  await page.reload()
  await settings(page, 'GIFs e WebPs anexados', 'click')
  await matchLargest()
  await expect.poll(markdown).toContain('width="224"')
  await page.getByRole('button', { name: 'Desfazer alteração em lote' }).click()
  await expect.poll(markdown).not.toContain('width=')
  await settings(page, 'GIFs e WebPs anexados', 'file')
  await matchLargest()
  await expect.poll(markdown).toContain('width="64"')
})

test('um link JPEG de uma nota antiga pode virar imagem com as preferências da web', async ({ app, page }) => {
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 120
    canvas.height = 60
    return canvas.toDataURL('image/jpeg').split(',')[1]
  })
  let requests = 0
  const server = createServer((_req, res) => {
    requests++
    res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(Buffer.from(jpeg, 'base64'))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/paisagem.JPEG?v=2'
  const editor = editorOf(page)
  try {
    await page.evaluate(async url => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      await api.setPreferences({ showSelectedImageInfo: true })
      await api.savePage(id, '<p>' + url + '</p>', (await api.readPage(id)).revision)
    }, url)
    await page.reload()
    const link = editor.getByRole('link', { name: url, exact: true })
    const convert = async () => {
      await link.click({ button: 'right' })
      await page.getByRole('button', { name: 'Exibir mídia na nota', exact: true }).click()
    }
    await convert()
    await expect(editor.getByRole('button', { name: /^Mostrar imagem/ })).toBeVisible()
    expect(requests).toBe(0)
    await editor.press('Control+z')
    await expect(link).toBeVisible()
    await convert()
    await settings(page, 'Links diretos de imagens', 'file')
    await expect(editor.getByRole('button', { name: /^Abrir link/ })).toBeVisible()
    expect(requests).toBe(0)
    await settings(page, 'Links diretos de imagens', 'auto')
    const img = editor.locator('img[data-page-image]')
    await expect(img).toBeVisible()
    await img.click()
    await expect(editor.locator('.image-properties')).toHaveText('JPEG · 120 × 60 px')
    await img.click({ button: 'right' })
    await page.getByRole('button', { name: 'Copiar link', exact: true }).click()
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(url)
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})

test('lê formato e dimensões originais e guarda a imagem que o site serviu', async ({ page, dataDir }) => {
  const gif = Buffer.from(images[0].data, 'base64')
  gif.writeUInt16LE(960, 6)
  gif.writeUInt16LE(540, 8)
  const webp = Buffer.from(images[1].data, 'base64')
  webp.writeUIntLE(1279, 24, 3)
  webp.writeUIntLE(719, 27, 3)
  const jpeg = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 160
    return canvas.toDataURL('image/jpeg').split(',')[1]
  }), 'base64')
  const accept = new Map<string, string>()
  const server = createServer((request, response) => {
    accept.set(request.url!, request.headers.accept || '')
    if (request.url === '/terceira.png') { response.writeHead(302, { location: '/arquivo' }); response.end(); return }
    // A CDN can negotiate either encoding independently of the URL suffix.
    response.writeHead(200, { 'Content-Type': 'application/octet-stream' })
    response.end(request.url === '/arquivo' ? jpeg : request.url === '/primeira.webp' ? gif : webp)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  try {
    const metadata = await page.evaluate(async origin => {
      return Promise.all(['/primeira.webp', '/segunda.gif', '/terceira.png'].map(async path => {
        const { mime, width, height, animated } = await window.desktop.readAnimation(origin + path)
        return { mime, width, height, animated }
      }))
    }, origin)
    expect(metadata).toEqual([
      { mime: 'image/gif', width: 960, height: 540, animated: true },
      { mime: 'image/webp', width: 1280, height: 720, animated: true },
      { mime: 'image/jpeg', width: 320, height: 160, animated: false },
    ])
    expect(accept.get('/primeira.webp')).toBe('image/gif, image/webp')
    expect(accept.get('/segunda.gif')).toBe('image/gif, image/webp')
    expect(accept.get('/terceira.png')).toBe('image/png, image/jpeg')
    const saved = await page.evaluate(async url => {
      const id = crypto.randomUUID()
      const image = await window.desktop.cacheMedia(url, id)
      await window.desktop.finishMediaCache(id)
      return image
    }, origin + '/terceira.png')
    expect(saved.name).toBe('terceira.jpg')
    expect(await readFile(join(dataDir, 'assets', saved.src.split('/').at(-1)!))).toEqual(jpeg)
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})

test('a largura relativa do GIF usa a coluna e a alça preserva a reprodução ao redimensionar e desfazer', async ({ page }) => {
  await page.evaluate(async ({ data, name }) => {
    const api = window.desktop
    const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0))
    const { src } = await api.importImage({ kind: 'bytes', bytes, name })
    const id = (await api.preferences()).lastPageId!
    const md = '<img src="' + src + '" alt="Pisca" data-width-percent="25" data-playback-mode="auto">\n'
    await api.savePage(id, md, (await api.readPage(id)).revision)
  }, images[0])
  await page.reload()
  const editor = editorOf(page)
  const image = editor.locator('.animation-card img')
  const playing = editor.getByRole('button', { name: /^Parar/ })
  const percent = () => image.evaluate(img => 100 * img.getBoundingClientRect().width / img.closest('p')!.getBoundingClientRect().width)
  await expect(playing).toBeVisible()
  await expect.poll(percent).toBeCloseTo(25, 1)
  const source = await image.getAttribute('src')
  await image.click()
  await page.getByRole('slider', { name: 'Tamanho da imagem' }).press('Home')
  await expect.poll(() => image.evaluate(img => img.getBoundingClientRect().width)).toBe(64)
  await expect(playing).toBeVisible()
  await expect(image).toHaveAttribute('src', source!)
  await editor.press('Control+z')
  await expect.poll(percent).toBeCloseTo(25, 1)
  await expect(playing).toBeVisible()
  await expect(image).toHaveAttribute('src', source!)
})
