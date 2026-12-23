import { mediaPath } from '../synthetic/paths'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './studyFixture'

test('insere arquivos do seletor filtrado na posição do clique e mantém o lote ao reabrir', async ({ app, page, dataDir }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.fill('Antes')
  await editor.press('End')
  await editor.press('Enter')
  await editor.press('Enter')
  await page.keyboard.insertText('Depois')
  const jpg = join(dataDir, 'Ilustração.JPEG')
  const jpeg = await page.evaluate(() => document.createElement('canvas').toDataURL('image/jpeg').split(',')[1])
  await writeFile(jpg, Buffer.from(jpeg, 'base64'))
  const markdown = join(dataDir, 'Roteiro.markdown')
  const txt = join(dataDir, 'Legenda.txt')
  await Promise.all([writeFile(markdown, '# Roteiro\n'), writeFile(txt, 'Legenda do vídeo\n')])
  const paths = [mediaPath('playback/video.webm'), markdown, jpg, txt, mediaPath('playback/audio.mp3')]
  const requests = await app.evaluateHandle(({ app, dialog }, paths) => {
    const calls: { home: boolean; extensions?: string[]; properties?: string[] }[] = []
    dialog.showOpenDialog = async (_win, options?: Electron.OpenDialogOptions) => {
      calls.push({ home: options?.defaultPath === app.getPath('home'), extensions: options?.filters?.flatMap(f => f.extensions),
        properties: options?.properties })
      const canceled = calls.length === 1
      return { canceled, filePaths: canceled ? [] : paths }
    }
    return calls
  }, paths)
  const dialog = page.getByRole('dialog', { name: 'Inserir arquivos' })
  async function open() {
    await editor.locator('p').nth(1).click({ button: 'right', position: { x: 2, y: 5 } })
    await page.getByRole('button', { name: 'Inserir arquivos…', exact: true }).click()
    await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(24)
  }
  const choose = dialog.getByRole('button', { name: 'Escolher arquivos…' })
  await open()
  await choose.click()
  await expect(editor).toBeFocused()
  await expect(editor.locator('img[data-page-image],figure.media-file,figure.document-file')).toHaveCount(0)
  await open()
  const all = dialog.getByRole('button', { name: 'Selecionar todos', exact: true })
  const none = dialog.getByRole('button', { name: 'Desmarcar todos', exact: true })
  const count = dialog.getByRole('status', { name: 'Formatos selecionados' })
  await expect(all).toBeDisabled()
  await none.click()
  await expect(count).toHaveText('0 de 24')
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await expect(none).toBeDisabled()
  await expect(choose).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Outros arquivos…' })).toBeEnabled()
  await dialog.getByRole('checkbox', { name: /Aseprite/ }).check()
  await expect(count).toHaveText('1 de 24')
  await expect(none).toBeEnabled()
  await expect(choose).toBeEnabled()
  await all.click()
  await expect(count).toHaveText('24 de 24')
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(24)
  await expect(all).toBeDisabled()
  await none.click()
  expect(await requests.jsonValue()).toHaveLength(1)
  for (const label of ['JPEG', 'WebM', 'MP3', 'Markdown', 'TXT']) await dialog.getByLabel(label, { exact: true }).check()
  await choose.click()
  await expect.poll(() => requests.jsonValue()).toHaveLength(2)
  const calls = await requests.jsonValue()
  expect(calls[1].home).toBe(true)
  expect(calls[1].extensions?.toSorted()).toEqual(['jpg', 'jpeg', 'webm', 'mp3', 'md', 'markdown', 'txt'].sort())
  expect(calls[1].properties).toEqual(expect.arrayContaining(['openFile', 'multiSelections']))
  const inserted = editor.locator('figure.media-file strong, figure.document-file strong, img[data-page-image]')
  await expect(inserted).toHaveCount(5)
  expect(await inserted.evaluateAll(items => items.map(item => item.getAttribute('alt') ?? item.textContent)))
    .toEqual(['video.webm', 'Roteiro.markdown', 'Ilustração', 'Legenda.txt', 'audio.mp3'])
  await expect(editor.locator(':scope > :first-child')).toHaveText('Antes')
  await expect(editor.locator('p').last()).toHaveText('Depois')
  await editor.press('Control+z')
  await expect(inserted).toHaveCount(0)
  await editor.press('Control+y')
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('audio.mp3')
  await page.evaluate(() => window.desktop.setPreferences({ showSelectedImageInfo: true }))
  await page.reload()
  await expect(inserted).toHaveCount(5)
  await editor.getByRole('img', { name: 'Ilustração' }).click()
  await expect(editor.locator('.image-properties')).toHaveText('JPEG · 300 × 150 px')
})

test('Aseprite e extensões longas mantêm o tamanho das caixas dos demais formatos', async ({ page }) => {
  await page.evaluate(async () => {
    const { fileAssociations } = await window.desktop.preferences()
    await window.desktop.setPreferences({ fileAssociations: { ...fileAssociations, projeto_personalizado: 'ask' } })
  })
  await page.reload()
  await page.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('p').first().click({ button: 'right' })
  await page.getByRole('button', { name: 'Inserir arquivos…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Inserir arquivos' })
  await expect(dialog.getByRole('checkbox', { name: 'Aseprite (.aseprite, .ase)', exact: true })).toBeVisible()
  const custom = dialog.getByRole('checkbox', { name: /projeto_personalizado/i })
  await expect(custom).toBeVisible()
  await dialog.getByRole('button', { name: 'Desmarcar todos' }).press('Space')
  await expect(custom).not.toBeChecked()
  await dialog.getByRole('button', { name: 'Selecionar todos' }).press('Enter')
  await expect(custom).toBeChecked()
  const boxes = await dialog.evaluate(el => Array.from(el.querySelectorAll<HTMLInputElement>('input[type=checkbox]'), input => {
    const label = input.closest('label')!
    return [input.offsetWidth, input.offsetHeight, label.scrollWidth <= label.clientWidth + 1]
  }))
  const [width, height] = boxes[0]
  expect(width).toBeGreaterThanOrEqual(12)
  expect(height).toBeGreaterThanOrEqual(12)
  for (const box of boxes) expect(box).toEqual([width, height, true])
})
