import { mediaPath } from '../synthetic/paths'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFile } from 'node:fs/promises'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './electronFixture'
import { currentPdfPage } from './pdf'

async function site() {
  const pdf = await readFile(mediaPath('duas-paginas.pdf'))
  const hits: string[] = []
  const server = createServer((req, res) => {
    hits.push(req.url!)
    if (req.url === '/aula.pdf') res.writeHead(200, { 'Content-Type': 'application/pdf' }).end(pdf)
    else if (req.url === '/rolagem') res.writeHead(200, { 'Content-Type': 'text/html' })
      .end('<!doctype html><style>body{height:4000px;width:3200px}</style>Mapa')
    else if (req.url === '/aviso') res.writeHead(200, { 'Content-Type': 'text/html' })
      .end(`<!doctype html><style>body{height:4000px}button{position:fixed;bottom:0;right:0;width:180px;height:60px}</style>
        <button onclick="this.textContent='Confirmado'">Confirmar cookies</button>`)
    else res.writeHead(200, { 'Content-Type': 'text/html', 'X-Frame-Options': 'DENY' })
      .end('<a href="/outra">Avan&ccedil;ar</a><p>Leitura</p>')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    url: 'http://127.0.0.1:' + (server.address() as AddressInfo).port,
    hits,
    close() { server.closeAllConnections(); server.close() },
  }
}

async function paste(app: ElectronApplication, page: Page, url: string) {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.fill('')
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), url)
  await editor.press('Control+v')
  return editor
}

async function resizeAction(page: Page, name: string) {
  const trigger = page.getByRole('button', { name: 'Redimensionar', exact: true })
  await expect(trigger).toBeVisible()
  await expect(page.getByRole('button', { name: /Tamanho do objeto|Reduzir largura à metade|Restaurar largura total|Restaurar tamanho automático/ })).toHaveCount(0)
  await trigger.click()
  const menu = page.getByRole('menu', { name: 'Redimensionar', exact: true })
  await expect(menu.getByRole('menuitem').first()).toHaveAccessibleName('Tamanho do objeto…')
  if (name === 'Restaurar tamanho automático') {
    await expect(menu.getByRole('menuitem', { name: 'Reduzir largura à metade' })).toHaveAccessibleDescription(/metade da largura disponível/)
    await expect(menu.getByRole('menuitem')).toHaveText([
      'Tamanho do objeto…', 'Reduzir largura à metade', 'Restaurar tamanho automático',
      'Ajustar este objeto à maior largura da nota', 'Ajustar este objeto à menor largura da nota',
      'Ajustar este objeto à maior altura da nota', 'Ajustar este objeto à menor altura da nota',
      'Aplicar esta largura aos demais objetos da nota', 'Aplicar esta altura aos demais objetos da nota',
    ])
  }
  await menu.getByRole('menuitem', { name, exact: true }).click()
}

