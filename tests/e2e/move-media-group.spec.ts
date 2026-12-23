import { animation as animatedImage } from '../synthetic/images'
import { mediaPath } from '../synthetic/paths'
import { copyFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const animation = '62862cc6-45df-4c83-a697-88d1b50f4bed.gif'
const movie = '4e67ebf0-4008-4c41-a069-aa05ffa3eb18.mp4'

async function prepare(page: Page, dataDir: string, first: 'GIF' | 'MP4', gap?: string) {
  await copyFile(mediaPath('playback/video.mp4'), join(dataDir, 'assets', movie))
  if (first === 'GIF') await writeFile(join(dataDir, 'assets', animation), animatedImage('gif'))
  const video = (title: string) =>
    '<figure data-notarium="media" data-width="240"><a href="../assets/' + movie + '">' + title + '</a></figure>'
  const blocks = [first === 'GIF' ? '![Pisca](../assets/' + animation + ')' : video('Aula')]
  if (gap !== undefined) blocks.push(gap || '<p></p>')
  blocks.push(video('Revisão'))
  await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ localAnimationMode: 'click', localMediaMode: 'click' })
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, ['Início', 'Antes', ...blocks, 'Depois'].join('\n\n'))
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const videos = editor.locator('figure.media-file')
  const top = first === 'GIF' ? editor.getByAltText('Pisca') : videos.first().locator('figcaption strong')
  const bottom = videos.last().locator('figcaption strong')
  const handle = page.locator('.note-move-handle:visible')
  const indicator = page.locator('.selection-count')
  const outlines = editor.locator('.media-range-selected, .ProseMirror-selectednode')
  const order = () => editor.locator(':scope > p, :scope > figure').evaluateAll(rows => rows.map(row =>
    row.querySelector('figcaption strong')?.textContent ?? row.querySelector('img[data-page-image]')?.getAttribute('alt') ?? row.textContent))
  const group = [first === 'GIF' ? 'Pisca' : 'Aula', ...(gap === undefined ? [] : [gap]), 'Revisão']
  const original = ['Início', 'Antes', ...group, 'Depois']
  const moved = ['Início', ...group, 'Antes', 'Depois']
  await expect.poll(order).toEqual(original)

  async function selected() {
    await expect(indicator).toHaveText(first === 'GIF' ? '2 objetos selecionados' : '2 vídeos selecionados')
    await expect(editor.locator('.media-range-selected')).toHaveCount(2)
    await expect(editor.locator('.ProseMirror-selectednode')).toHaveCount(0)
    for (const item of [outlines.first(), outlines.last()]) await expect(item).toHaveCSS('outline-style', 'solid')
  }
  async function select(modifier: 'Control' | 'Shift') {
    await editor.getByText('Antes', { exact: true }).click()
    await top.click({ modifiers: ['Control'] })
    await bottom.click({ modifiers: [modifier] })
    await selected()
    await top.hover()
  }
  async function clear() {
    await expect(indicator).toBeHidden()
    await expect(outlines).toHaveCount(0)
  }
  return { editor, videos, select, selected, clear, handle, order, original, moved }
}

async function dragUp(page: Page, handle: Locator, lines: number) {
  if (lines) {
    await expect(handle).toHaveAccessibleName('Mover seleção')
    await expect(handle).toBeEnabled()
  }
  await handle.hover()
  const box = (await handle.boundingBox())!
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 32, { steps: 8 })
  const badge = page.locator('.note-move-badge:visible')
  if (lines) await expect(badge).toHaveText(lines + ' linhas · ↑ 1')
  else await expect(badge).toHaveCount(0)
  await page.mouse.up()
}

