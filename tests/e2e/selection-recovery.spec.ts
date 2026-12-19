import { mediaPath } from '../synthetic/paths'
import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const picture = '3ab023eb-3083-4dee-8079-3d0311aa277c.png'
const photo = (name: string) => '<img src="../assets/' + picture + '" alt="' + name + '" width="64">'

async function openNote(page: Page, dataDir: string, blocks: string[]) {
  await copyFile('build/icon.png', join(dataDir, 'assets', picture))
  const id = await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    return id
  }, blocks.join('\n\n'))
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const image = (name: string) => editor.getByAltText(name, { exact: true })
  await expect(image('Primeira')).toHaveCSS('height', '64px')
  const indicator = page.locator('.selection-indicator')
  const outlines = editor.locator('.ProseMirror-selectednode, .media-range-selected')
  const read = () => page.evaluate(id => window.desktop.readPage(id), id)
  return { editor, image, indicator, outlines, read }
}

test('Esc repetido em uma imagem permite desfazer e refazer uma única limpeza sem alterar a nota', async ({ page, dataDir }) => {
  const { editor, image, indicator, outlines, read } = await openNote(page, dataDir, ['Antes', photo('Primeira'), 'Depois'])
  const before = await read()
  const undo = page.getByRole('button', { name: 'Desfazer (Ctrl+Z)' })
  const redo = page.getByRole('button', { name: 'Refazer (Ctrl+Y)' })
  const item = image('Primeira')
  await item.click()
  await expect(item).toHaveClass(/ProseMirror-selectednode/)
  await expect(undo).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(outlines).toHaveCount(0)
  await expect(undo).toBeEnabled()
  await page.keyboard.press('Control+z')
  await expect(item).toHaveClass(/ProseMirror-selectednode/)
  await expect(item).toHaveCSS('outline-style', 'solid')
  await expect(indicator).toBeHidden()
  await expect(undo).toBeDisabled()
  await expect(redo).toBeEnabled()
  await page.keyboard.press('Control+y')
  await expect(outlines).toHaveCount(0)
  await undo.click()
  await expect(item).toHaveClass(/ProseMirror-selectednode/)
  await redo.click()
  await expect(outlines).toHaveCount(0)
  await expect(editor).toBeFocused()
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  expect(await read()).toMatchObject({ markdown: before.markdown, revision: before.revision })
})

test('desfazer Limpar seleção recupera os Ctrl+cliques e o último item sem sair do trecho em leitura', async ({ page, dataDir }) => {
  const gap = Array.from({ length: 60 }, (_, i) => 'Parágrafo ' + i)
  const { editor, image, indicator, outlines } = await openNote(page, dataDir, [
    'Antes', photo('Primeira'), photo('Fora'), ...gap, photo('Segunda'), ...gap, photo('Terceira'), 'Depois',
  ])
  await image('Primeira').click()
  await image('Terceira').click({ modifiers: ['Control'] })
  await image('Segunda').click({ modifiers: ['Control'] })
  await indicator.getByRole('button', { name: 'Opções da seleção' }).click()
  const menu = page.getByRole('group', { name: 'Opções da seleção' })
  await menu.getByRole('button', { name: 'Limpar seleção', exact: true }).click()
  await expect(editor).toBeFocused()
  await expect(indicator).toBeHidden()
  await expect(outlines).toHaveCount(0)
  const passage = editor.getByText('Parágrafo 30', { exact: true }).last()
  await passage.evaluate(line => line.scrollIntoView({ block: 'center' }))
  const top = (await passage.boundingBox())!.y
  await expect(image('Segunda')).not.toBeInViewport()
  await page.keyboard.press('Control+z')
  await expect(indicator).toHaveText('3 imagens selecionadas')
  await expect(outlines).toHaveCount(3)
  for (const name of ['Primeira', 'Segunda', 'Terceira']) {
    await expect(image(name)).toHaveClass(/media-range-selected/)
    await expect(image(name)).toHaveCSS('outline-style', 'solid')
  }
  await expect(image('Fora')).not.toHaveClass(/media-range-selected/)
  expect(Math.abs((await passage.boundingBox())!.y - top)).toBeLessThanOrEqual(1)
  await indicator.getByRole('button', { name: '3 imagens selecionadas' }).click()
  await expect(image('Segunda')).toBeInViewport({ ratio: 0.5 })
  await expect(outlines).toHaveCount(3)
})

