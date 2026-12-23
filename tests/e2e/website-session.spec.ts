import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { websitePartition } from '../../src/shared/website'
import { expect, test } from './electronFixture'

test('a troca encerra o site e limpa seus cookies antes de exibir a outra biblioteca', async ({ app, page }) => {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'origem=primeira' }).end('<p>Leitura</p>')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/'
    await page.evaluate(async url => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      const card = '<figure data-notarium="website"><a href="' + url + '">Guia</a></figure>'
      await api.savePage(id, card, (await api.readPage(id)).revision)
    }, url)
    await page.reload()
    await page.getByRole('button', { name: 'Abrir site na nota' }).click()
    await expect(page.getByRole('button', { name: 'Recarregar site' })).toBeEnabled()
    const cookies = () => app.evaluate(({ session }, partition) =>
      session.fromPartition(partition).cookies.get({ name: 'origem' }), websitePartition)
    await expect.poll(cookies).toHaveLength(1)

    const events = await app.evaluateHandle(({ app, BrowserWindow, webContents }) => {
      const order: string[] = []
      const guest = webContents.getAllWebContents().find(view => view.getType() === 'webview')!
      guest.once('destroyed', () => order.push('site encerrado'))
      BrowserWindow.getAllWindows()[0].once('closed', () => order.push('origem fechada'))
      app.once('browser-window-created', (_event, next) => {
        next.once('show', () => order.push('destino visível'))
      })
      return order
    })
    await page.getByRole('button', { name: 'Alternar biblioteca · Minha biblioteca' }).click()
    await page.getByRole('button', { name: 'Nova biblioteca…' }).click()
    await page.getByRole('textbox', { name: 'Nome da biblioteca' }).fill('Consulta')
    const [next] = await Promise.all([
      app.waitForEvent('window'),
      page.getByRole('button', { name: 'Criar', exact: true }).click(),
    ])
    await expect(next.getByRole('button', { name: 'Alternar biblioteca · Consulta' })).toBeVisible()
    await expect.poll(() => events.jsonValue()).toEqual(['site encerrado', 'destino visível', 'origem fechada'])
    expect(await cookies()).toEqual([])
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