test('um link de site abre por escolha, navega isolado, alterna tela cheia e volta a ser link', async ({ app, page }) => {
  const local = await site()
  try {
    const url = local.url + '/inicio'
    const editor = await paste(app, page, url)
    const card = page.locator('figure.website-card')
    const anchor = editor.locator('a[href="' + url + '"]')
    await expect(anchor).toBeVisible()
    expect(local.hits).toEqual([])
    await anchor.click({ button: 'right' })
    await page.getByRole('button', { name: 'Abrir site na nota' }).click()
    const browser = page.locator('.website-layer webview')
    await expect(browser).toBeVisible()
    const address = card.getByRole('textbox', { name: 'Endereço do site' })
    await expect.poll(() => local.hits).toContain('/inicio')
    const guest = await app.evaluate(async ({ webContents, session }) => {
      const guest = webContents.getAllWebContents().find(w => w.getType() === 'webview')!
      return { isolated: guest.session !== session.defaultSession, persistent: guest.session.isPersistent(),
        globals: await guest.executeJavaScript('[typeof window.desktop, typeof require, typeof process]') }
    })
    expect(guest).toEqual({ isolated: true, persistent: false, globals: ['undefined', 'undefined', 'undefined'] })
    await expect(card.getByRole('button', { name: 'Recarregar site' })).toBeEnabled()
    await editor.focus()
    await browser.scrollIntoViewIfNeeded()
    const rect = (await browser.boundingBox())!
    await page.keyboard.down('Shift')
    await expect(browser).toHaveCSS('pointer-events', 'none')
    await page.mouse.click(rect.x + 30, rect.y + 15)
    await page.keyboard.up('Shift')
    await expect(browser).toHaveCSS('pointer-events', 'auto')
    await expect(card).toHaveClass(/media-range-selected|ProseMirror-selectednode/)
    await expect(address).toHaveValue(url)
    await browser.click({ position: { x: 30, y: 15 } })
    await expect(address).toHaveValue(local.url + '/outra')
    await address.fill('file:///tmp/arquivo')
    await address.press('Enter')
    await expect(card.getByRole('status')).toContainText('HTTP ou HTTPS')
    await address.press('Escape')
    await expect(address).toHaveValue(local.url + '/outra')
    await browser.click({ button: 'right', position: { x: 90, y: 70 } })
    await card.locator('.preview-menu').getByRole('button', { name: 'Tela cheia' }).click()
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement?.querySelector('.website-card[data-fullscreen]'))).toBe(true)
    await card.getByRole('button', { name: 'Voltar no site' }).click()
    await expect(address).toHaveValue(url)
    await card.getByRole('button', { name: 'Avançar no site' }).click()
    await expect(address).toHaveValue(local.url + '/outra')
    await address.fill(local.url + '/temporaria')
    await address.press('Enter')
    await expect.poll(() => local.hits).toContain('/temporaria')
    await expect(address).toHaveValue(local.url + '/temporaria')
    await card.getByRole('button', { name: 'Voltar ao endereço original' }).click()
    await expect(address).toHaveValue(url)
    await address.fill(local.url + '/leitura')
    await address.press('Enter')
    await expect(address).toHaveValue(local.url + '/leitura')
    await browser.click({ position: { x: 110, y: 80 } })
    await page.keyboard.press('Escape')
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false)
    await editor.press('Control+s')
    await expect.poll(() => page.evaluate(async () => {
      const api = window.desktop
      return (await api.readPage((await api.preferences()).lastPageId!)).markdown
    })).toContain('href="' + url + '"')
    local.hits.length = 0
    await page.reload()
    await expect(card.getByRole('button', { name: 'Abrir site na nota' })).toBeVisible()
    await expect(browser).toHaveCount(0)
    expect(local.hits).not.toContain('/inicio')
    await card.locator('strong').click({ button: 'right' })
    await page.getByRole('button', { name: 'Exibir em tela cheia' }).click()
    await expect(card.getByRole('button', { name: 'Sair da tela cheia' })).toBeVisible()
    await expect(address).toHaveValue(url)
    await card.getByRole('button', { name: 'Recolher site' }).click()
    await expect(browser).toHaveCount(0)
    await card.locator('strong').click({ button: 'right' })
    await page.getByRole('button', { name: 'Mostrar como link', exact: true }).click()
    await expect(anchor).toBeVisible()
    await editor.press('Control+z')
    await expect(card).toBeVisible()
    await card.locator('strong').click({ button: 'right' })
    await page.getByRole('button', { name: 'Editar link original…' }).click()
    const edit = page.getByRole('dialog', { name: 'Editar link original' })
    await edit.getByLabel('Endereço salvo na nota').fill(local.url + '/novo')
    await edit.getByLabel('Título do cartão').fill('Pesquisa')
    await edit.getByRole('button', { name: 'Salvar' }).click()
    await expect(card.locator('strong')).toHaveText('Pesquisa')
    await editor.press('Control+s')
    await expect.poll(() => page.evaluate(async () => {
      const api = window.desktop
      return (await api.readPage((await api.preferences()).lastPageId!)).markdown
    })).toContain('href="' + local.url + '/novo"')
    await page.reload()
    await card.getByRole('button', { name: 'Abrir site na nota' }).click()
    await expect(address).toHaveValue(local.url + '/novo')
    await expect.poll(() => local.hits).toContain('/novo')
  } finally { local.close() }
})

test('atualizar o link original exige confirmação e mantém a navegação do site', async ({ app, page }) => {
  const local = await site()
  try {
    const original = local.url + '/inicio'
    const current = local.url + '/leitura?pagina=3#resumo'
    const editor = await paste(app, page, original)
    await editor.locator('a[href="' + original + '"]').click({ button: 'right' })
    await page.getByRole('button', { name: 'Abrir site na nota' }).click()
    const card = page.locator('figure.website-card')
    const title = card.locator('strong')
    const address = card.getByRole('textbox', { name: 'Endereço do site' })
    const home = card.getByRole('button', { name: 'Voltar ao endereço original' })
    const update = page.getByRole('button', { name: 'Atualizar link original…' })
    const dialog = page.getByRole('dialog', { name: 'Atualizar link original?' })
    await expect(card.getByRole('button', { name: 'Recarregar site' })).toBeEnabled()
    const more = card.getByRole('button', { name: 'Opções do site' })
    await more.click()
    await expect(card.getByRole('button', { name: 'Editar link original…' })).toBeVisible()
    await expect(update).toHaveCount(0)
    await page.keyboard.press('Escape')
    await address.fill(current)
    await address.press('Enter')
    await expect(address).toHaveValue(current)
    await expect(home).toBeEnabled()

    // O endereço digitado mas ainda não visitado não é o destino da atualização.
    await address.fill(local.url + '/rascunho')
    await address.click({ button: 'right' })
    await update.click()
    await expect(dialog).toContainText(original)
    await expect(dialog).toContainText(current)
    await expect(dialog).not.toContainText('/rascunho')
    await dialog.getByRole('button', { name: 'Cancelar' }).click()
    await expect(title).toHaveText(original)
    await expect(home).toBeEnabled()
    await more.click()
    await update.click()
    await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(title).toHaveText(original)

    await card.getByRole('button', { name: 'Tela cheia', exact: true }).click()
    await expect(card.getByRole('button', { name: 'Sair da tela cheia' })).toBeVisible()
    const browser = page.locator('.website-layer webview')
    await browser.click({ button: 'right', position: { x: 90, y: 80 } })
    await update.click()
    await dialog.getByRole('button', { name: 'Atualizar link', exact: true }).click()
    await expect(title).toHaveText(current)
    await expect(address).toHaveValue(current)
    await expect(home).toBeDisabled()
    await card.getByRole('button', { name: 'Voltar no site' }).click()
    await expect(address).toHaveValue(original)
    await home.click()
    await expect(address).toHaveValue(current)
    await card.getByRole('button', { name: 'Sair da tela cheia' }).click()
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false)
    await editor.press('Control+z')
    await expect(title).toHaveText(original)
    await expect(address).toHaveValue(current)
    await expect(home).toBeEnabled()
    await editor.press('Control+y')
    await expect(title).toHaveText(current)
    await expect(home).toBeDisabled()
    await card.getByRole('button', { name: 'Recolher site' }).click()
    await editor.press('Control+s')
    await expect.poll(() => page.evaluate(async () => {
      const api = window.desktop
      return (await api.readPage((await api.preferences()).lastPageId!)).markdown
    })).toContain('href="' + current + '"')
    await page.reload()
    await card.getByRole('button', { name: 'Abrir site na nota' }).click()
    await expect(address).toHaveValue(current)
    await expect(title).toHaveText(current)
  } finally { local.close() }
})

