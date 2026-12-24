import { mediaPath } from '../synthetic/paths'
import type { Locator } from '@playwright/test'
import { animation } from '../synthetic/images'
import { expect, test } from './electronFixture'

// Keep the source palettes and compressed pixels. Only frame 15 is blue.
// Seven pairs of 40 and 90 ms place it at 0:00.910, independently of the
// longer final frames. Estimating from the average duration would miss it.
function variableFrames(format: 'gif' | 'webp') {
  const data = animation(format)
  const gif = format === 'gif'
  const marker = gif ? Buffer.from([0x21, 0xf9, 4]) : Buffer.from('ANMF')
  const first = data.indexOf(marker), second = data.lastIndexOf(marker)
  const red = data.subarray(first, second)
  const blue = data.subarray(second, gif ? -1 : data.length)
  const frames = Array.from({ length: 16 }, (_, i) => {
    const frame = Buffer.from(i === 14 ? blue : red)
    const ms = i === 15 ? 560 : i === 14 ? 300 : i % 2 ? 90 : 40
    if (gif) frame.writeUInt16LE(ms / 10, 4)
    else frame.writeUIntLE(ms, 20, 3)
    return frame
  })
  const result = Buffer.concat([data.subarray(0, first), ...frames, gif ? data.subarray(-1) : Buffer.alloc(0)])
  if (!gif) result.writeUInt32LE(result.length - 8, 4)
  return result.toString('base64')
}

async function menu(card: Locator) {
  await card.getByRole('button', { name: /^(Opções da animação|Marcadores de tempo)$/ }).click()
  return card.page().getByRole('group', { name: 'Marcadores de tempo', exact: true })
}

async function togglePosition(card: Locator) {
  await (await menu(card)).getByRole('button', { name: /^Mostrar (quadro|tempo) atual$/ }).click()
}

for (const format of ['gif', 'webp'] as const) {
  test(format.toUpperCase() + ' volta ao quadro 15 pelo número após reabrir e mostra o quadro atual', async ({ page }) => {
    const note = await page.evaluate(async ({ name, data }) => {
      const api = window.desktop
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
      const { src } = await api.importImage({ kind: 'bytes', name, bytes })
      const { id } = await api.create('page', null, 'Sequência', '![Cores](' + src + ')')
      await api.setPreferences({ lastPageId: id, openPageIds: [id], localAnimationMode: 'click' })
      return { id, src, markdown: (await api.readPage(id)).markdown }
    }, { name: 'Quadros.' + format, data: variableFrames(format) })
    await page.reload()
    const card = page.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('.animation-card')
    await expect(card.locator('img')).toBeVisible()
    await (await menu(card)).getByRole('button', { name: /^Marcar este instante/ }).click()
    const form = page.getByRole('dialog', { name: 'Marcar este instante' })
    await form.getByRole('radio', { name: 'Quadro', exact: true }).check()
    const field = form.getByLabel('Número do quadro')
    await expect(field).toHaveValue('1')
    await field.fill('17')
    await form.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(form.getByRole('alert')).toContainText('entre 1 e 16')
    await field.fill('15')
    await form.getByLabel('Título (opcional)').fill('Azul')
    await form.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(form).toBeHidden()
    const marks = () => page.evaluate(src => window.desktop.mediaBookmarks(src), note.src)
    expect(await marks()).toMatchObject([{ frame: 15, seconds: .91, title: 'Azul' }])
    await expect(card.locator('canvas')).toHaveCount(0)

    await page.reload()
    await expect(card.locator('img')).toBeVisible()
    await (await menu(card)).getByRole('button', { name: 'Marcadores desta mídia' }).click()
    const entry = page.getByRole('dialog', { name: 'Marcadores desta mídia' }).locator('.media-bookmark-seek')
    await expect(entry).toContainText('Quadro 15')
    await expect(entry).toContainText('Azul')
    await entry.click()
    await expect(card.getByRole('button', { name: /^Retomar/ })).toBeVisible()
    const blue = () => card.locator('canvas').evaluate((canvas: HTMLCanvasElement) =>
      canvas.getContext('2d')!.getImageData(10, 10, 1, 1).data[2])
    await expect.poll(blue).toBeGreaterThan(230)
    const position = card.locator('.media-position')
    await expect(position).toBeHidden()
    await togglePosition(card)
    await expect(position).toContainText('Quadro 15 de 16')
    await (await menu(card)).getByRole('button', { name: 'Controles de precisão', exact: true }).click()
    await expect(card.locator('.precision-time')).toHaveText('00:00.910')
    await card.locator('img').click()
    await page.keyboard.press('BracketLeft')
    await expect(position).toContainText('Quadro 14 de 16')
    await expect.poll(blue).toBeLessThan(50)
    const options = await menu(card)
    await expect(options.getByRole('button', { name: 'Mostrar quadro atual' })).toHaveAttribute('aria-pressed', 'true')
    await options.getByRole('button', { name: 'Marcar este instante (Quadro 14)' }).click()
    await form.getByRole('radio', { name: 'Quadro', exact: true }).check()
    await expect(field).toHaveValue('14')
    await form.getByRole('button', { name: 'Cancelar' }).click()
    await card.locator('img').click()
    await page.keyboard.press('BracketRight')
    await expect(position).toContainText('Quadro 15 de 16')
    await expect.poll(blue).toBeGreaterThan(230)
    await card.getByRole('button', { name: /^Retomar/ }).click()
    await expect.poll(() => position.textContent(), { intervals: [60, 90] }).toContain('Quadro 16 de 16')
    await togglePosition(card)
    await expect(position).toBeHidden()
    await (await menu(card)).getByRole('button', { name: 'Marcadores desta mídia' }).click()
    const list = page.getByRole('dialog', { name: 'Marcadores desta mídia' })
    const edit = page.getByRole('dialog', { name: 'Editar marcador' })
    await list.getByRole('button', { name: /Editar marcador em Quadro 15/ }).click()
    await expect(edit.getByLabel('Número do quadro')).toHaveValue('15')
    await edit.getByRole('radio', { name: 'Por tempo' }).check()
    await expect(edit.getByLabel('Instante', { exact: true })).toHaveValue('0:00.910')
    await edit.getByRole('button', { name: 'Salvar' }).click()
    await expect(entry).toHaveText('0:00.910 Azul')
    expect((await marks())[0]).not.toHaveProperty('frame')
    expect(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, note.id)).toBe(note.markdown)
  })
}

