import { mediaPath } from '../synthetic/paths'
import { spawnSync } from 'node:child_process'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

const fixture = (name: string) => mediaPath('playback/' + name)
const ffprobe = spawnSync('ffprobe', ['-v', 'error', '-protocols'], { encoding: 'utf8', windowsHide: true })
const canProbe = ffprobe.status === 0 && /\bfd\b/.test(ffprobe.stdout)
const canConvert = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0

async function drop(page: Page, names: string[]) {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.fill('Destino')
  const target = (await editor.getByText('Destino', { exact: true }).boundingBox())!
  const session = await page.context().newCDPSession(page)
  try {
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const)
      await session.send('Input.dispatchDragEvent', {
        type, x: target.x + 2, y: target.y + target.height / 2,
        data: { files: names.map(fixture), items: [], dragOperationsMask: 1 },
      })
  } finally {
    await session.detach()
  }
  const cards = editor.locator('.media-file')
  await expect(cards).toHaveCount(names.length)
  return (name: string) => cards.filter({ has: page.getByText(name, { exact: true }) })
}

async function menu(target: Locator) {
  await target.getByRole('button', { name: 'Marcadores de tempo' }).click()
  return target.page().getByRole('group', { name: 'Marcadores de tempo' })
}

async function speed(target: Locator, label: string) {
  const choices = await menu(target)
  await choices.getByRole('button', { name: /Velocidade de reprodução/ }).click()
  const speeds = target.page().getByRole('group', { name: 'Velocidade de reprodução' })
  await speeds.getByRole('button', { name: label, exact: true }).click()
}

test('arquivos arrastados aceitam velocidade antes da abertura e o áudio não oferece quadros', async ({ page }) => {
  const card = await drop(page, ['video.mp4', 'audio.mp3'])
  const movie = card('video.mp4')
  await speed(movie, '0,1×')
  const video = movie.locator('video')
  await expect(video).toHaveCount(0)
  await movie.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  await expect(video).toHaveJSProperty('playbackRate', .1)
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0)
  await page.keyboard.press('BracketRight')
  await expect(video).toHaveJSProperty('paused', true)
  if (canProbe) await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(.25, 4)
  await speed(movie, '4×')
  await expect(video).toHaveJSProperty('playbackRate', 4)
  const audio = card('audio.mp3')
  await speed(audio, '0,5×')
  await audio.getByRole('button', { name: /^Reproduzir áudio/ }).click()
  await expect(audio.locator('audio')).toHaveJSProperty('playbackRate', .5)
  await expect((await menu(audio)).getByRole('button', { name: /quadro/i })).toHaveCount(0)
})

for (const control of ['miniatura', 'centro', 'botão nativo']) {
  test(`os colchetes pausam e mudam um quadro após iniciar pelo controle de vídeo (${control})`, async ({ page }) => {
    const card = (await drop(page, ['video.mp4']))('video.mp4')
    await speed(card, '0,1×')
    const video = card.locator('video')
    const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
    if (control === 'miniatura') await card.locator('.media-video-thumbnail').click()
    else {
      await card.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
      await expect.poll(time).toBeGreaterThan(0)
      await video.evaluate((v: HTMLVideoElement) => { v.pause(); v.currentTime = 0 })
      await expect(video).toHaveJSProperty('seeking', false)
      if (control === 'centro') await video.click()
      else {
        await video.hover()
        const box = (await video.boundingBox())!
        await page.mouse.click(box.x + 24, box.y + box.height - 32)
      }
    }
    await expect.poll(time).toBeGreaterThan(0)
    // Locator.press() would move focus away from the control under test.
    await page.keyboard.press('BracketRight')
    await expect(video).toHaveJSProperty('paused', true)
    if (canProbe) {
      await expect.poll(time).toBeCloseTo(.25, 4)
      await page.keyboard.press('BracketLeft')
      await expect.poll(time).toBeCloseTo(0, 4)
      await expect(video).toHaveJSProperty('paused', true)
    }
  })
}

test('os comandos de quadro mostram o instante decodificado no MP4, MKV e WebM e preservam a pausa', async ({ page }) => {
  test.skip(!canProbe, 'Este teste requer o protocolo fd do FFprobe.')
  const names = ['video.mp4', 'video.mkv', 'video.webm']
  if (canConvert) names.push('legacy-video.mkv')
  const card = await drop(page, names)
  for (const name of names) {
    const item = card(name)
    const video = item.locator('video')
    await speed(item, '0,5×')
    await (await menu(item)).getByRole('button', { name: /Próximo quadro/ }).click()
    await expect(video).toHaveJSProperty('paused', true)
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(.25, 4)
    await expect(video).toHaveJSProperty('playbackRate', .5)
    await expect(video).toHaveJSProperty('seeking', false)
    // Inspect the timestamp Chromium actually presented, independently of
    // the value assigned to currentTime. Each test clip has four frames/s.
    await video.evaluate((v: HTMLVideoElement) => {
      const observe: VideoFrameRequestCallback = (_, frame) => {
        v.dataset.frameTime = String(frame.mediaTime)
        v.requestVideoFrameCallback(observe)
      }
      v.requestVideoFrameCallback(observe)
    })
    const displayed = () => video.evaluate(el => Number(el.dataset.frameTime))
    await video.press('BracketRight')
    await expect.poll(displayed).toBeCloseTo(.5, 4)
    await video.press('BracketLeft')
    await expect.poll(displayed).toBeCloseTo(.25, 4)
    await video.press('BracketRight')
    await video.press('BracketRight')
    await expect.poll(displayed).toBeCloseTo(.75, 4)
    await expect(video).toHaveJSProperty('paused', true)
    await (await menu(item)).getByRole('button', { name: 'Controles de precisão' }).click()
    await expect(item.locator('.precision-time')).toHaveText('00:00.750')
    if (name === 'video.mp4') {
      await item.getByRole('button', { name: 'Marcar este instante' }).click()
      const mark = page.getByRole('dialog', { name: 'Marcar este instante' })
      await expect(mark.getByLabel('Instante', { exact: true })).toHaveValue('0:00.750')
      await mark.getByRole('button', { name: 'Salvar' }).click()
      await (await menu(item)).getByRole('button', { name: 'Marcadores desta mídia' }).click()
      const list = page.getByRole('dialog', { name: 'Marcadores desta mídia' })
      await expect(list.getByRole('button', { name: '0:00.750', exact: true })).toBeVisible()
      await list.getByRole('button', { name: 'Fechar', exact: true }).click()
    }
    await item.getByRole('button', { name: /^Recolher vídeo/ }).click()
  }
})