test('a roda sobre um site aberto pelo menu do link rola o site nos dois eixos sem mover a nota', async ({ app, page }) => {
  const local = await site()
  try {
    await page.setViewportSize({ width: 1320, height: 1000 })
    const url = local.url + '/rolagem'
    const editor = await paste(app, page, url)
    const link = editor.locator('a[href="' + url + '"]')
    await link.click({ button: 'right' })
    await page.getByRole('button', { name: 'Abrir site na nota' }).click()
    await expect(page.getByRole('button', { name: 'Recarregar site' })).toBeEnabled()
    const browser = page.locator('.website-layer webview')
    await browser.hover()
    const position = () => app.evaluate(async ({ webContents }) => {
      const guest = webContents.getAllWebContents().find(w => w.getType() === 'webview')!
      return await guest.executeJavaScript('({ x: scrollX, y: scrollY })') as { x: number; y: number }
    })
    const note = () => page.locator('.paper-scroll').evaluate(el => [el.scrollLeft, el.scrollTop])
    const before = await note()
    await page.mouse.wheel(0, 160)
    await expect.poll(async () => (await position()).y).toBeGreaterThan(0)
    await page.mouse.wheel(160, 0)
    await expect.poll(async () => (await position()).x).toBeGreaterThan(0)
    const center = await position()
    await page.keyboard.down('Shift')
    await expect(browser).toHaveCSS('pointer-events', 'none')
    await page.mouse.wheel(0, 180)
    await page.keyboard.up('Shift')
    await expect.poll(async () => (await position()).x).toBeGreaterThan(center.x)

    // The grips used to cover the middle of the vertical and horizontal
    // scrollbars even while they were transparent.
    const bounds = (await browser.boundingBox())!
    const grips = page.locator('.website-card .object-handle')
    await expect(grips).toHaveCount(3)
    for (const grip of await grips.all()) {
      const box = (await grip.boundingBox())!
      expect(box.y + box.height <= bounds.y || box.y >= bounds.y + bounds.height).toBe(true)
    }
    const side = (await page.locator('.website-card').boundingBox())!
    await page.mouse.move(bounds.x + bounds.width - 5, side.y + side.height / 2)
    await page.mouse.wheel(0, 160)
    await expect.poll(async () => (await position()).y).toBeGreaterThan(center.y)
    const bottom = await position()
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height - 5)
    await page.mouse.wheel(160, 0)
    await expect.poll(async () => (await position()).x).toBeGreaterThan(bottom.x)
    expect(await note()).toEqual(before)
  } finally { local.close() }
})

