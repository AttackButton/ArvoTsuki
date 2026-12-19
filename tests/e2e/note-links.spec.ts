import { raster } from '../synthetic/images'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const content = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function recordExternal(app: ElectronApplication) {
  return app.evaluateHandle(({ shell }) => {
    const opened: string[] = []
    shell.openExternal = async href => { opened.push(href) }
    return opened
  })
}

async function loadText(page: Page, markdown: string) {
  const revision = await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    return api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  await expect(content(page)).toBeEditable()
  return revision
}

test('colar uma URL cria um link que pode ser editado, aberto no navegador e reaberto com a nota', async ({ page, app }) => {
  const url = 'https://example.org/manual?modo=leitura#notas'
  await loadText(page, 'Referências')
  const editor = content(page)
  await editor.getByText('Referências').click()
  await editor.press('End')
  await editor.press('Enter')
  const opened = await recordExternal(app)
  await app.evaluate(({ clipboard }, value) => clipboard.writeText(value), url)
  await editor.press('Control+v')
  const link = editor.getByRole('link', { name: url, exact: true })
  await expect(link).toHaveAttribute('href', url)
  await link.click()
  expect(await opened.jsonValue()).toEqual([])
  await link.click({ modifiers: ['Control'] })
  await expect.poll(() => opened.jsonValue()).toEqual([url])
  await link.click({ button: 'right' })
  await page.getByRole('button', { name: 'Abrir no navegador' }).click()
  await expect.poll(() => opened.jsonValue()).toEqual([url, url])
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('example.org/manual')
  await page.reload()
  await expect(link).toHaveAttribute('href', url)
})

test('Ctrl+K troca o destino de uma URL literal inteira preservando o rótulo e a frase', async ({ page }) => {
  const label = 'https://www.example.org/referencia'
  const href = 'https://example.org/documento'
  await loadText(page, '<p>Consulte ' + label + ', depois continue.</p>')
  const editor = content(page)
  const link = editor.getByRole('link', { name: label, exact: true })
  await link.click()
  await editor.press('Control+k')
  const dialog = page.getByRole('dialog', { name: 'Inserir link' })
  await expect(dialog.getByLabel('Endereço')).toHaveValue(label)
  await dialog.getByLabel('Endereço').fill(href)
  await dialog.getByRole('button', { name: 'Inserir', exact: true }).click()
  await expect(link).toHaveAttribute('href', href)
  await expect(editor.locator('p')).toHaveText('Consulte ' + label + ', depois continue.')
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('](' + href + ')')
  await page.reload()
  await link.click()
  await page.getByRole('button', { name: 'Inserir link (Ctrl+K)' }).click()
  await expect(dialog.getByLabel('Endereço')).toHaveValue(href)
})

test('endereços literais antigos abrem por teclado e a opção de clique simples persiste', async ({ page, app }) => {
  const url = 'https://example.org/revisao'
  const markdown = '<p>Ver ' + url + '.</p>\n\n`' + url + '`'
  const revision = await loadText(page, markdown)
  const editor = content(page)
  const link = editor.getByRole('link', { name: url, exact: true })
  await expect(link).toHaveCount(1)
  await expect(editor.locator('code')).toHaveText(url)
  const opened = await recordExternal(app)
  await link.click()
  await editor.press('Shift+F10')
  const open = page.getByRole('button', { name: 'Abrir no navegador' })
  await expect(open).toBeFocused()
  await open.press('Enter')
  await expect.poll(() => opened.jsonValue()).toEqual([url])
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  const single = dialog.getByLabel('Abrir links da nota com um clique')
  await expect(single).not.toBeChecked()
  await single.check()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  const bounds = (await link.boundingBox())!
  await page.mouse.move(bounds.x + 3, bounds.y + bounds.height / 2)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, { steps: 5 })
  await page.mouse.up()
  expect(await page.evaluate(() => getSelection()?.toString().length)).toBeGreaterThan(0)
  expect(await opened.jsonValue()).toEqual([url])
  await link.click()
  await expect.poll(() => opened.jsonValue()).toEqual([url, url])
  await page.reload()
  await link.click()
  await expect.poll(() => opened.jsonValue()).toEqual([url, url, url])
  const snapshot = await page.evaluate(async () => {
    const api = window.desktop
    return api.readPage((await api.preferences()).lastPageId!)
  })
  expect(snapshot).toMatchObject({ revision, markdown })
})

test('colar um endereço www sobre uma seleção usa o texto como rótulo e HTTPS como destino', async ({ page, app }) => {
  await loadText(page, 'Manual')
  const editor = content(page)
  await editor.getByText('Manual').dblclick()
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Manual')
  await app.evaluate(({ clipboard }) => clipboard.writeText('www.example.org/guia'))
  await editor.press('Control+v')
  const link = editor.getByRole('link', { name: 'Manual', exact: true })
  await expect(link).toHaveAttribute('href', 'https://www.example.org/guia')
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('[Manual](https://www.example.org/guia)')
  await page.reload()
  await expect(link).toHaveAttribute('href', 'https://www.example.org/guia')
})

