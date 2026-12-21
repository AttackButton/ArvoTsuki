import { mediaPath } from '../synthetic/paths'
import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

async function openClip(page: Page, format: string) {
  await page.setViewportSize({ width: 1440, height: 960 })
  const id = await page.evaluate(async file => {
    const api = window.desktop
    const { src } = await api.importMedia(file)
    const id = (await api.preferences()).lastPageId!
    const clip = '<figure data-notarium="media"><a href="' + src + '">Aula</a></figure>'
    await api.savePage(id, ['Linha acima', clip, 'Linha abaixo'].join('\n\n'), (await api.readPage(id)).revision)
    return id
  }, mediaPath('playback/video.' + format))
  const saved = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
  const before = await saved()
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const card = editor.locator('figure.media-file')
  const video = card.locator('video')
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await card.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  await expect.poll(time).toBeGreaterThan(0)
  await video.click()
  await expect(video).toHaveJSProperty('paused', true)
  const duration = await video.evaluate((v: HTMLVideoElement) => {
    v.playbackRate = .1
    v.currentTime = v.duration / 2
    return v.duration
  })
  await expect(video).toHaveJSProperty('seeking', false)
  return { editor, card, video, time, duration, saved, before }
}

for (const format of ['mp4', 'mkv', 'webm']) {
  test(`arrastar a linha do tempo do ${format} preserva o cartão, o clique e os atalhos`, async ({ page }) => {
    const { card, video, time, duration, saved, before } = await openClip(page, format)
    const drags = await card.evaluateHandle(el => {
      const events: string[] = []
      el.addEventListener('dragstart', () => events.push('dragstart'))
      return events
    })
    await video.hover()
    const box = (await video.boundingBox())!
    // Chromium's native scrubber occupies the bottom 24 px. Start on the
    // thumb at half duration and use a real pointer gesture, including release.
    const drag = async (from: number, to: number, y = box.y + box.height - 12) => {
      await page.mouse.move(box.x + box.width * from, y)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * to, y, { steps: 12 })
      await page.mouse.up()
      expect(await drags.evaluate(events => events)).toEqual([])
      await expect(video).toHaveJSProperty('seeking', false)
    }
    await drag(.5, .74)
    const pausedAt = await time()
    expect(pausedAt / duration).toBeGreaterThan(.7)
    expect(pausedAt / duration).toBeLessThan(.85)
    await expect(video).toHaveJSProperty('paused', true)
    // Do not refocus the video before sending the keys.
    await page.keyboard.press('BracketRight')
    await expect.poll(time).toBeGreaterThan(pausedAt)
    await page.keyboard.press('BracketLeft')
    await expect.poll(time).toBeLessThanOrEqual(pausedAt + .001)
    await video.click()
    await expect(video).toHaveJSProperty('paused', false)
    await drag(.72, .25)
    await expect(video).toHaveJSProperty('paused', false)
    expect((await time()) / duration).toBeLessThan(.35)
    await page.keyboard.press('BracketRight')
    await expect(video).toHaveJSProperty('paused', true)
    await drag(.3, .6, box.y + box.height / 2)
    await expect(card).toHaveCount(1)
    expect(await video.boundingBox()).toEqual(box)
    await page.keyboard.press('Control+s')
    await page.reload()
    await expect(card).toHaveCount(1)
    expect(await saved()).toBe(before)
  })
}

