import { animation as animatedImage } from '../synthetic/images'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

// Two 64 × 40 frames, red then blue. Only the second frame's duration differs.
const clips = [
  { name: 'Pisca.gif', data: animatedImage('gif', 80) },
  { name: 'Quadros.webp', data: animatedImage('webp', 80) },
]

async function openAnimations(page: Page, dataDir: string) {
  const sources = ['80524232-2a14-4e8b-a17e-b49456a60d69.gif', '234d9bd1-eac5-4172-b774-9fc4c400465a.webp']
  for (const [i, file] of sources.entries())
    await writeFile(join(dataDir, 'assets', file), clips[i].data)
  const id = await page.evaluate(async sources => {
    const api = window.desktop, id = (await api.preferences()).lastPageId!
    await api.setPreferences({ localAnimationMode: 'click' })
    const markdown = ['Início', ...sources.map(file => '![Teste](../assets/' + file + ')'), 'Fim'].join('\n\n')
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    return id
  }, sources)
  const saved = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
  const before = await saved()
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const cards = editor.locator('.animation-card')
  await expect(cards.locator('img:visible')).toHaveCount(2)
  return { editor, cards, before, saved }
}

async function indentSelected(page: Page, editor: Locator, card: Locator) {
  await page.keyboard.press('Tab')
  await expect(editor).toBeFocused()
  await expect(card).toHaveClass(/ProseMirror-selectednode/)
  await expect(editor.locator('p[data-indent]')).toHaveCount(1)
  await expect(editor.locator('p[data-indent="1"] .animation-card.ProseMirror-selectednode')).toHaveCount(1)
}

test('Tab e Shift+Tab recuam só a linha do GIF ou WebP selecionado pela legenda ou pela imagem', async ({ page, dataDir }) => {
  const { editor, cards } = await openAnimations(page, dataDir)
  const indented = editor.locator('p[data-indent]')
  for (const card of await cards.all()) {
    await editor.getByText('Início', { exact: true }).click()
    await card.locator('.animation-name').click()
    await expect(editor).toBeFocused()
    await expect(card).toHaveClass(/ProseMirror-selectednode/)
    await indentSelected(page, editor, card)
    await page.keyboard.press('Control+z')
    await expect(indented).toHaveCount(0)
    await expect(card.getByRole('button', { name: /^Reproduzir/ })).toBeVisible()

    await card.getByRole('button', { name: 'Opções da animação' }).click()
    await page.getByRole('group', { name: 'Marcadores de tempo' }).getByRole('button', { name: 'Controles de precisão', exact: true }).click()
    const image = card.locator('img')
    const frame = card.locator('.precision-frame')
    await image.click()
    await expect(image).toBeFocused()
    await page.keyboard.press('BracketRight')
    await expect(frame).toHaveText('Quadro 2 de 2')
    await indentSelected(page, editor, card)
    await image.click()
    await expect(image).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(indented).toHaveCount(0)
    await expect(editor).toBeFocused()
    await expect(card).toHaveClass(/ProseMirror-selectednode/)
    await expect(frame).toHaveText('Quadro 2 de 2')
    await page.keyboard.press('BracketLeft')
    await expect(frame).toHaveText('Quadro 1 de 2')
  }
})

test('Tab e Shift+Tab percorrem os controles de GIF e WebP e voltam ao cartão no editor', async ({ page, dataDir }) => {
  const { editor, cards } = await openAnimations(page, dataDir)
  const indented = editor.locator('p[data-indent]')
  const back = async (target: Locator) => {
    await page.keyboard.press('Shift+Tab')
    await expect(target).toBeFocused()
  }
  for (const [i, card] of (await cards.all()).entries()) {
    // Leave the text caret elsewhere before the player selects the object.
    await editor.getByText('Início', { exact: true }).click()
    await card.getByRole('button', { name: /^Reproduzir/ }).click()
    const stop = card.getByRole('button', { name: /^Parar/ })
    await expect(stop).toBeFocused()
    await expect(card).toHaveClass(/ProseMirror-selectednode/)
    await page.keyboard.press('Tab')
    await expect(card.getByRole('button', { name: /^Pausar/ })).toBeFocused()
    await back(stop)
    // Reaching the image by keyboard continues focus traversal in both directions.
    const image = card.locator('img')
    await back(image)
    await page.keyboard.press('Tab')
    await expect(stop).toBeFocused()
    await back(image)
    if (i) {
      const previous = cards.first()
      await back(previous.getByRole('button', { name: 'Opções da animação' }))
      await back(previous.getByRole('button', { name: /^Pausar/ }))
      await back(previous.getByRole('button', { name: /^Parar/ }))
      await back(previous.locator('img'))
    }
    await back(editor)
    await expect(indented).toHaveCount(0)
    await expect(card).toHaveClass(/ProseMirror-selectednode/)
    await indentSelected(page, editor, card)
    await page.keyboard.press('Shift+Tab')
    await expect(indented).toHaveCount(0)
    await expect(card.getByRole('button', { name: /^Pausar/ })).toBeVisible()
  }
})