test('colar o HTML de uma conversa conserva o destino das fontes, da imagem e da miniatura de vídeo', async ({ page, app }) => {
  const picture = raster('png')
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'image/png' })
    res.end(picture)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const src = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/figura.png'
  const source = 'https://example.org/fontes?item=7&utm_source=boletim#figura'
  const video = 'dQw4w9WgXcQ'
  const html = '<article><div data-message-author-role="assistant"><p>Veja a '
    + '<a href="' + source.replace('&', '&amp;') + '"><strong>fonte original</strong></a> e www.example.org/mais.</p>'
    + '<p><a href="' + source.replace('&', '&amp;') + '"><img src="' + src + '" alt="Esquema"></a></p>'
    + '<p><a href="https://www.youtube.com/watch?v=' + video + '">'
    + '<img src="https://i.ytimg.com/vi/' + video + '/hqdefault.jpg" alt="Aula em vídeo"></a></p>'
    + '<p><code>https://example.org/amostra</code></p></div></article>'
  await page.route('https://i.ytimg.com/**', route => route.abort())
  const editor = content(page)
  const original = editor.getByRole('link', { name: 'fonte original', exact: true })
  const pictureLink = editor.getByRole('link', { name: 'Esquema', exact: true })
  const img = pictureLink.getByRole('img', { name: 'Esquema' })
  const card = editor.locator('figure.youtube-card')
  try {
    await loadText(page, '')
    await editor.click()
    await app.evaluate(({ clipboard, ClipboardItem }, html) => clipboard.write([new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob(['Veja a fonte original e www.example.org/mais.'], { type: 'text/plain' }),
    })]), html)
    await editor.press('Control+v')
    await expect(original).toHaveAttribute('href', source)
    await expect(original.locator('strong')).toHaveText('fonte original')
    await expect(editor.getByRole('link', { name: 'www.example.org/mais' })).toHaveAttribute('href', 'https://www.example.org/mais')
    await expect(editor.locator('code a')).toHaveCount(0)
    await expect(pictureLink).toHaveAttribute('href', source)
    await expect(img).toHaveAttribute('src', /^folio-asset:\/\/local\//)
    await expect(card).toHaveAttribute('data-video-id', video)
    await editor.press('Control+s')
    await expect.poll(() => page.evaluate(async () => {
      const api = window.desktop
      return (await api.readPage((await api.preferences()).lastPageId!)).markdown
    })).toContain('../assets/')
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
  await page.reload()
  await expect.poll(() => img.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(2)
  await expect(pictureLink).toHaveAttribute('href', source)
  await expect(card).toHaveAttribute('data-video-id', video)
  const opened = await recordExternal(app)
  await img.click({ modifiers: ['Control'] })
  await expect.poll(() => opened.jsonValue()).toEqual([source])
})

test('colar a resposta em Markdown conserva links por referência e rótulos com código no restante da frase', async ({ page, app }) => {
  await loadText(page, '')
  const editor = content(page)
  await editor.click()
  const markdown = 'Leia o [manual][1] e o [artigo](https://example.org/artigo). '
    + 'No código, `[teste](https://example.org/amostra)`.\n\n[1]: https://example.org/manual "Manual usado na resposta"'
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), markdown)
  await editor.press('Control+v')
  await expect(editor.getByRole('link', { name: 'manual', exact: true })).toHaveAttribute('href', 'https://example.org/manual')
  await expect(editor.getByRole('link', { name: 'artigo', exact: true })).toHaveAttribute('href', 'https://example.org/artigo')
  await expect(editor.getByRole('link')).toHaveCount(2)
  await expect(editor.locator('code')).toHaveText('[teste](https://example.org/amostra)')
})

test('uma miniatura oficial do YouTube com o ID na imagem pode virar cartão mesmo sem link para o vídeo', async ({ page, app }) => {
  const video = 'dQw4w9WgXcQ'
  await page.route('https://i.ytimg.com/**', route => route.abort())
  await loadText(page, '')
  const editor = content(page)
  await editor.click()
  await app.evaluate(({ clipboard }, id) => clipboard.writeText('https://i.ytimg.com/vi_webp/' + id + '/hqdefault.webp'), video)
  await editor.press('Control+v')
  const card = editor.locator('figure.youtube-card')
  await expect(card).toHaveAttribute('data-video-id', video)
  await expect(card.getByRole('button', { name: /Reproduzir na nota/ })).toBeVisible()
})
