import { mediaPath } from '../synthetic/paths'
import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function mixedNote(page: Page, dataDir: string) {
  const movie = '4e67ebf0-4008-4c41-a069-aa05ffa3eb18.mp4'
  const image = '84ef4072-66f8-455b-9302-4b6d1b7aaf2d.png'
  await copyFile(mediaPath('playback/video.mp4'), join(dataDir, 'assets', movie))
  await copyFile(join(process.cwd(), 'build/icon.png'), join(dataDir, 'assets', image))
  const photo = (name: string) => '<img src="../assets/' + image + '" alt="' + name + '" width="64">'
  await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, ['Antes', photo('Primeira'), photo('Segunda'),
    '<figure data-notarium="media"><a href="../assets/' + movie + '">Trecho</a></figure>'].join('\n\n'))
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const first = editor.getByAltText('Primeira')
  const second = editor.getByAltText('Segunda')
  const card = editor.locator('figure.media-file')
  const video = card.locator('video')
  const title = card.locator('figcaption strong')
  const play = async () => {
    await card.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
    await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(.05)
  }
  await expect(first).toHaveCSS('width', '64px')
  return { editor, first, second, card, video, title, play }
}

async function outlined(...items: Locator[]) {
  for (const item of items) {
    await expect(item).toHaveClass(items.length > 1 ? /media-range-selected/ : /ProseMirror-selectednode|media-range-selected/)
    await expect(item).toHaveCSS('outline-style', 'solid')
    await expect(item).toHaveCSS('outline-offset', '-1px')
  }
}

test('os colchetes atuam no vídeo selecionado sem substituir o cartão ou o grupo', async ({ page, dataDir }) => {
  const { editor, card, video, title, first } = await mixedNote(page, dataDir)
  const saved = () => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })
  const before = await saved()
  await title.click()
  await outlined(card)
  await expect(editor).toBeFocused()
  await first.click({ modifiers: ['Control'] })
  await outlined(first, card)
  await page.keyboard.press('BracketRight')
  await page.keyboard.press('BracketLeft')
  await outlined(first, card)
  await expect(video).toHaveCount(0)
  await first.click({ modifiers: ['Control'] })
  await outlined(card)
  await page.keyboard.press('BracketRight')
  await expect(video).toHaveJSProperty('paused', true)
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await expect.poll(time).toBeGreaterThan(0)
  await page.keyboard.press('BracketLeft')
  await expect.poll(time).toBeCloseTo(0, 3)
  await outlined(card)
  await page.keyboard.press('Control+s')
  await page.reload()
  await expect(card).toBeVisible()
  expect(await saved()).toBe(before)
})

test('Ctrl adiciona ou retira o vídeo pausado pela imagem e pelo título sem perder as fotos selecionadas',
  async ({ page, dataDir }) => {
    const { first, second, card, video, title, play } = await mixedNote(page, dataDir)
    await play()
    const paused = await video.evaluateHandle((el: HTMLVideoElement) => {
      el.pause()
      return { el, time: el.currentTime }
    })
    await first.click()
    await second.click({ modifiers: ['Control'] })
    await outlined(first, second)
    await video.click({ modifiers: ['Control'] })
    await outlined(first, second, card)
    await expect(video).toHaveJSProperty('paused', true)
    await title.click({ modifiers: ['Control'] })
    await expect(card).not.toHaveClass(/media-range-selected|ProseMirror-selectednode/)
    await outlined(first, second)
    await title.click({ modifiers: ['Control'] })
    await outlined(first, second, card)
    await video.click({ modifiers: ['Control'], position: { x: 40, y: 30 } })
    await expect(card).not.toHaveClass(/media-range-selected|ProseMirror-selectednode/)
    await outlined(first, second)
    expect(await video.evaluate((el: HTMLVideoElement, saved) =>
      el === saved.el && el.paused && el.currentTime === saved.time, paused)).toBe(true)

    await first.click()
    await video.click({ modifiers: ['Shift'] })
    await outlined(first, second, card)
    await expect(video).toHaveJSProperty('paused', true)
    await video.click()
    await expect(video).toHaveJSProperty('paused', false)
    await outlined(card)
    await second.click({ modifiers: ['Control'] })
    await outlined(second, card)
    await expect(first).not.toHaveClass(/media-range-selected|ProseMirror-selectednode/)
  })

test('soltar Ctrl antes do botão do mouse mantém a seleção e a pausa', async ({ page, dataDir }) => {
  const { first, card, video, play } = await mixedNote(page, dataDir)
  await play()
  await video.evaluate((el: HTMLVideoElement) => el.pause())
  await first.click()
  await video.hover()
  await page.keyboard.down('Control')
  await page.mouse.down()
  await page.keyboard.up('Control')
  await page.mouse.up()
  await outlined(first, card)
  await expect(video).toHaveJSProperty('paused', true)
  await page.keyboard.press('Escape')
  await expect(card).not.toHaveClass(/media-range-selected|ProseMirror-selectednode/)
  await expect(first).not.toHaveClass(/media-range-selected|ProseMirror-selectednode/)
  await expect(video).toHaveJSProperty('paused', true)
  await first.click()
  await video.hover()
  const rect = (await video.boundingBox())!
  await page.keyboard.down('Control')
  await page.mouse.click(rect.x + 24, rect.y + rect.height - 32)
  await page.keyboard.up('Control')
  await outlined(first, card)
  await expect(video).toHaveJSProperty('paused', true)
})

test('o vídeo inicia uma seleção pela miniatura, pelo player ou pelo título e continua tocando ao estender a faixa',
  async ({ page, dataDir }) => {
    const { editor, first, second, card, video, title, play } = await mixedNote(page, dataDir)
    await editor.getByText('Antes', { exact: true }).click()
    await card.locator('.media-video-thumbnail').click({ modifiers: ['Control'] })
    await outlined(card)
    await expect(video).toHaveCount(0)
    await first.click({ modifiers: ['Control'] })
    await outlined(first, card)
    await expect(second).not.toHaveClass(/media-range-selected|ProseMirror-selectednode/)
    await play()
    const live = await video.evaluateHandle((el: HTMLVideoElement) => {
      const events: string[] = []
      for (const type of ['pause', 'emptied']) el.addEventListener(type, () => events.push(type))
      return { el, events }
    })
    await editor.getByText('Antes', { exact: true }).click()
    await video.click({ modifiers: ['Control'] })
    await outlined(card)
    await first.click({ modifiers: ['Control'] })
    await outlined(first, card)
    await expect(second).not.toHaveClass(/media-range-selected|ProseMirror-selectednode/)
    await title.click()
    await expect(card).toHaveClass(/ProseMirror-selectednode/)
    await expect(first).not.toHaveClass(/media-range-selected|ProseMirror-selectednode/)
    await first.click({ modifiers: ['Shift'] })
    await outlined(first, second, card)
    await first.click()
    await video.click({ modifiers: ['Shift'], position: { x: 40, y: 30 } })
    await outlined(first, second, card)
    expect(await video.evaluate((el: HTMLVideoElement, saved) => el === saved.el && !el.paused, live)).toBe(true)
    expect(await live.evaluate(saved => saved.events)).toEqual([])
  })
