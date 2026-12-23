import { mediaPath } from '../synthetic/paths'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function atThumbnail(card: Locator, pixels: number) {
  await expect(card.locator('.media-video-thumbnail canvas')).toBeInViewport()
  await expect.poll(() => card.evaluate((el, inset) => {
    const top = el.closest('.paper-scroll')!.getBoundingClientRect().top
    return Math.abs(top - el.getBoundingClientRect().top - inset)
  }, pixels)).toBeLessThanOrEqual(1)
}

async function scrollToThumbnail(card: Locator, pixels: number) {
  await card.scrollIntoViewIfNeeded()
  await expect(card.locator('.media-video-thumbnail canvas')).toBeVisible()
  await card.evaluate((el, pixels) => {
    const pane = el.closest('.paper-scroll')!
    pane.scrollTop += el.getBoundingClientRect().top - pane.getBoundingClientRect().top + pixels
  }, pixels)
  await atThumbnail(card, pixels)
}

async function cancelClose(app: ElectronApplication, page: Page, rememberReadingPosition: boolean) {
  const id = await page.evaluate(async ({ file, rememberReadingPosition }) => {
    const api = window.desktop
    const { src } = await api.importMedia(file)
    const blocks = Array.from({ length: 16 }, (_, i) => [
      'Antes ' + i,
      '<figure data-notarium="media"><a href="' + src + '">Vídeo ' + i + '.mp4</a></figure>',
      'Depois ' + i,
    ])
    const videos = await api.create('page', null, 'Aulas', blocks.flat().join('\n\n'))
    const other = await api.create('page', null, 'Resumo', 'Outra nota')
    await api.setPreferences({ lastPageId: videos.id, openPageIds: [videos.id, other.id],
      localMediaMode: 'click', showLocalVideoThumbnails: true, rememberReadingPosition })
    return videos.id
  }, { file: mediaPath('playback/video.mp4'), rememberReadingPosition })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const cards = editor.locator('figure.media-file')
  await expect(cards).toHaveCount(16)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  // Earlier frames put the target beyond the scroll range of the collapsed cards.
  await scrollToThumbnail(cards.nth(4), 40)
  await scrollToThumbnail(cards.nth(13), 40)

  // Drop just this acknowledgement so the session manager cancels the close
  // after the renderer has saved the position and deactivated the videos.
  const saved = await app.evaluate(({ BrowserWindow, ipcMain }) => new Promise<boolean>(resolve => {
    const channel = 'notes:close-result'
    const listener = ipcMain.listeners(channel)[0] as (event: Electron.IpcMainEvent, saved: boolean, id: number) => void
    ipcMain.removeListener(channel, listener)
    ipcMain.once(channel, (_event, saved) => {
      ipcMain.on(channel, listener)
      resolve(saved)
    })
    BrowserWindow.getAllWindows()[0].emit('query-session-end', { preventDefault() {} })
  }))
  expect(saved).toBe(true)
  await expect(editor).toHaveAttribute('contenteditable', 'false')
  await expect(editor).toHaveAttribute('contenteditable', 'true', { timeout: 7_000 })
  await atThumbnail(cards.nth(13), 40)
  return { id, editor, cards }
}

test('cancelar o fechamento recupera a miniatura em leitura e a próxima troca de aba usa a nova posição', async ({ app, page }) => {
  const { id, editor, cards } = await cancelClose(app, page, true)
  const savedInset = () => page.evaluate(async id => {
    const anchor = (await window.desktop.preferences()).readingPositions[id]?.anchor
    return anchor && Math.round(-anchor.offset)
  }, id)
  expect(await savedInset()).toBe(40)
  await scrollToThumbnail(cards.nth(4), 80)
  await page.getByRole('tab', { name: 'Resumo', exact: true }).click()
  await expect(editor).toHaveText('Outra nota')
  await expect.poll(savedInset).toBe(80)
  await page.getByRole('tab', { name: 'Aulas', exact: true }).click()
  await atThumbnail(cards.nth(4), 80)
})

test('com o histórico de leitura desligado, cancelar o fechamento recupera a posição só na janela', async ({ app, page }) => {
  const { editor } = await cancelClose(app, page, false)
  await page.getByRole('tab', { name: 'Resumo', exact: true }).click()
  await expect(editor).toHaveText('Outra nota')
  await page.getByRole('tab', { name: 'Aulas', exact: true }).click()
  await expect(editor.getByText('Antes 0', { exact: true })).toBeInViewport()
  expect(await page.evaluate(async () => (await window.desktop.preferences()).readingPositions)).toEqual({})
})
