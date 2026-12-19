import { raster } from '../synthetic/images'
import { mediaPath } from '../synthetic/paths'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

const editorOf = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
async function save(page: Page) {
  return page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })
}

test('o loop de cada ocorrência começa ativo, muda durante a reprodução e permanece ao reabrir', async ({ page }) => {
  const bytes = (await readFile(mediaPath('playback/audio.mp3'))).toString('base64')
  await page.evaluate(async data => {
    const api = window.desktop
    const file = new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], 'Aula.mp3')
    const { src } = await api.importMedia(file)
    const id = (await api.preferences()).lastPageId!
    const item = (label: string) => '<figure data-notarium="media"><a href="' + src + '">' + label + '</a></figure>'
    await api.savePage(id, item('Trecho A') + '\n\n' + item('Trecho B'), (await api.readPage(id)).revision)
  }, bytes)
  await page.reload()
  const editor = editorOf(page)
  const cards = editor.locator('figure.media-file')
  const first = cards.first()
  await first.getByRole('button', { name: /^Reproduzir áudio/ }).click()
  const audio = first.locator('audio')
  await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(0.1)
  expect(await audio.evaluate((el: HTMLAudioElement) => el.loop)).toBe(true)
  // Wait for an actual wrap at the end, including on machines without speakers.
  await audio.evaluate((el: HTMLAudioElement) => { el.currentTime = el.duration - 0.12 })
  await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeLessThan(1)
  await audio.click({ button: 'right' })
  const loop = page.getByRole('button', { name: 'Repetir em loop', exact: true })
  await expect(loop).toHaveAttribute('title', /a reprodução recomeça automaticamente ao chegar ao fim/)
  await expect(loop).toHaveAttribute('aria-pressed', 'true')
  await loop.click()
  await expect(audio).toBeVisible()
  expect(await audio.evaluate((el: HTMLAudioElement) => el.loop)).toBe(false)
  await audio.evaluate((el: HTMLAudioElement) => { el.currentTime = el.duration - 0.12 })
  await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.ended)).toBe(true)
  await cards.last().locator('strong').click({ button: 'right' })
  await expect(loop).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await editor.press('Control+s')
  await expect.poll(() => save(page)).toContain('data-loop="false"')
  await page.reload()
  await first.locator('strong').click({ button: 'right' })
  await expect(loop).toHaveAttribute('aria-pressed', 'false')
})

test('remover mídia atinge só o item clicado e permite desfazer inclusive durante a reprodução', async ({ page, dataDir }) => {
  await page.route('https://i.ytimg.com/**', route => route.abort())
  const bytes = (await readFile(mediaPath('playback/video.mp4'))).toString('base64')
  const asset = await page.evaluate(async ({ data, gif }) => {
    const api = window.desktop
    const { src } = await api.importMedia(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], 'Vídeo.mp4'))
    const id = (await api.preferences()).lastPageId!
    const image = await api.importImage({ kind: 'bytes', name: 'Figura.gif',
      bytes: Uint8Array.from(atob(gif), c => c.charCodeAt(0)) })
    const item = (label: string) => '<figure data-notarium="media"><a href="' + src + '">' + label + '</a></figure>'
    const youtube = '[![Aula](https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg)](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'
    await api.savePage(id, ['Antes', item('Primeiro'), item('Segundo'), '<img src="' + image.src + '" alt="Figura" width="64">', youtube, 'Depois'].join('\n\n'),
      (await api.readPage(id)).revision)
    return src.split('/').pop()!
  }, { data: bytes, gif: raster('gif').toString('base64') })
  await page.reload()
  const editor = editorOf(page)
  const cards = editor.locator('figure.media-file')
  await cards.last().getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const playing = cards.last().locator('video')
  await expect.poll(() => playing.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(0.1)
  await playing.click({ button: 'right' })
  const remove = page.getByRole('button', { name: 'Remover', exact: true })
  const dialog = page.getByRole('dialog')
  const confirmRemoval = dialog.getByRole('button', { name: 'Remover', exact: true })
  await expect(remove).toHaveAttribute('title', /apenas este item da nota/)
  await remove.click()
  await expect(dialog.getByRole('button', { name: 'Cancelar', exact: true })).toBeFocused()
  await expect(page.locator('figure.media-file video')).toHaveCount(1)
  await confirmRemoval.click()
  await expect(cards.locator('strong')).toHaveText(['Primeiro'])
  await expect(editor.locator('video')).toHaveCount(0)
  await editor.press('Control+z')
  await expect(cards.locator('strong')).toHaveText(['Primeiro', 'Segundo'])
  const img = editor.getByAltText('Figura')
  await img.click({ button: 'right' })
  await remove.click()
  await confirmRemoval.click()
  await expect(img).toHaveCount(0)
  await editor.press('Control+s')
  await expect.poll(() => save(page)).not.toContain('alt="Figura"')
  await expect(editor.getByText('Depois', { exact: true })).toBeVisible()
  await editor.press('Control+z')
  await expect(img).toBeVisible()
  const youtube = editor.locator('figure.youtube-card')
  await youtube.locator('figcaption').click({ button: 'right' })
  const removeYoutube = page.getByRole('menuitem', { name: 'Remover', exact: true })
  await expect(removeYoutube).toHaveAttribute('title', /apenas este item da nota/)
  await removeYoutube.click()
  await confirmRemoval.click()
  await expect(youtube).toHaveCount(0)
  await editor.press('Control+z')
  await expect(youtube).toHaveCount(1)
  await youtube.locator('.youtube-play').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Selecionar mídia' }).click()
  await expect(youtube).toHaveClass(/ProseMirror-selectednode/)
  await expect(youtube.locator('iframe')).toHaveCount(0)
  expect(await readFile(join(dataDir, 'assets', asset))).toEqual(Buffer.from(bytes, 'base64'))
})