test('Tab recua os dois cartões escolhidos com Ctrl e preserva só essas linhas ao reabrir', async ({ page, dataDir }) => {
  const { editor, cards, before, saved } = await openAnimations(page, dataDir)
  const indented = editor.locator('p[data-indent="1"] .animation-card')
  await editor.press('Control+Home')
  for (const card of await cards.all()) await card.locator('img').click({ modifiers: ['Control'] })
  await expect(editor.locator('.animation-card.media-range-selected')).toHaveCount(2)
  await page.keyboard.press('Tab')
  await expect(indented).toHaveCount(2)
  await page.keyboard.press('Shift+Tab')
  await expect(editor.locator('p[data-indent]')).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(indented).toHaveCount(2)
  await page.keyboard.press('Control+s')
  await expect.poll(saved).not.toBe(before)
  await page.reload()
  await expect(indented).toHaveCount(2)
  await expect(editor.locator('p[data-indent]')).toHaveCount(2)
  await expect(cards).toHaveCount(2)
})

test('Ctrl+clique mantém GIF e WebP no editor ao mudar de quadro ou desativar o atalho', async ({ page, dataDir }) => {
  const { editor, cards, before, saved } = await openAnimations(page, dataDir)
  for (const card of await cards.all()) {
    await card.getByRole('button', { name: 'Opções da animação' }).click()
    await page.getByRole('group', { name: 'Marcadores de tempo' }).getByRole('button', { name: 'Controles de precisão', exact: true }).click()
    // Repeated clicks at the same text position can select the word. Start
    // with a caret so Ctrl+click selects just this card in either iteration.
    await editor.press('Control+Home')
    await expect.poll(() => page.evaluate(() => getSelection()?.isCollapsed)).toBe(true)
    await card.locator('img').click({ modifiers: ['Control'] })
    await expect(editor).toBeFocused()
    await expect(card).toHaveClass(/ProseMirror-selectednode/)
    await page.keyboard.press('BracketRight')
    await expect(card.locator('.precision-frame')).toHaveText('Quadro 2 de 2')
    await page.keyboard.press('BracketLeft')
    await expect(card.locator('.precision-frame')).toHaveText('Quadro 1 de 2')
    await expect(card.getByRole('button', { name: /^Retomar/ })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(card).not.toHaveClass(/ProseMirror-selectednode/)
  }
  await page.keyboard.press('Control+s')
  await page.evaluate(() => window.desktop.setPreferences({ mediaFrameKeys: 'off' }))
  await page.reload()
  await editor.getByText('Fim', { exact: true }).click()
  await cards.first().locator('img').click({ modifiers: ['Control'] })
  await page.keyboard.press('BracketLeft')
  await page.keyboard.insertText(']')
  await expect(cards.first()).toHaveClass(/ProseMirror-selectednode/)
  await expect(cards.locator('canvas')).toHaveCount(0)
  await page.keyboard.press('Control+s')
  await page.reload()
  await expect(cards).toHaveCount(2)
  expect(await saved()).toBe(before)
})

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
    await card.getByRole('button', { name: /^Retomar/ }).click()
    await expect(card.getByRole('button', { name: /^Pausar ·/ })).toBeVisible()
    await page.keyboard.press('BracketLeft')
    await expect(card.getByRole('button', { name: /^Retomar/ })).toBeVisible()
    await expect(controls).toContainText('Quadro 1 de 2')
    await page.keyboard.press('BracketRight')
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
