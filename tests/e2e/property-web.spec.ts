import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
import { expect, launch, test } from './studyFixture'

async function prepare(page: Page, value: string, mark?: number) {
  const id = await page.evaluate(async ({ value, mark }) => {
    const api = window.desktop
    const pageId = (await api.preferences()).lastPageId!
    await api.updateHeaders((await api.headers()).revision, {
      type: 'page', pageId, layout: { fields: [
        { kind: 'name' }, { kind: 'url', name: 'Fonte', title: 'Material da aula', value, display: 'link', mark },
      ] },
    })
    return pageId
  }, { value, mark })
  await page.reload()
  const open = page.getByRole('button', { name: 'Abrir Fonte', exact: true })
  await expect(open).toBeVisible()
  const panel = page.getByRole('complementary', { name: 'Leitor lateral' })
  const close = panel.getByRole('button', { name: 'Fechar leitor' })
  const saved = () => page.evaluate(async id => {
    return (await window.desktop.headers()).pages[id].fields.find(field => 'name' in field && field.name === 'Fonte')
  }, id)
  return { open, panel, close, saved }
}

test('uma propriedade de site navega isolada e conserva a origem até confirmar a substituição', async ({ app, page }) => {
  const hits: string[] = []
  const server = createServer((request, response) => {
    hits.push(request.url!)
    response.writeHead(200, { 'Content-Type': 'text/html', 'X-Frame-Options': 'DENY' })
      .end('<!doctype html><title>Aula</title><a href="/segunda">Continuar</a>')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const host = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const original = host + '/primeira'
    const next = host + '/segunda'
    const { open, panel, close, saved } = await prepare(page, original)
    expect(hits).toEqual([])
    await open.click()
    const address = panel.getByRole('textbox', { name: 'Endereço do site' })
    await expect(panel.locator('webview')).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Recarregar site' })).toBeEnabled()
    await expect(address).toHaveValue(original)
    expect(await app.evaluate(async ({ webContents, session }) => {
      const guest = webContents.getAllWebContents().find(w => w.getType() === 'webview')!
      return { isolated: guest.session !== session.defaultSession, persistent: guest.session.isPersistent(),
        globals: await guest.executeJavaScript('[typeof window.desktop, typeof require, typeof process]') }
    })).toEqual({ isolated: true, persistent: false, globals: ['undefined', 'undefined', 'undefined'] })
    await address.fill('file:///tmp/arquivo')
    await address.press('Enter')
    await expect(panel.getByRole('status')).toContainText('HTTP ou HTTPS')
    await address.fill(next)
    await address.press('Enter')
    await expect(panel.getByRole('button', { name: 'Voltar no site' })).toBeEnabled()
    await expect(address).toHaveValue(next)
    const update = panel.getByRole('button', { name: 'Atualizar link original…' })
    await update.click()
    const dialog = page.getByRole('dialog', { name: 'Atualizar link original?' })
    await expect(dialog).toContainText(original)
    await expect(dialog).toContainText(next)
    await dialog.getByRole('button', { name: 'Cancelar' }).click()
    await close.click()
    await expect(panel).toHaveCount(0)
    expect(await saved()).toMatchObject({ value: original })
    await open.click()
    await expect(address).toHaveValue(original)
    await expect(panel.getByRole('button', { name: 'Recarregar site' })).toBeEnabled()
    await address.fill(next)
    await panel.getByRole('button', { name: 'Ir para o endereço' }).click()
    await update.click()
    await dialog.getByRole('button', { name: 'Atualizar link', exact: true }).click()
    await expect.poll(saved).toMatchObject({ value: next, title: 'Material da aula' })
    await page.reload()
    await open.click()
    await expect(address).toHaveValue(next)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('o instante marcado reabre no player do YouTube e no pedido de episódio ao Spotify', async ({ dataDir }) => {
  const app = await launch(dataDir, ['--host-resolver-rules=MAP * ~NOTFOUND'])
  try {
    const page = await app.firstWindow()
    await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' })).toBeVisible()
    await page.route('https://www.youtube.com/iframe_api', route =>
      route.fulfill({ contentType: 'application/javascript', body: 'void 0' }))
    await page.route('https://www.youtube-nocookie.com/embed/**', route =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Aula</title>' }))
    const video = await prepare(page, 'https://youtu.be/M7lc1UVf-VE', 12)
    await video.open.click()
    const frame = video.panel.locator('iframe')
    await expect(frame).toHaveAttribute('src', /^folio-player:\/\/youtube\/player\.html\?video=M7lc1UVf-VE&start=12&/)
    await video.panel.getByRole('textbox', { name: 'Instante' }).fill('02:45')
    await video.panel.getByRole('button', { name: 'Marcar instante' }).click()
    await expect.poll(video.saved).toMatchObject({ mark: 165 })
    await expect(frame).toHaveAttribute('src', /start=12&/)
    await video.close.click()
    await video.open.click()
    await expect(frame).toHaveAttribute('src', /start=165&/)
    await video.close.click()
    const episode = '7makk4oTQel546B0PZlDM5'
    const podcast = await prepare(page, 'https://open.spotify.com/episode/' + episode + '?t=191', 510)
    await podcast.open.click()
    await expect(podcast.panel.locator('webview')).toHaveJSProperty('src', 'https://open.spotify.com/embed/episode/' + episode + '?t=510')
    await expect(podcast.panel.getByRole('button', { name: 'Abrir no navegador' })).toHaveAttribute('title',
      'https://open.spotify.com/episode/' + episode + '?t=510')
    await podcast.panel.getByRole('button', { name: 'Remover marca' }).click()
    await expect.poll(podcast.saved).not.toHaveProperty('mark', 510)
    await podcast.panel.getByRole('button', { name: 'Voltar a 03:11' }).click()
    await expect(podcast.panel.locator('webview')).toHaveJSProperty('src', 'https://open.spotify.com/embed/episode/' + episode + '?t=191')
    await podcast.close.click()
    await podcast.open.click()
    await expect(podcast.panel.locator('webview')).toHaveJSProperty('src', 'https://open.spotify.com/embed/episode/' + episode + '?t=191')
  } finally {
    await app.close()
  }
})