test('site em nota ampliada recupera clique e roda após interromper um ajuste ou perder a soltura de Shift', async ({ app, page }) => {
  const local = await site()
  try {
    await page.setViewportSize({ width: 1530, height: 1030 })
    await page.evaluate(async url => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      const figure = '<figure data-notarium="website" data-width="663" data-height="458"><a href="' + url + '">Teste</a></figure>'
      await api.savePage(id, 'Antes\n\n'.repeat(32) + figure + '\n\nDepois'.repeat(48), (await api.readPage(id)).revision)
      await api.setPreferences({ pageZoom: 140, pageWidth: 700, showPageOutline: true })
    }, local.url + '/aviso')
    await page.reload()
    const card = page.locator('.website-card')
    const browser = page.locator('.website-layer webview')
    await card.getByRole('button', { name: 'Abrir site na nota' }).click()
    await expect(card.getByRole('button', { name: 'Recarregar site' })).toBeEnabled()
    await card.evaluate(el => el.scrollIntoView({ block: 'center' }))
    const original = (await browser.boundingBox())!
    for (const selector of ['.website-card .resize-corner', '.page-width-handle.right']) {
      const handle = (await page.locator(selector).boundingBox())!
      const x = handle.x + handle.width * .75
      const y = selector.includes('corner') ? handle.y + handle.height * .75 : original.y + 140
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x - 120, y - 50, { steps: 6 })
      await expect.poll(async () => (await browser.boundingBox())!.width).toBeLessThan(original.width - 30)
      // The button may be released outside the application.
      await page.evaluate(() => window.dispatchEvent(new Event('blur')))
      await expect(browser).toHaveCSS('pointer-events', 'auto')
      await expect.poll(async () => (await browser.boundingBox())!.width).toBe(original.width)
      await page.mouse.up()
    }
    const missRelease = async () => {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.sendInputEvent({
        type: 'keyDown', keyCode: 'Shift', modifiers: ['shift'],
      }))
      await expect(browser).toHaveCSS('pointer-events', 'none')
    }
    const guest = () => app.evaluate(({ webContents }) => webContents.getAllWebContents()
      .find(w => w.getType() === 'webview')!.executeJavaScript('({scrollY, title:document.querySelector("button").textContent})'))
    const note = () => page.locator('.paper-scroll').evaluate(el => el.scrollTop)
    await card.evaluate(el => el.scrollIntoView({ block: 'center' }))
    const box = (await browser.boundingBox())!
    const before = await note()
    await page.mouse.move(box.x + 80, box.y + 120)
    await missRelease()
    await page.mouse.wheel(0, 210)
    await expect.poll(async () => (await guest()).scrollY).toBeGreaterThan(0)
    await expect(browser).toHaveCSS('pointer-events', 'auto')
    await missRelease()
    await page.mouse.move(box.x + box.width - 100, box.y + box.height - 40, { steps: 4 })
    await expect(browser).toHaveCSS('pointer-events', 'auto')
    await page.mouse.down()
    await page.mouse.up()
    await expect.poll(async () => (await guest()).title).toBe('Confirmado')
    expect(await note()).toBe(before)
  } finally { local.close() }
})

test('sair da tela cheia devolve a nota ao site, inclusive por Esc e ao recolher o cartão', async ({ app, page }) => {
  const local = await site()
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    const id = await page.evaluate(async url => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      const figure = '<figure data-notarium="website" data-height="300"><a href="' + url + '">Mapa</a></figure>'
      await api.savePage(id, 'Antes\n\n'.repeat(60) + figure + '\n\nDepois'.repeat(60), (await api.readPage(id)).revision)
      await api.setPreferences({ pageZoom: 140, rememberReadingPosition: true })
      return id
    }, local.url + '/rolagem')
    await page.reload()
    const card = page.locator('.website-card')
    const button = (name: string) => card.getByRole('button', { name, exact: true })
    const pane = page.locator('.paper-scroll')
    const top = () => pane.evaluate(el => el.scrollTop)
    await button('Abrir site na nota').click()
    await expect(button('Recarregar site')).toBeEnabled()
    await card.evaluate(el => {
      const pane = el.closest('.paper-scroll')!
      pane.scrollTop += el.getBoundingClientRect().top - pane.getBoundingClientRect().top - 58
    })
    const before = await top()
    expect(before).toBeGreaterThan(1000)
    const saved = () => page.evaluate(async id => (await window.desktop.preferences()).readingPositions[id]?.top, id)
    await expect.poll(saved).toBe(before)
    await button('Tela cheia').click()
    await expect(button('Sair da tela cheia')).toBeVisible()
    const browser = page.locator('.website-layer webview')
    await browser.hover()
    await page.mouse.wheel(0, 330)
    const siteTop = () => app.evaluate(({ webContents }) => webContents.getAllWebContents()
      .find(w => w.getType() === 'webview')!.executeJavaScript('scrollY'))
    await expect.poll(siteTop).toBeGreaterThan(0)
    // Flush the pending reading-position save while the note has no scroll range.
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    expect(await saved()).toBe(before)
    // On Wayland the last resize can arrive after the fullscreen event.
    await page.setViewportSize({ width: 1520, height: 980 })
    await button('Sair da tela cheia').click()
    await expect(button('Tela cheia')).toBeVisible()
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect.poll(top).toBe(before)
    expect(await siteTop()).toBeGreaterThan(0)

    // Only the caption and the beginning of the viewport are visible on entry.
    await card.evaluate(el => {
      const pane = el.closest('.paper-scroll')!
      pane.scrollTop += el.getBoundingClientRect().top - pane.getBoundingClientRect().bottom + 140
    })
    await button('Tela cheia').click()
    await expect(button('Sair da tela cheia')).toBeVisible()
    await browser.click({ position: { x: 80, y: 50 } })
    await page.keyboard.press('Escape')
    await expect(button('Tela cheia')).toBeVisible()
    await expect.poll(() => card.evaluate(el => {
      const pane = el.closest('.paper-scroll')!.getBoundingClientRect()
      const box = el.getBoundingClientRect()
      return Math.abs(box.top + box.height / 2 - pane.top - pane.height / 2)
    })).toBeLessThan(2)
    const centered = await top()
    await button('Tela cheia').click()
    await expect(button('Sair da tela cheia')).toBeVisible()
    await button('Recolher site').click()
    await expect(browser).toHaveCount(0)
    await expect.poll(top).toBe(centered)
  } finally { local.close() }
})