test('Tab no cartão local altera só o recuo da seleção do editor', async ({ page }) => {
  const { editor, card, video, time, duration } = await openClip(page, 'mp4')
  const above = editor.getByText('Linha acima', { exact: true })
  const below = editor.getByText('Linha abaixo', { exact: true })
  const left = () => card.evaluate(el => el.getBoundingClientRect().left)
  const original = await left()
  async function indentAndRestore(lines = false) {
    await expect(editor).toBeFocused()
    await expect(card).toHaveClass(lines ? /media-range-selected/ : /ProseMirror-selectednode/)
    await page.keyboard.press('Tab')
    await expect.poll(left).toBeGreaterThan(original + 8)
    if (lines) {
      await expect(above).toHaveAttribute('data-indent', '1')
      await expect(below).toHaveAttribute('data-indent', '1')
    } else await expect(editor.locator('p[data-indent]')).toHaveCount(0)
    await page.keyboard.press('Shift+Tab')
    await expect.poll(left).toBeCloseTo(original, 0)
    await expect(editor.locator('p[data-indent]')).toHaveCount(0)
    await expect(video).toHaveJSProperty('paused', true)
    expect(await time()).toBeCloseTo(duration / 2, 3)
  }
  await card.locator('figcaption strong').click()
  await indentAndRestore()
  await card.locator('figcaption').click({ position: { x: 4, y: 4 } })
  await indentAndRestore()
  await above.click()
  await video.click({ modifiers: ['Control'] })
  await indentAndRestore()
  await above.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Control+Shift+End')
  await indentAndRestore(true)
})

test('Tab no cartão local percorre o player e os botões sem recuar o vídeo', async ({ page }) => {
  const { card, video } = await openClip(page, 'mp4')
  const controls = [
    card.getByRole('slider', { name: 'Largura do vídeo' }),
    card.getByRole('slider', { name: 'Altura do vídeo' }),
    card.getByRole('slider', { name: 'Tamanho do vídeo' }),
    card.getByRole('button', { name: /^Recolher vídeo/ }),
    card.getByRole('button', { name: /^Salvar arquivo/ }),
    card.getByRole('button', { name: 'Marcadores de tempo' }),
  ]
  const left = () => card.evaluate(el => el.getBoundingClientRect().left)
  const original = await left()
  async function visitControls() {
    await expect(video).toBeFocused()
    // Chromium exposes the video as the active element throughout its native controls.
    for (let i = 0; i < 12 && await video.evaluate(el => el === document.activeElement); i++)
      await page.keyboard.press('Tab')
    await expect(controls[0]).toBeFocused()
    for (const control of controls.slice(1)) {
      await page.keyboard.press('Tab')
      await expect(control).toBeFocused()
    }
    expect(await left()).toBeCloseTo(original, 0)
    for (const control of [video, ...controls.slice(0, -1)].reverse()) {
      await page.keyboard.press('Shift+Tab')
      await expect(control).toBeFocused()
    }
    expect(await left()).toBeCloseTo(original, 0)
  }
  // openClip paused by clicking the picture, leaving focus on the video.
  await visitControls()
  await expect(video).toHaveJSProperty('paused', true)
  await video.hover()
  const box = (await video.boundingBox())!
  await page.mouse.click(box.x + 24, box.y + box.height - 32)
  await expect(video).toHaveJSProperty('paused', false)
  await visitControls()
  await expect(video).toHaveJSProperty('paused', false)
})

test('arrastar entre linhas nos dois sentidos inclui o vídeo aberto na seleção e na cópia', async ({ page, app }) => {
  const { editor, card, video, time, duration } = await openClip(page, 'mp4')
  const above = (await editor.getByText('Linha acima', { exact: true }).boundingBox())!
  const below = (await editor.getByText('Linha abaixo', { exact: true }).boundingBox())!
  const start = { x: above.x + 1, y: above.y + above.height / 2 }
  const end = { x: below.x + below.width - 2, y: below.y + below.height / 2 }
  for (const [from, to] of [[start, end], [end, start]]) {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 30 })
    await page.mouse.up()
    await expect(card).toHaveClass(/media-range-selected/)
    await app.evaluate(({ clipboard }) => clipboard.clear())
    await page.keyboard.press('Control+c')
    const html = await app.evaluate(async ({ clipboard }) => (await (await clipboard.read())[0].getType('text/html')).text())
    expect(html).toMatch(/Linha acima.*data-notarium="media".*Aula.*Linha abaixo/s)
    await expect(video).toHaveJSProperty('paused', true)
    expect(await time()).toBeCloseTo(duration / 2, 3)
    await page.keyboard.press('Escape')
  }
})