test('o leitor de propriedades permite avançar um quadro e retomar no instante exato', async ({ page }) => {
  test.skip(!canProbe, 'Este teste requer o protocolo fd do FFprobe.')
  const ref = await page.evaluate(async file => {
    const api = window.desktop
    const media = await api.importMedia(file)
    const pageId = (await api.preferences()).lastPageId!
    await api.updateHeaders((await api.headers()).revision, { type: 'page', pageId,
      layout: { fields: [{ kind: 'name' }, { kind: 'file', value: media.src, name: 'Cena', display: 'link' }] } })
    return media
  }, fixture('video.mp4'))
  await page.reload()
  const open = page.getByRole('button', { name: 'Abrir Cena', exact: true })
  await open.click()
  const reader = page.getByRole('complementary', { name: 'Leitor lateral' })
  const video = reader.locator('video')
  await expect(reader.getByLabel('Instante', { exact: true })).toHaveValue('00:00')
  await speed(reader, '1,5×')
  await expect(video).toHaveJSProperty('playbackRate', 1.5)
  await video.press('BracketRight')
  await expect.poll(() => page.evaluate(async ref => (await window.desktop.attachmentDocument(ref)).position, ref)).toBe(.25)
  await reader.getByRole('button', { name: 'Fechar leitor' }).click()
  await open.click()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(.25, 4)
  await expect(video).toHaveJSProperty('paused', true)
})

test('o ajuste fino lembra a velocidade e respeita os atalhos e a roda escolhidos', async ({ page }) => {
  const card = (await drop(page, ['video.mp4']))('video.mp4')
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const prefs = page.getByRole('dialog', { name: 'Preferências' })
  await prefs.getByRole('switch', { name: 'Lembrar a velocidade de cada mídia' }).check()
  const keys = prefs.getByLabel('Teclas para mudar de quadro')
  await expect(keys).toHaveValue('brackets')
  await keys.selectOption('auto')
  await prefs.getByLabel('Roda do mouse quadro a quadro').selectOption('normal')
  await prefs.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(prefs).toHaveCount(0)
  const choices = await menu(card)
  await expect(choices.getByRole('button', { name: /Quadro anterior/ }).locator('kbd:visible')).toHaveText('Shift+←')
  await expect(choices.getByRole('button', { name: /Próximo quadro/ }).locator('kbd:visible')).toHaveText('Shift+→')
  await choices.getByRole('button', { name: /Velocidade de reprodução/ }).click()
  const panel = page.getByRole('group', { name: 'Velocidade de reprodução' })
  const faster = panel.getByRole('button', { name: 'Aumentar velocidade' })
  await faster.click()
  await expect(panel.locator('output')).toHaveText('1,1×')
  await panel.getByRole('button', { name: 'Diminuir velocidade' }).click()
  await expect(panel.locator('output')).toHaveText('1×')
  await faster.click()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Conteúdo da nota' }).press('Control+s')
  await page.reload()
  await card.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const video = card.locator('video')
  await expect(video).toHaveJSProperty('playbackRate', 1.1)
  await expect(video).toHaveJSProperty('paused', false)
  await page.keyboard.press('Shift+ArrowRight')
  await expect(video).toHaveJSProperty('paused', true)
  if (canProbe) {
    const current = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
    await video.press('ArrowRight')
    await expect.poll(current).toBeGreaterThanOrEqual(.5)
    const now = await current()
    await video.press('Comma')
    await expect.poll(current).toBeCloseTo(now - .25, 3)
    await video.hover()
    await page.mouse.wheel(0, 80)
    await expect.poll(current).toBeCloseTo(now, 3)
  }
})

test('o botão nativo de pausa devolve o atalho de quadro ao vídeo', async ({ page }) => {
  const card = (await drop(page, ['video.mp4']))('video.mp4')
  await speed(card, '0,1×')
  await card.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const video = card.locator('video')
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await expect.poll(time).toBeGreaterThan(0)
  await video.hover()
  const box = (await video.boundingBox())!
  // Chromium sets paused before dispatching the native pause event.
  await video.evaluate(v => v.addEventListener('pause', () => { v.dataset.pause = 'received' }, { once: true }))
  await page.mouse.click(box.x + 24, box.y + box.height - 32)
  await expect(video).toHaveAttribute('data-pause', 'received')
  const paused = await time()
  await page.keyboard.press('BracketRight')
  await expect.poll(time).toBeGreaterThan(paused)
  if (canProbe) expect(await time()).toBeCloseTo(.25, 4)
  await expect(video).toHaveJSProperty('paused', true)
})
