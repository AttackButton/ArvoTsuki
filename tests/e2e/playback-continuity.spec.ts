import { mediaPath } from '../synthetic/paths'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { openTreeNoteInNewTab } from './tree'

const note = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
async function continuity(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByRole('searchbox').fill('continuidade')
  await expect(dialog.getByRole('switch')).toHaveCount(7)
  return dialog
}

test('as abas preservam a página do PDF e a navegação do site de forma independente', async ({ app, page }) => {
  const pdf = await readFile(mediaPath('duas-paginas.pdf'))
  const hits: string[] = []
  const server = createServer((req, res) => {
    hits.push(req.url!)
    if (req.url === '/a.pdf') res.writeHead(200, { 'Content-Type': 'application/pdf' }).end(pdf)
    else res.writeHead(200, { 'Content-Type': 'text/html' }).end('<input value="original">')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  try {
    await page.evaluate(async host => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      const md = 'Antes\n\n<figure data-notarium="document"><a href="' + host + '/a.pdf">Livro</a></figure>\n\n' +
        '<figure data-notarium="website"><a href="' + host + '/inicio">Manual</a></figure>\n'
      await api.savePage(id, md, (await api.readPage(id)).revision)
    }, host)
    await page.reload()
    const editor = note(page)
    await editor.getByRole('button', { name: /Abrir PDF na nota/ }).click()
    await editor.getByRole('button', { name: 'Próxima página' }).click()
    const number = editor.getByRole('spinbutton')
    await expect(number).toHaveValue('2')
    await editor.getByRole('button', { name: 'Abrir site na nota' }).click()
    await expect(editor.getByRole('button', { name: 'Recarregar site' })).toBeEnabled()
    const address = editor.getByRole('textbox', { name: 'Endereço do site' })
    await address.fill(host + '/leitura')
    await address.press('Enter')
    await expect(address).toHaveValue(host + '/leitura')
    const guest = () => app.evaluate(({ webContents }) =>
      webContents.getAllWebContents().find(item => item.getType() === 'webview')?.id)
    const initial = await guest()
    expect(initial).toBeDefined()
    await editor.getByText('Antes', { exact: true }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Nova linha')
    await expect(editor).toContainText('Nova linha')
    await expect(number).toHaveValue('2')
    expect(await guest()).toBe(initial)
    await openTreeNoteInNewTab(page, 'ArcoVerde')
    await expect(number).toHaveCount(0)
    await expect(address).toHaveCount(0)
    expect(await guest()).toBe(initial)
    const back = page.getByRole('tab', { name: /Artigo 5º$/ })
    await back.click()
    await expect(number).toHaveValue('2')
    await expect(address).toHaveValue(host + '/leitura')
    expect(await guest()).toBe(initial)
    expect(hits.filter(path => path === '/leitura')).toHaveLength(1)
    expect(hits.filter(path => path === '/a.pdf')).toHaveLength(1)
    const dialog = await continuity(page)
    for (const toggle of await dialog.getByRole('switch', { name: /^(Manter|Continuar)/ }).all()) await expect(toggle).toBeChecked()
    await expect(dialog.getByRole('switch', { name: /Reproduzir todos/ })).not.toBeChecked()
    await dialog.getByRole('switch', { name: /sites/ }).uncheck()
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
    const other = page.getByRole('tab', { name: 'ArcoVerde' })
    await other.click()
    await expect.poll(guest).toBeUndefined()
    await back.click()
    await expect(number).toHaveValue('2')
    await expect(address).toHaveCount(0)
    await other.click()
    await continuity(page)
    await expect(dialog.getByRole('switch', { name: /sites/ })).not.toBeChecked()
    await dialog.getByRole('switch', { name: /PDFs/ }).uncheck()
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
    await back.click()
    await expect(editor.getByRole('button', { name: /Abrir PDF na nota/ })).toBeVisible()
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('o vídeo segue tocando entre abas e o interruptor desativado pausa sem recolher', async ({ page }) => {
  const editor = note(page)
  await editor.fill('Antes')
  await editor.press('Control+End')
  await editor.press('Enter')
  await editor.evaluate((el, data) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([Uint8Array.from(atob(data), s => s.charCodeAt(0))], 'Vídeo.mp4', { type: 'video/mp4' }))
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }))
  }, (await readFile(mediaPath('playback/video.mp4'))).toString('base64'))
  await editor.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const video = page.locator('.media-file video')
  await expect(video).toHaveJSProperty('paused', false)
  await video.evaluate(el => { el.dataset.initial = 'sim' })
  await editor.getByText('Antes', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Nova linha')
  await expect(editor).toContainText('Nova linha')
  await expect(video).toHaveJSProperty('paused', false)
  await expect(video).toHaveAttribute('data-initial', 'sim')
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(video).toBeHidden()
  await expect(video).toHaveJSProperty('paused', false)
  await expect(video).toHaveAttribute('data-initial', 'sim')
  const time = () => video.evaluate((el: HTMLVideoElement) => el.currentTime)
  const before = await time()
  await expect.poll(time).not.toBe(before)
  const dialog = await continuity(page)
  await dialog.getByRole('switch', { name: /MP4/ }).uncheck()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(video).toHaveJSProperty('paused', true)
  const pausedAt = await time()
  await page.getByRole('tab', { name: /Artigo 5º$/ }).click()
  await expect(video).toBeVisible()
  await expect(video).toHaveJSProperty('paused', true)
  await expect(video).toHaveAttribute('data-initial', 'sim')
  expect(await time()).toBeCloseTo(pausedAt, 2)
})