test('restaurar o intervalo de Shift recupera o texto entre imagem e vídeo e mantém a pausa', async ({ page, dataDir }) => {
  const movie = '74616a47-b60a-4545-85ac-42df05320bcd.mp4'
  await copyFile(mediaPath('playback/video.mp4'), join(dataDir, 'assets', movie))
  const { editor, image, indicator, outlines } = await openNote(page, dataDir, [
    'Antes', photo('Primeira'), 'Legenda intercalada',
    '<figure data-notarium="media"><a href="../assets/' + movie + '">Trecho</a></figure>', 'Depois',
  ])
  const card = editor.locator('figure.media-file')
  const video = card.locator('video')
  await card.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(.05)
  const paused = await video.evaluateHandle((el: HTMLVideoElement) => {
    el.pause()
    return { el, time: el.currentTime }
  })
  await image('Primeira').click()
  await video.click({ modifiers: ['Shift'] })
  await expect(indicator).toHaveText('2 objetos selecionados')
  await page.keyboard.press('Escape')
  await expect(outlines).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(indicator).toHaveText('2 objetos selecionados')
  await expect(image('Primeira')).toHaveClass(/media-range-selected/)
  await expect(card).toHaveClass(/media-range-selected/)
  expect(await page.evaluate(() => getSelection()?.toString())).toContain('Legenda intercalada')
  await page.keyboard.press('Control+Shift+z')
  await expect(indicator).toBeHidden()
  await expect(outlines).toHaveCount(0)
  expect(await video.evaluate((el: HTMLVideoElement, saved) =>
    el === saved.el && el.paused && el.currentTime === saved.time, paused)).toBe(true)
})

test('o botão do aviso desfaz a remoção mesmo após limpar outra seleção', async ({ page, dataDir }) => {
  const { image, outlines } = await openNote(page, dataDir, ['Antes', photo('Primeira'), photo('Outra'), 'Depois'])
  await page.evaluate(() => window.desktop.setPreferences({ confirmMediaDeletion: false }))
  await page.reload()
  await image('Primeira').click()
  await page.keyboard.press('Delete')
  await expect(image('Primeira')).toHaveCount(0)
  await image('Outra').click()
  await page.keyboard.press('Escape')
  await expect(outlines).toHaveCount(0)
  await page.locator('footer').getByRole('button', { name: 'Desfazer', exact: true }).click()
  await expect(image('Primeira')).toBeVisible()
  await expect(image('Outra')).toBeVisible()
})

test('recuperar uma imagem acima da tela mantém a passagem em leitura mesmo quando a legenda ocupa espaço', async ({ page, dataDir }) => {
  await page.evaluate(() => window.desktop.setPreferences({ showSelectedImageInfo: true }))
  const lines = Array.from({ length: 100 }, (_, i) => 'Trecho ' + i)
  const { editor, image } = await openNote(page, dataDir, [photo('Primeira'), ...lines])
  await image('Primeira').click()
  const caption = editor.locator('.image-properties')
  await expect(caption).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(caption).toHaveCount(0)
  const line = editor.getByText('Trecho 50', { exact: true })
  await line.evaluate(el => el.scrollIntoView({ block: 'center' }))
  const top = (await line.boundingBox())!.y
  for (const action of ['Control+z', 'Control+y']) {
    await page.keyboard.press(action)
    await expect(caption).toHaveCount(action === 'Control+z' ? 1 : 0)
    await expect.poll(async () => Math.abs((await line.boundingBox())!.y - top)).toBeLessThanOrEqual(1)
  }
})
