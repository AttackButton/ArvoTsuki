import { mediaPath } from '../synthetic/paths'
import { once } from 'node:events'
import type { Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const pane = (page: Page) => page.locator('.paper-scroll')
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })
const video = { index: 14, inset: 40, text: false }
const passage = { index: 22, inset: 8, text: true }
type Target = typeof video

async function prepare(page: Page) {
  await page.evaluate(async file => {
    const api = window.desktop
    const { src } = await api.importMedia(file)
    const markdown = Array.from({ length: 45 }, (_, i) => [
      'Antes da aula ' + i,
      '<figure data-notarium="media"><a href="' + src + '">Aula ' + i + '</a></figure>',
      'Depois da aula ' + i,
    ]).flat().join('\n\n')
    const first = await api.create('page', null, 'Aulas', markdown)
    const second = await api.create('page', null, 'Revisão', markdown)
    await api.setPreferences({
      lastPageId: first.id, openPageIds: [first.id, second.id], rememberReadingPosition: true,
      localMediaMode: 'click', showLocalVideoThumbnails: true,
    })
  }, mediaPath('playback/video.mp4'))
  await page.reload()
  await expect(tab(page, 'Aulas')).toHaveAttribute('aria-selected', 'true')
  await settled(page)
}

// Check visible posters and layout stability without interacting with the editor.
// A click or wheel after reopening would stop the automatic reading alignment.
async function settled(page: Page) {
  const area = pane(page)
  await expect(area.locator('figure.media-file')).toHaveCount(45)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  let previous = ''
  await expect.poll(async () => {
    const state = await area.evaluate(el => {
      const bounds = el.getBoundingClientRect()
      const cards = [...el.querySelectorAll('figure.media-file')].filter(card => {
        const box = card.getBoundingClientRect()
        return box.bottom > bounds.top && box.top < bounds.bottom
      })
      if (!cards.length || cards.some(card => !card.querySelector('.media-video-thumbnail canvas'))) return ''
      return [el.scrollTop, el.scrollHeight, el.querySelectorAll('.media-video-thumbnail canvas').length].join('/')
    })
    const stable = state !== '' && state === previous
    previous = state
    return stable
  }).toBe(true)
}

function anchor(page: Page, target: Target) {
  return target.text ? pane(page).getByText('Antes da aula ' + target.index, { exact: true }) :
    pane(page).locator('figure.media-file').nth(target.index)
}

async function position(page: Page, target: Target) {
  const item = anchor(page, target)
  await item.evaluate(el => el.scrollIntoView({ block: 'start' }))
  await settled(page)
  await item.evaluate((el, inset) => {
    const area = el.closest('.paper-scroll')!
    area.scrollTop += el.getBoundingClientRect().top - area.getBoundingClientRect().top + inset
  }, target.inset)
  return checkPosition(page, target, -target.inset)
}

async function checkPosition(page: Page, target: Target, expected: number) {
  await settled(page)
  const item = anchor(page, target)
  const actual = await item.evaluate(el =>
    el.getBoundingClientRect().top - el.closest('.paper-scroll')!.getBoundingClientRect().top)
  expect(Math.abs(actual - expected), `Topo do item ${target.index} em ${actual} px, esperado ${expected} px`).toBeLessThanOrEqual(1)
  if (!target.text) await expect(item.locator('figcaption strong')).toHaveText('Aula ' + target.index)
  // The caption alone can return to the right offset while the entire poster is absent.
  const reading = target.text ? item : item.locator('.media-video-thumbnail canvas')
  await expect(reading).toBeInViewport()
  expect(await reading.evaluate(el => {
    const top = el.closest('.paper-scroll')!.getBoundingClientRect().top
    const box = el.getBoundingClientRect()
    return box.top < top && box.bottom > top
  })).toBe(true)
  await expect(pane(page).locator('figure.media-file video')).toHaveCount(0)
  return actual
}

for (const target of [video, passage]) {
  const label = target.text ? 'no texto antes do vídeo' : 'dentro da miniatura do vídeo'
  test('reiniciar mantém a posição de leitura ' + label, async ({ app, page, dataDir }) => {
    await prepare(page)
    const expected = await position(page, target)
    const exited = once(app.process(), 'exit')
    const closed = app.waitForEvent('close')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    await Promise.all([closed, exited])
    const reopened = await launch(dataDir)
    try {
      const next = await reopened.firstWindow()
      await expect(tab(next, 'Aulas')).toHaveAttribute('aria-selected', 'true')
      await checkPosition(next, target, expected)
    } finally {
      await closeTestApp(reopened)
    }
  })
}

test('trocar de aba recupera a posição de cada nota com miniaturas de vídeo', async ({ page }) => {
  await prepare(page)
  const first = await position(page, video)
  await tab(page, 'Revisão').click()
  await expect(tab(page, 'Revisão')).toHaveAttribute('aria-selected', 'true')
  await settled(page)
  const second = await position(page, passage)
  await tab(page, 'Aulas').click()
  await expect(tab(page, 'Aulas')).toHaveAttribute('aria-selected', 'true')
  await checkPosition(page, video, first)
  await tab(page, 'Revisão').click()
  await expect(tab(page, 'Revisão')).toHaveAttribute('aria-selected', 'true')
  await checkPosition(page, passage, second)
})

test('sair da aba antes de a miniatura carregar conserva o ponto original', async ({ page }) => {
  await prepare(page)
  const target = { ...video, inset: 125 }
  const first = await position(page, target)
  await tab(page, 'Revisão').click()
  await settled(page)
  // Hold back the video decoder for this visit only. Switching tabs again
  // must not turn the temporary height of the caption into a reading point.
  await page.evaluate(() => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')!
    Object.defineProperty(HTMLMediaElement.prototype, 'src', { ...descriptor, set() {} })
    window.addEventListener('resume-video', () => {
      Object.defineProperty(HTMLMediaElement.prototype, 'src', descriptor)
    }, { once: true })
  })
  await tab(page, 'Aulas').click()
  const card = anchor(page, target)
  await expect(card).toBeInViewport()
  await expect(card.locator('canvas')).toHaveCount(0)
  await tab(page, 'Revisão').click()
  await expect(tab(page, 'Revisão')).toHaveAttribute('aria-selected', 'true')
  await page.evaluate(() => window.dispatchEvent(new Event('resume-video')))
  await tab(page, 'Aulas').click()
  await checkPosition(page, target, first)
})