for (const [kind, file] of [['audio', 'audio.mp3'], ['video', 'video.mp4']] as const) {
  test(file + ' mostra o tempo atual ao buscar no player e permite ocultar o indicador', async ({ page }) => {
    await page.evaluate(async path => {
      const api = window.desktop
      const { src, name } = await api.importMedia(path)
      const card = '<figure data-notarium="media"><a href="' + src + '">' + name + '</a></figure>'
      const { id } = await api.create('page', null, 'Análise', card)
      await api.setPreferences({ lastPageId: id, openPageIds: [id], localMediaMode: 'click', showLocalVideoThumbnails: false })
    }, mediaPath('playback/' + file))
    await page.reload()
    const card = page.locator('figure.media-file')
    const position = card.locator('.media-position')
    await card.getByRole('button', { name: /^Reproduzir/ }).click()
    const player = card.locator(kind)
    await expect(player).toHaveJSProperty('paused', false)
    await player.evaluate((el: HTMLMediaElement) => { el.pause(); el.currentTime = .25 })
    await expect(position).toBeHidden()
    await togglePosition(card)
    await expect(position).toContainText(/0:00\b/)
    await player.evaluate((el: HTMLMediaElement) => { el.currentTime = 1.25 })
    await expect(position).toContainText(/0:01\b/)
    if (kind === 'video') {
      await card.hover()
      const handle = card.locator('.object-handle.resize-height')
      await expect(handle).toBeVisible()
      const bottom = await position.evaluate(label => {
        const range = document.createRange()
        range.selectNodeContents(label)
        return range.getBoundingClientRect().bottom
      })
      expect(bottom).toBeLessThan((await handle.boundingBox())!.y)
    }
    await expect(player).toHaveJSProperty('paused', true)
    await (await menu(card)).getByRole('button', { name: /^Marcar este instante/ }).click()
    const form = page.getByRole('dialog', { name: 'Marcar este instante' })
    await expect(form.getByLabel('Instante', { exact: true })).toBeVisible()
    await expect(form.getByRole('radio', { name: 'Quadro' })).toHaveCount(0)
    await form.getByRole('button', { name: 'Cancelar' }).click()
    await togglePosition(card)
    await expect(position).toBeHidden()
  })
}