test('a preferência da nota incorpora site na colagem e conserva PDF como link até a conversão manual', async ({ app, page }) => {
  const local = await site()
  try {
    await page.evaluate(async () => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      await api.setPreferences({ pageEmbedOverrides: { [id]: { pasteWebsiteCards: true, pastePdfCards: false } } })
    })
    await page.reload()
    const editor = await paste(app, page, local.url + '/inicio')
    await expect(page.locator('.website-layer webview')).toBeVisible()
    await expect.poll(() => local.hits).toContain('/inicio')
    await editor.getByRole('button', { name: 'Recolher site' }).click()
    await editor.fill('')
    const dialog = page.getByRole('dialog', { name: 'Remover 1 item da nota?' })
    await expect(dialog).toContainText('1 site')
    await dialog.getByRole('button', { name: 'Remover', exact: true }).click()
    await expect(editor.locator('figure.website-card')).toHaveCount(0)
    const pdf = local.url + '/aula.pdf'
    await paste(app, page, pdf)
    const link = editor.locator('a[href="' + pdf + '"]')
    await expect(link).toBeVisible()
    expect(local.hits).not.toContain('/aula.pdf')
    await link.click({ button: 'right' })
    await page.getByRole('button', { name: 'Exibir documento na nota' }).click()
    const card = editor.locator('.document-file')
    await expect(currentPdfPage(card).locator('canvas')).toBeVisible()
    await card.locator('figcaption > strong').click({ button: 'right' })
    await page.getByRole('button', { name: 'Exibir em tela cheia' }).click()
    await card.getByRole('button', { name: 'Próxima página' }).click()
    await card.getByRole('button', { name: 'Sair da tela cheia' }).click()
    await expect(card.getByRole('spinbutton')).toHaveValue('2')
    await card.locator('figcaption > strong').click({ button: 'right' })
    await page.getByRole('button', { name: 'Mostrar como link', exact: true }).click()
    await expect(link).toBeVisible()
  } finally { local.close() }
})

test('a alça lateral do site recolhido ajusta só a largura e conserva a altura da navegação sem carregar o site', async ({ page }) => {
  const local = await site()
  try {
    await page.evaluate(async url => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      const card = '<figure data-notarium="website" data-width="678" data-height="340"><a href="' + url + '">' + url + '</a></figure>'
      await api.savePage(id, card, (await api.readPage(id)).revision)
    }, local.url + '/inicio')
    await page.reload()
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    const card = editor.locator('figure.website-card')
    const browser = page.locator('.website-layer webview')
    await expect(card).toHaveCSS('width', '678px')
    await expect(card).toHaveClass(/link-counted-card/)
    await card.hover()
    await expect(card.getByRole('slider')).toHaveCount(1)
    const grip = card.getByRole('slider', { name: 'Largura do site' })
    await expect(grip).toHaveCSS('opacity', '1')
    const minimum = Number(await grip.getAttribute('aria-valuemin'))
    expect(minimum).toBeGreaterThan(320)
    expect(minimum).toBeLessThan(560)
    const rect = (await grip.boundingBox())!
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - 420, y)
    await expect(card).toHaveCSS('width', minimum + 'px')
    await expect(card.locator('.resize-measure')).toHaveText(minimum + ' px')
    const title = (await card.locator('strong').boundingBox())!
    const open = (await card.getByRole('button', { name: 'Abrir site na nota' }).boundingBox())!
    expect(open.y + open.height / 2).toBeCloseTo(title.y + title.height / 2, 0)
    expect(open.x).toBeGreaterThan(title.x + title.width)
    expect(parseFloat(await card.locator('.media-file-actions').evaluate(el => getComputedStyle(el).marginInlineStart))).toBeLessThan(1)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(card).toHaveCSS('width', '678px')
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - 170, y + 25, { steps: 5 })
    await expect(card).toHaveCSS('width', '508px')
    await page.mouse.up()
    await expect(grip).toHaveAttribute('aria-valuenow', '508')
    await page.keyboard.press('Control+z')
    await expect(card).toHaveCSS('width', '678px')
    await editor.press('Control+y')
    await expect(card).toHaveCSS('width', '508px')
    await editor.press('Control+s')
    await expect.poll(() => page.evaluate(async () => {
      const api = window.desktop
      return (await api.readPage((await api.preferences()).lastPageId!)).markdown
    })).toContain('data-width="508" data-height="340"')
    await page.reload()
    await expect(card).toHaveCSS('width', '508px')
    await expect(browser).toHaveCount(0)
    expect(local.hits).toEqual([])
    await card.getByRole('button', { name: 'Abrir site na nota' }).click()
    await expect(card.getByRole('button', { name: 'Recarregar site' })).toBeEnabled()
    await expect(card).toHaveCSS('width', '508px')
    await expect(card.locator('.website-viewport')).toHaveCSS('height', '340px')
    await card.getByRole('button', { name: 'Recolher site' }).click()
    await expect(browser).toHaveCount(0)
    await expect(card).toHaveCSS('width', '508px')
    await expect(card.getByRole('slider')).toHaveCount(1)
    await card.locator('strong').click({ button: 'right' })
    await resizeAction(page, 'Restaurar tamanho automático')
    await expect(card).toHaveCSS('width', '560px')
  } finally { local.close() }
})

