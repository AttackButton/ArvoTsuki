import { animation as animatedImage } from '../synthetic/images'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './studyFixture'

// Two 64 × 40 frames, red then blue. Only the second frame's duration differs.
const clips = [
  { name: 'Pisca.gif', data: animatedImage('gif', 80) },
  { name: 'Quadros.webp', data: animatedImage('webp', 80) },
]

test('arrastar GIF e WebP, avançar em pausa e alterar a velocidade sem modificar a nota', async ({ page, dataDir }) => {
  const files = await Promise.all(clips.map(async ({ name, data }) => {
    const path = join(dataDir, name)
    await writeFile(path, data)
    return path
  }))
  const id = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ localAnimationMode: 'click' })
    await api.savePage(id, '', (await api.readPage(id)).revision)
    return id
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const paragraph = editor.locator('p').first()
  const bounds = (await paragraph.boundingBox())!
  const session = await page.context().newCDPSession(page)
  try {
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const)
      await session.send('Input.dispatchDragEvent', {
        type, x: bounds.x + 3, y: bounds.y + bounds.height / 2, data: { files, items: [], dragOperationsMask: 1 },
      })
  } finally { await session.detach() }
  const cards = editor.locator('.animation-card')
  await expect(cards).toHaveCount(2)
  await expect(cards.locator('img:visible')).toHaveCount(2)
  await editor.press('Control+s')
  const saved = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
  await expect.poll(saved).toContain('.webp')
  const before = await saved()
  for (const card of await cards.all()) {
    await card.getByRole('button', { name: 'Opções da animação' }).click()
    await page.getByRole('group', { name: 'Marcadores de tempo' }).getByRole('button', { name: 'Controles de precisão', exact: true }).click()
    const controls = card.getByRole('group', { name: 'Controles de precisão' })
    await controls.getByRole('button', { name: 'Próximo quadro' }).click()
    await expect(controls).toContainText('Quadro 2 de 2')
    await expect(controls).toContainText('00:00.250')
    const color = (channel: number) => card.locator('canvas').evaluate((el: HTMLCanvasElement, channel) =>
      el.getContext('2d')!.getImageData(10, 10, 1, 1).data[channel], channel)
    expect(await color(2)).toBeGreaterThan(230)
    await controls.getByRole('button', { name: 'Marcar este instante', exact: true }).click()
    const form = page.getByRole('dialog', { name: 'Marcar este instante', exact: true })
    await expect(form.getByLabel('Instante', { exact: true })).toHaveValue('0:00.250')
    await form.getByLabel('Título (opcional)').fill('Quadro azul')
    await form.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(form).toHaveCount(0)
    const img = card.locator('img')
    await img.click()
    await expect(img).toBeFocused()
    await page.keyboard.press('BracketLeft')
    await expect(controls).toContainText('Quadro 1 de 2')
    expect(await color(0)).toBeGreaterThan(230)
    await card.getByRole('button', { name: 'Opções da animação' }).click()
    const menu = page.getByRole('group', { name: 'Marcadores de tempo', exact: true })
    await menu.getByRole('button', { name: 'Marcadores desta mídia', exact: true }).click()
    const list = page.getByRole('dialog', { name: 'Marcadores desta mídia', exact: true })
    await list.getByRole('button', { name: '0:00.250 Quadro azul', exact: true }).click()
    await expect(list).toHaveCount(0)
    await expect(controls).toContainText('Quadro 2 de 2')
    await expect(controls).toContainText('00:00.250')
    await expect(card.getByRole('button', { name: /^Retomar/ })).toBeVisible()
    expect(await color(2)).toBeGreaterThan(230)
    await img.click()
    await page.keyboard.press('BracketLeft')
    await expect(controls).toContainText('Quadro 1 de 2')
    await page.keyboard.press('BracketRight')
    await expect(controls).toContainText('Quadro 2 de 2')
    const speed = controls.getByRole('button', { name: 'Velocidade de reprodução' })
    await speed.click()
    await page.getByRole('group', { name: 'Velocidade de reprodução' }).getByRole('button', { name: '0,1×', exact: true }).click()
    await expect(speed).toHaveText('0,1×')
    await expect(controls).toContainText('Quadro 2 de 2')
    await expect(card.getByRole('button', { name: /^Retomar/ })).toBeVisible()
  }
  expect(await saved()).toBe(before)
  await editor.press('Control+End')
  await editor.press('Enter')
  await expect(editor).toBeFocused()
  await page.keyboard.insertText('Texto ')
  await page.keyboard.press('BracketLeft')
  await page.keyboard.insertText('nota')
  await page.keyboard.press('BracketRight')
  await expect(editor).toContainText('Texto [nota]')
  await expect(cards.locator('.precision-frame')).toHaveText(['Quadro 2 de 2', 'Quadro 2 de 2'])
})
