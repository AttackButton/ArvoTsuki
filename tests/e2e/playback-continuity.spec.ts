import { mediaPath } from '../synthetic/paths'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow } from './tree'
import { minimizeAndRestore } from './window-visibility'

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

async function attachVideo(page: Page, autoplay = false) {
  const ref = await page.evaluate(async ({ path, autoplay }) => {
    const api = window.desktop
    const file = await api.importMedia(path)
    const id = (await api.preferences()).lastPageId!
    const figure = '<figure data-notarium="media"><a href="' + file.src + '">Aula</a></figure>'
    await api.savePage(id, figure, (await api.readPage(id)).revision)
    if (autoplay) await api.setPreferences({ localMediaMode: 'auto' })
    return file
  }, { path: mediaPath('playback/video.mp4'), autoplay })
  await page.reload()
  return ref
}

test('o painel retoma o vídeo pausado na aba oculta ou na nota conforme a continuidade', async ({ page }) => {
  await attachVideo(page, true)
  const video = page.locator('.media-file video')
  const time = () => video.evaluate((el: HTMLVideoElement) => el.currentTime)
  const original = page.getByRole('tab', { name: /Artigo 5º$/ })
  const other = page.getByRole('tab', { name: 'ArcoVerde' })
  const panel = page.getByRole('dialog', { name: 'Mídias abertas' })
  const button = (name: string) => panel.getByRole('button', { name, exact: true })
  async function openPanel() {
    await page.getByRole('button', { name: 'Exibir', exact: true }).click()
    await page.getByRole('button', { name: /^Mídias abertas/ }).click()
    await expect(button('Ir para Aula')).toContainText('Pausado')
  }

  await expect(video).toHaveJSProperty('paused', false)
  await video.evaluate(async (el: HTMLVideoElement) => {
    el.playbackRate = .25
    el.currentTime = .8
    await new Promise(resolve => el.addEventListener('seeked', resolve, { once: true }))
  })
  await video.click()
  await expect(video).toHaveJSProperty('paused', true)
  const pausedAt = await time()
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await openPanel()
  await expect(button('Retomar todas')).toBeEnabled()
  expect(await time()).toBeCloseTo(pausedAt, 2)
  await button('Retomar Aula').click()
  await expect(video).toHaveJSProperty('paused', false)
  await expect(other).toHaveAttribute('aria-selected', 'true')
  await expect(video).toBeHidden()
  expect(await time()).toBeGreaterThanOrEqual(pausedAt)
  await expect.poll(time).toBeGreaterThan(pausedAt)
  await button('Pausar Aula').click()
  await expect(video).toHaveJSProperty('paused', true)
  const pausedAgain = await time()
  await page.keyboard.press('Escape')

  const preferences = await continuity(page)
  await preferences.getByRole('switch', { name: /MP4/ }).uncheck()
  await preferences.getByRole('button', { name: 'Salvar', exact: true }).click()
  await openPanel()
  await button('Ir para Aula').click()
  await expect(original).toHaveAttribute('aria-selected', 'true')
  await expect(video).toHaveJSProperty('paused', true)
  expect(await time()).toBeCloseTo(pausedAgain, 2)
  await other.click()
  await openPanel()
  await expect(button('Retomar todas')).toBeDisabled()
  await expect(button('Retomar Aula')).toHaveCount(0)
  await expect(button('Retomar na nota: Aula')).toBeVisible()
  await button('Retomar na nota: Aula').click()
  await expect(panel).toHaveCount(0)
  await expect(original).toHaveAttribute('aria-selected', 'true')
  await expect(video).toBeVisible()
  await expect(video).toHaveJSProperty('paused', false)
  expect(await time()).toBeGreaterThanOrEqual(pausedAgain)
  await expect.poll(time).toBeGreaterThan(pausedAgain)
})

test('substituir a nota libera o vídeo e o próximo clique começa no ponto salvo', async ({ page }) => {
  const ref = await attachVideo(page)
  const card = note(page).locator('.media-file')
  const play = card.getByRole('button', { name: /^Reproduzir vídeo/ })
  await play.click()
  const video = page.locator('.media-file video')
  await expect(video).toHaveJSProperty('paused', false)
  await video.evaluate(async (el: HTMLVideoElement) => {
    el.playbackRate = .25
    el.currentTime = 1.2
    await new Promise(resolve => el.addEventListener('seeked', resolve, { once: true }))
  })
  const previous = await video.elementHandle()
  await treeRow(page, 'ArcoVerde').click()
  await expect(video).toHaveCount(0)
  expect(await previous.evaluate(el => el instanceof HTMLVideoElement && el.paused && !el.hasAttribute('src'))).toBe(true)
  await treeRow(page, 'Artigo 5º').click()
  await expect(play).toBeVisible()
  await expect(video).toHaveCount(0)
  const saved = await page.evaluate(async ref => (await window.desktop.attachmentDocument(ref)).position, ref)
  expect(saved).toBeGreaterThanOrEqual(1.2)
  await card.evaluate(el => {
    el.addEventListener('play', event => {
      el.setAttribute('data-resumed-at', String((event.target as HTMLVideoElement).currentTime))
    }, { capture: true, once: true })
  })
  await play.click()
  await expect(video).toHaveJSProperty('paused', false)
  await expect.poll(async () => Number(await card.getAttribute('data-resumed-at'))).toBeCloseTo(saved, 1)
})

test('o MP4 mantém reprodução e pausa manual ao perder foco, minimizar e trocar de aba', async ({ app, page }) => {
  await attachVideo(page, true)
  const video = page.locator('.media-file video')
  const time = () => video.evaluate((el: HTMLVideoElement) => el.currentTime)
  await expect(video).toHaveJSProperty('paused', false)
  await video.evaluate(el => { el.dataset.initial = 'sim' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].blur())
  await expect(video).toHaveJSProperty('paused', false)
  for (const paused of [false, true]) {
    if (paused) await video.evaluate((el: HTMLVideoElement) => el.pause())
    const before = await time()
    await minimizeAndRestore(app, page, async () => {
      await expect(video).toHaveJSProperty('paused', paused)
      if (!paused) await expect.poll(time).not.toBe(before)
    })
    if (paused) {
      await openTreeNoteInNewTab(page, 'ArcoVerde')
      await expect(video).toHaveJSProperty('paused', true)
      await page.getByRole('tab', { name: /Artigo 5º$/ }).click()
      expect(await time()).toBeCloseTo(before, 2)
    }
    await expect(video).toHaveAttribute('data-initial', 'sim')
    await expect(video).toHaveJSProperty('paused', paused)
  }
})
