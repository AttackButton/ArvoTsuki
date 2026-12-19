import { mediaPath } from '../synthetic/paths'
import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openVideoNote(page: Page, dataDir: string) {
  const name = '4e67ebf0-4008-4c41-a069-aa05ffa3eb18.mp4'
  await copyFile(mediaPath('playback/video.mp4'), join(dataDir, 'assets', name))
  await page.evaluate(async name => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const figure = (title: string) => '<figure data-notarium="media"><a href="../assets/' + name + '">' + title + '</a></figure>'
    const markdown = ['Antes', '<div data-notarium="unmarked-item" data-line-indent="4"><p></p>' +
      figure('Trecho principal') + '</div>', 'Depois', figure('Segunda ocorrência')].join('\n\n')
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, name)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const card = editor.locator('figure.media-file').filter({ has: page.getByText('Trecho principal', { exact: true }) })
  await expect(card).toBeVisible()
  return { editor, card }
}

test('a miniatura de um MP4 recuado permanece visível em cada quadro ao mover para as quatro direções', async ({ page, dataDir }) => {
  const { card } = await openVideoNote(page, dataDir)
  await expect(card.locator('canvas')).toBeVisible()
  const frames = await card.evaluateHandle(figure => {
    const editor = figure.closest('.ProseMirror')!
    const counts = { visible: 0, missing: 0 }
    function inspect() {
      const current = [...editor.querySelectorAll('figure')].find(el => el.querySelector('strong')?.textContent === 'Trecho principal')
      if (current?.querySelector('canvas')?.getBoundingClientRect().height) counts.visible++
      else counts.missing++
      requestAnimationFrame(inspect)
    }
    inspect()
    return counts
  })
  await card.locator('figcaption strong').click()
  const left = () => card.evaluate(node => node.getBoundingClientRect().left)
  const start = await left()
  await page.keyboard.press('Alt+ArrowLeft')
  await expect.poll(left).toBeLessThan(start - 5)
  await page.keyboard.press('Alt+ArrowRight')
  await expect.poll(left).toBeCloseTo(start, 0)
  for (const key of ['Alt+ArrowUp', 'Alt+ArrowDown']) {
    await page.keyboard.press(key)
    await expect(card).toHaveClass(/ProseMirror-selectednode/)
    await expect(card.locator('canvas')).toBeVisible()
  }
  expect(await frames.evaluate(counts => counts.missing)).toBe(0)
})

test('Alt no rodapé move o player nativo em execução; as setas no vídeo continuam controlando o tempo', async ({ page, dataDir }) => {
  const { editor, card } = await openVideoNote(page, dataDir)
  await card.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const video = card.locator('video')
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(0.05)
  const original = await video.evaluateHandle((el: HTMLVideoElement) => {
    el.playbackRate = .5
    el.currentTime = .5
    const interruptions: string[] = []
    for (const event of ['emptied', 'pause', 'loadstart']) el.addEventListener(event, () => interruptions.push(event))
    return { el, interruptions }
  })
  await card.locator('figcaption strong').click()
  await expect(card).toHaveClass(/ProseMirror-selectednode/)
  for (const key of ['Alt+ArrowLeft', 'Alt+ArrowUp', 'Alt+ArrowDown', 'Alt+ArrowRight']) {
    await page.keyboard.press(key)
    await expect(card).toHaveClass(/ProseMirror-selectednode/)
    expect(await video.evaluate((el: HTMLVideoElement, state) => el === state.el && !el.paused && el.readyState >= 2, original)).toBe(true)
    expect(await original.evaluate(state => state.interruptions)).toEqual([])
    await expect(editor.locator('video')).toHaveCount(1)
  }
  await video.evaluate((el: HTMLVideoElement) => { el.pause(); el.currentTime = 1.2 })
  await video.focus()
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeLessThan(1.195)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeCloseTo(1.2, 2)
  await expect(video).toHaveJSProperty('paused', true)
  await expect(video).toHaveJSProperty('playbackRate', .5)
})