for (const [first, modifier] of [['GIF', 'Control'], ['GIF', 'Shift'], ['MP4', 'Control'], ['MP4', 'Shift']] as const) {
  const group = first === 'GIF' ? 'GIF e MP4' : 'dois MP4'
  const gesture = modifier === 'Control' ? 'Ctrl' : 'Shift'
  test(gesture + '+clique move ' + group + ' adjacentes juntos e preserva a reprodução e a seleção', async ({ page, dataDir }) => {
    const { editor, videos, select, selected, clear, handle, order, original, moved } = await prepare(page, dataDir, first)
    const card = videos.last()
    await card.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
    const player = card.locator('video')
    await expect.poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.05)
    const live = await player.evaluateHandle((v: HTMLVideoElement) => {
      v.playbackRate = .25
      return v
    })
    await select(modifier)
    await dragUp(page, handle, 2)
    await expect.poll(order).toEqual(moved)
    await selected()
    await page.keyboard.press('Control+z')
    await expect.poll(order).toEqual(original)
    await selected()
    await page.keyboard.press('Control+y')
    await expect.poll(order).toEqual(moved)
    await selected()
    expect(await player.evaluate((v: HTMLVideoElement, previous) => v === previous && !v.paused, live)).toBe(true)
    await page.keyboard.press('Escape')
    await clear()
    await page.keyboard.press('Control+z')
    await selected()
    await expect.poll(order).toEqual(moved)
    await editor.getByText('Depois', { exact: true }).click()
    await clear()
  })
}

for (const gap of ['', 'Intervalo']) {
  const label = gap ? 'texto' : 'linha vazia'
  test('Ctrl evita arraste parcial de GIF e MP4 separados por ' + label, async ({ page, dataDir }) => {
    const { editor, select, handle, selected, order, original } = await prepare(page, dataDir, 'GIF', gap)
    await select('Control')
    await expect(handle).toHaveAttribute('aria-disabled', 'true')
    await expect(handle).toHaveAttribute('title', /Shift/)
    await expect(handle).toHaveAttribute('title', /Alt/)
    await handle.hover()
    await page.mouse.down({ button: 'right' })
    await page.mouse.up({ button: 'right' })
    await expect(page.getByRole('button', { name: 'Desfazer último movimento' })).toHaveCount(0)
    await expect(editor).toBeFocused()
    await dragUp(page, handle, 0)
    await expect.poll(order).toEqual(original)
    await selected()
    await expect(editor).toBeFocused()
    await page.keyboard.press('Alt+ArrowUp')
    await expect.poll(order).toEqual(['Início', 'Pisca', 'Antes', 'Revisão', gap, 'Depois'])
    await selected()
    await page.keyboard.press('Control+z')
    await expect.poll(order).toEqual(original)
    await selected()
  })

  test('Shift move a faixa do GIF ao MP4 incluindo ' + label, async ({ page, dataDir }) => {
    const { select, handle, selected, order, original, moved } = await prepare(page, dataDir, 'GIF', gap)
    await select('Shift')
    await dragUp(page, handle, 3)
    await expect.poll(order).toEqual(moved)
    await selected()
    await page.keyboard.press('Control+z')
    await expect.poll(order).toEqual(original)
    await selected()
  })
}

test('Ctrl+clique mantém a alça só nos dois vídeos após descer além da última linha', async ({ page, dataDir }) => {
  await page.setViewportSize({ width: 1560, height: 1050 })
  const { select, selected, handle, order, original, videos } = await prepare(page, dataDir, 'MP4')
  await select('Control')
  await handle.hover()
  const box = (await handle.boundingBox())!
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 96, { steps: 10 })
  await expect(page.locator('.note-move-badge:visible')).toHaveText('2 linhas · ↓ 3')
  await page.mouse.up()
  const moved = ['Início', 'Antes', 'Depois', '', '', 'Aula', 'Revisão']
  await expect.poll(order).toEqual(moved)
  await selected()
  await videos.first().locator('figcaption strong').hover()
  await expect(handle).toBeEnabled()
  await page.keyboard.press('Alt+ArrowDown')
  await expect.poll(order).toEqual(['Início', 'Antes', 'Depois', '', '', '', 'Aula', 'Revisão'])
  await selected()
  await page.keyboard.press('Alt+ArrowUp')
  await expect.poll(order).toEqual([...moved, ''])
  await selected()
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expect.poll(order).toEqual(moved)
  await page.keyboard.press('Control+z')
  await expect.poll(order).toEqual(original)
  await selected()
})