test('o mínimo do site recolhido acompanha a URL e os controles cabem em uma linha mesmo na nota estreita', async ({ page }) => {
  const url = 'https://example.org/'
  const long = url + 'caminho/'.repeat(24)
  await page.evaluate(async links => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const cards = links.map(href => '<figure data-notarium="website" data-width="620"><a href="' + href + '">' + href + '</a></figure>')
    await api.savePage(id, cards.join('\n\n'), (await api.readPage(id)).revision)
  }, [url, long])
  await page.reload()
  const cards = page.locator('.website-card')
  await expect(page.locator('.website-card.link-counted-card')).toHaveCount(2)
  const first = cards.first(), second = cards.last()
  const slider = first.getByRole('slider', { name: 'Largura do site' })
  await slider.press('Home')
  const width = Number(await slider.getAttribute('aria-valuemin'))
  expect(width).toBeGreaterThan(320)
  expect(width).toBeLessThan(560)
  await expect(first).toHaveCSS('width', width + 'px')
  expect(await first.locator('strong').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await second.getByRole('slider', { name: 'Largura do site' }).press('Home')
  await expect(second).toHaveCSS('width', '560px')
  await expect(second.locator('strong')).toHaveAttribute('title', long)
  expect(await second.locator('strong').evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  await first.locator('strong').click({ button: 'right' })
  await resizeAction(page, 'Tamanho do objeto…')
  const dialog = page.getByRole('dialog', { name: 'Tamanho do objeto' })
  await dialog.getByRole('spinbutton', { name: 'Largura', exact: true }).fill('320')
  await dialog.getByRole('button', { name: 'Aplicar' }).click()
  await expect(first).toHaveCSS('width', width + 'px')
  const paper = page.locator('.paper')
  await paper.evaluate(el => { el.style.width = '320px' })
  await expect(first.getByRole('button', { name: 'Abrir site na nota' })).toBeVisible()
  await expect(first.getByRole('slider')).toHaveCount(0)
  for (const card of [first, second]) {
    const title = (await card.locator('strong').boundingBox())!
    const bounds = (await card.boundingBox())!
    expect(bounds.width).toBeLessThanOrEqual(320)
    const right = bounds.x + bounds.width
    expect(title.width).toBeGreaterThan(45)
    for (const name of ['Abrir site na nota', 'Tela cheia', 'Abrir no navegador']) {
      const button = (await card.getByRole('button', { name, exact: true }).boundingBox())!
      expect(button.y + button.height / 2).toBeCloseTo(title.y + title.height / 2, 0)
      expect(button.x + button.width).toBeLessThan(right)
    }
  }
  await paper.evaluate(el => { el.style.width = '' })
  await expect(first).toHaveCSS('width', width + 'px')
  await expect(slider).toHaveAttribute('aria-valuemin', String(width))
  await expect(page.locator('webview')).toHaveCount(0)
})

test('o tamanho do site sobrevive à navegação, à tela cheia e à reabertura sem afetar o outro cartão', async ({ app, page }) => {
  const local = await site()
  try {
    const url = local.url + '/inicio'
    await page.evaluate(async url => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      const { revision } = await api.readPage(id)
      const card = '<figure data-notarium="website"><a href="' + url + '">Guia</a></figure>'
      await api.savePage(id, card + '\n\n' + card + '\n', revision)
    }, url)
    await page.reload()
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    const cards = page.locator('figure.website-card')
    const card = cards.first()
    const open = card.getByRole('button', { name: 'Abrir site na nota' })
    const browser = page.locator('.website-layer webview')
    await expect(card).toHaveCSS('width', '560px')
    const paper = page.locator('.paper')
    await paper.evaluate(el => { el.style.width = '440px' })
    const narrow = (await editor.boundingBox())!.width
    expect(narrow).toBeLessThan(560)
    expect((await card.boundingBox())!.width).toBeCloseTo(narrow, 0)
    await paper.evaluate(el => { el.style.width = '' })
    await expect(card).toHaveCSS('width', '560px')
    await open.click()
    await expect(card.getByRole('button', { name: 'Abrir no navegador' })).toHaveAttribute('title', 'Abrir no navegador padrão do sistema')
    await expect(card.getByRole('button', { name: 'Recarregar site' })).toBeEnabled()
    expect((await card.boundingBox())!.width).toBeCloseTo((await editor.boundingBox())!.width, 0)
    const full = (await browser.boundingBox())!
    await browser.click({ position: { x: 30, y: 15 } })
    const address = card.getByRole('textbox', { name: 'Endereço do site' })
    await expect(address).toHaveValue(local.url + '/outra')
    await browser.click({ button: 'right', position: { x: 90, y: 80 } })
    await resizeAction(page, 'Reduzir largura à metade')
    const half = (await browser.boundingBox())!
    expect(Math.abs(half.width - full.width / 2)).toBeLessThan(2)
    expect(Math.abs(half.height - full.height / 2)).toBeLessThan(1)
    await expect(address).toHaveValue(local.url + '/outra')
    await expect(card.getByRole('button', { name: 'Voltar no site' })).toBeEnabled()
    await card.getByRole('button', { name: 'Tela cheia', exact: true }).click()
    await expect.poll(async () => (await browser.boundingBox())!.width).toBeGreaterThan(full.width)
    await card.getByRole('button', { name: 'Sair da tela cheia' }).click()
    await expect.poll(async () => (await browser.boundingBox())!.width).toBe(half.width)
    await editor.press('Control+z')
    await expect.poll(async () => (await browser.boundingBox())!.width).toBe(full.width)
    await editor.press('Control+Shift+z')
    await expect(address).toHaveValue(local.url + '/outra')
    expect(local.hits.filter(url => url === '/outra')).toHaveLength(1)
    await editor.press('Control+s')
    await expect.poll(() => page.evaluate(async () => {
      const api = window.desktop
      return (await api.readPage((await api.preferences()).lastPageId!)).markdown.split('data-half-size="true"').length
    })).toBe(2)
    await page.reload()
    await expect(open).toBeVisible()
    await expect(browser).toHaveCount(0)
    await expect(cards.last()).not.toHaveAttribute('data-half-size')
    // The citation count reserves space in the caption after the note loads.
    await expect(card).toHaveClass(/link-counted-card/)
    const available = (await editor.boundingBox())!.width
    const collapsed = (await card.boundingBox())!.width
    expect(collapsed).toBeGreaterThanOrEqual(available / 2 - 1)
    const side = card.getByRole('slider', { name: 'Largura do site' })
    await side.press('Shift+ArrowLeft')
    await expect(card).toHaveCSS('width', Math.round(collapsed - 10) + 'px')
    await editor.press('Control+z')
    await expect(card).toHaveAttribute('data-half-size', '')
    await card.locator('strong').click({ button: 'right' })
    await resizeAction(page, 'Restaurar largura total')
    await expect(browser).toHaveCount(0)
    expect((await card.boundingBox())!.width).toBeCloseTo(available, 0)
    await open.click()
    await expect.poll(async () => (await browser.boundingBox())!.width).toBe(full.width)
  } finally { local.close() }
})