test('o vídeo respeita a miniatura personalizada e muda de tamanho sem reiniciar o player', async ({ page, dataDir }) => {
  const { card, editor } = await openVideoNote(page, dataDir)
  const width = async () => Math.round((await card.boundingBox())!.width)
  const grip = card.getByRole('slider', { name: 'Largura do vídeo' })
  await expect(card.locator('canvas')).toBeVisible()
  await grip.press('Home')
  await expect.poll(width).toBe(128)
  await card.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const movie = card.locator('video')
  await expect(movie).toHaveJSProperty('paused', false)
  await expect.poll(width).toBe(240)
  await movie.evaluate(el => { el.dataset.first = 'true' })
  await grip.press('Shift+ArrowRight')
  await expect.poll(width).toBe(250)
  await expect(movie).toHaveAttribute('data-first', 'true')
  await expect(movie).toHaveJSProperty('paused', false)
  await editor.press('Control+z')
  await expect.poll(width).toBe(240)
  await card.getByRole('button', { name: /^Recolher vídeo/ }).click()
  await expect.poll(width).toBe(128)
  await card.locator('strong').click({ button: 'right' })
  const parent = page.getByRole('group', { name: 'Opções da nota' })
  const resize = parent.getByRole('button', { name: 'Redimensionar', exact: true })
  const menu = page.getByRole('menu', { name: 'Redimensionar', exact: true })
  const size = menu.getByRole('menuitem', { name: 'Tamanho do objeto…' })
  await expect(parent.getByRole('button', { name: /Tamanho do objeto|Restaurar tamanho automático/ })).toHaveCount(0)
  await resize.press('ArrowRight')
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Tamanho do objeto…', 'Reduzir largura à metade', 'Restaurar tamanho automático',
    'Ajustar este objeto à maior largura da nota', 'Ajustar este objeto à menor largura da nota',
    'Ajustar este objeto à maior altura da nota', 'Ajustar este objeto à menor altura da nota',
    'Aplicar esta largura aos demais objetos da nota', 'Aplicar esta altura aos demais objetos da nota',
  ])
  const half = menu.getByRole('menuitem', { name: 'Reduzir largura à metade' })
  await expect(half).toBeDisabled()
  await expect(size).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(resize).toBeFocused()
  await resize.click()
  await size.click()
  const dialog = page.getByRole('dialog', { name: 'Tamanho do objeto' })
  await expect(dialog.getByRole('button', { name: '25%' })).toHaveCount(0)
  await dialog.getByRole('button', { name: '75%' }).click()
  await dialog.getByRole('button', { name: 'Aplicar' }).click()
  const preferred = await width()
  expect(preferred).toBeGreaterThan(250)
  await card.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  await expect(movie).toHaveJSProperty('paused', false)
  await movie.evaluate(el => { el.dataset.reopened = 'true' })
  await card.locator('strong').click({ button: 'right' })
  await resize.click()
  await half.click()
  await expect.poll(width).toBe(Math.max(240, Math.round(preferred / 2)))
  await expect(movie).toHaveAttribute('data-reopened', 'true')
  await expect(movie).toHaveJSProperty('paused', false)
  await editor.press('Control+z')
  await expect.poll(width).toBe(preferred)
  await card.getByRole('button', { name: /^Recolher vídeo/ }).click()
  await card.locator('strong').click({ button: 'right' })
  await resize.click()
  const applyWidth = menu.getByRole('menuitem', { name: 'Aplicar esta largura aos demais objetos da nota', exact: true })
  await page.keyboard.press('End')
  await expect(menu.getByRole('menuitem', { name: 'Aplicar esta altura aos demais objetos da nota' })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(applyWidth).toBeFocused()
  await expect(applyWidth).toHaveAccessibleDescription(new RegExp(preferred + ' px'))
  await page.keyboard.press('Enter')
  await expect(menu).toBeHidden()
  await expect.poll(async () => Math.round((await editor.locator('.media-file').last().boundingBox())!.width)).toBe(preferred)
})