test('a meia largura do PDF preserva a página atual e pode ser escolhida antes de abrir', async ({ app, page }) => {
  // Keep this landscape PDF taller than the 65vh preview limit at both
  // widths, so we compare viewport heights, not the navigation toolbar.
  await page.setViewportSize({ width: 1440, height: 760 })
  const local = await site()
  try {
    const editor = await paste(app, page, local.url + '/aula.pdf')
    const card = editor.locator('figure.document-file')
    const preview = card.locator('.document-preview')
    const open = card.getByRole('button', { name: /Abrir PDF na nota/ })
    await expect(card.getByRole('button', { name: /Abrir link/ })).toHaveAttribute('title', 'Abrir PDF no navegador padrão do sistema')
    await card.locator('figcaption > strong').click({ button: 'right' })
    await expect(page.getByRole('button', { name: 'Abrir no aplicativo padrão' })).toHaveAttribute('title', 'Abrir PDF no aplicativo padrão do sistema')
    await resizeAction(page, 'Reduzir largura à metade')
    expect(local.hits).toEqual([])
    await open.click()
    const current = currentPdfPage(preview)
    await expect(current.locator('canvas')).toBeVisible()
    const half = (await preview.boundingBox())!
    await preview.getByRole('button', { name: 'Próxima página' }).click()
    await expect(current.getByText('Orbita 2', { exact: true })).toBeAttached()
    await current.locator('.pdf-text-layer').click({ button: 'right', position: { x: 55, y: 90 } })
    await resizeAction(page, 'Restaurar largura total')
    await expect(preview.getByRole('spinbutton')).toHaveValue('2')
    const full = (await preview.boundingBox())!
    expect(Math.abs(half.width - full.width / 2)).toBeLessThan(2)
    expect(Math.abs(half.height - full.height / 2)).toBeLessThan(1)
    expect(local.hits.filter(url => url === '/aula.pdf')).toHaveLength(1)
    await editor.press('Control+z')
    await expect(preview.getByRole('spinbutton')).toHaveValue('2')
    await editor.press('Control+s')
    await expect.poll(() => page.evaluate(async () => {
      const api = window.desktop
      return (await api.readPage((await api.preferences()).lastPageId!)).markdown
    })).toContain('data-half-size="true"')
    await page.reload()
    await open.click()
    await expect(current.locator('canvas')).toBeVisible()
    expect((await preview.boundingBox())!.width).toBe(half.width)
  } finally { local.close() }
})

test('editar, recuar e redimensionar preserva a sessão do site e a página do PDF', async ({ app, page }) => {
  const local = await site()
  try {
    await page.evaluate(async url => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      const site = '<figure data-notarium="website"><a href="' + url + '/inicio">Guia</a></figure>'
      const pdf = '<figure data-notarium="document"><a href="' + url + '/aula.pdf">Livro</a></figure>'
      await api.savePage(id, ['Antes', site, pdf, 'Depois'].join('\n\n'), (await api.readPage(id)).revision)
    }, local.url)
    await page.reload()
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    const siteCard = editor.locator('.website-card')
    const pdfCard = editor.locator('.document-file')
    const browser = page.locator('.website-layer webview')
    const guest = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().find(w => w.getType() === 'webview')?.id)
    await siteCard.getByRole('button', { name: 'Abrir site na nota' }).click()
    await siteCard.getByRole('button', { name: 'Recarregar site' }).waitFor()
    await expect(siteCard.getByRole('button', { name: 'Recarregar site' })).toBeEnabled()
    const first = await guest()
    expect(first).toBeDefined()
    await pdfCard.getByRole('button', { name: /Abrir PDF na nota/ }).click()
    await pdfCard.getByRole('button', { name: 'Próxima página' }).click()
    const number = pdfCard.getByRole('spinbutton')
    for (const [card, name] of [[siteCard, 'site'], [pdfCard, 'PDF']] as const) {
      await card.locator('figcaption > strong').click({ button: 'right' })
      await resizeAction(page, 'Tamanho do objeto…')
      const dialog = page.getByRole('dialog', { name: 'Tamanho do objeto' })
      await expect(dialog.getByRole('button', { name: '25%' })).toHaveCount(0)
      await expect(dialog.getByRole('button', { name: '50%' })).toHaveAttribute(
        'title', new RegExp('largura disponível.*área de visualização do ' + name + '.*zoom'))
      await dialog.getByRole('spinbutton', { name: 'Largura', exact: true }).fill('440')
      await dialog.getByRole('spinbutton', { name: 'Altura', exact: true }).fill('300')
      await dialog.getByRole('button', { name: 'Aplicar' }).click()
      await expect.poll(async () => (await card.boundingBox())!.width).toBe(440)
      const viewport = card.locator('.website-viewport, .document-preview')
      await expect.poll(async () => (await viewport.boundingBox())!.height).toBe(300)
      const grip = card.getByRole('slider', { name: 'Tamanho do ' + name })
      await grip.scrollIntoViewIfNeeded()
      const rect = (await grip.boundingBox())!
      const x = rect.x + rect.width * .75
      const y = rect.y + rect.height * .75
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 22, y - 35, { steps: 5 })
      await page.mouse.up()
      await expect.poll(async () => Math.round((await card.boundingBox())!.width)).toBe(462)
      await expect.poll(async () => Math.round((await viewport.boundingBox())!.height)).toBe(265)
      await card.locator('figcaption > strong').click()
      for (const key of ['Tab', 'Tab', 'Shift+Tab', 'Alt+ArrowDown', 'Alt+ArrowUp', 'Shift+Tab']) {
        await page.keyboard.press(key)
        await expect(number).toHaveValue('2')
        expect(await guest()).toBe(first)
        await expect.poll(async () => Math.round((await browser.boundingBox())!.x)).toBe(
          Math.round((await siteCard.locator('.website-viewport').boundingBox())!.x))
      }
    }
    await editor.press('Control+s')
    await expect.poll(() => page.evaluate(async () => {
      const api = window.desktop
      return (await api.readPage((await api.preferences()).lastPageId!)).markdown
    })).toContain('data-width="462" data-height="265"')
    for (const card of [siteCard, pdfCard]) {
      await card.locator('figcaption > strong').click({ button: 'right' })
      await resizeAction(page, 'Restaurar tamanho automático')
      await expect.poll(async () => Math.round((await card.boundingBox())!.width)).not.toBe(462)
      await expect(number).toHaveValue('2')
      expect(await guest()).toBe(first)
    }
    expect(local.hits.filter(url => url === '/aula.pdf')).toHaveLength(1)
    expect(local.hits.filter(url => url === '/inicio')).toHaveLength(1)
  } finally { local.close() }
})

test('o submenu do site em tela cheia abre o ajuste de tamanho da nota sem reiniciar a navegação', async ({ app, page }) => {
  const local = await site()
  try {
    const url = local.url + '/inicio'
    const editor = await paste(app, page, url)
    await editor.locator('a[href="' + url + '"]').click({ button: 'right' })
    await page.getByRole('button', { name: 'Abrir site na nota' }).click()
    const card = editor.locator('.website-card')
    const browser = page.locator('.website-layer webview')
    await expect(card.getByRole('button', { name: 'Recarregar site' })).toBeEnabled()
    await card.getByRole('button', { name: 'Tela cheia', exact: true }).click()
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true)
    await browser.click({ button: 'right', position: { x: 90, y: 90 } })
    await resizeAction(page, 'Tamanho do objeto…')
    const dialog = page.getByRole('dialog', { name: 'Tamanho do objeto' })
    await expect(dialog).toBeVisible()
    expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false)
    await dialog.getByRole('spinbutton', { name: 'Largura', exact: true }).fill('444')
    await dialog.getByRole('button', { name: 'Aplicar' }).click()
    await expect.poll(async () => Math.round((await card.boundingBox())!.width)).toBe(444)
    expect(local.hits.filter(value => value === '/inicio')).toHaveLength(1)
  } finally { local.close() }
})
