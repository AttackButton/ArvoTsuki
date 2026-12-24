import { mediaPath } from '../synthetic/paths'
import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Page } from '@playwright/test'
import { projectLinkPrefix } from '../../src/shared/link-scheme'
import { expect, test } from './studyFixture'

const savedMarkdown = (page: Page) => page.evaluate(async () => {
  const api = window.desktop
  return (await api.readPage((await api.preferences()).lastPageId!)).markdown
})

async function openPicker(page: Page, paragraph = 0) {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.locator('p').nth(paragraph).click({ button: 'right', position: { x: 2, y: 5 } })
  await page.getByRole('button', { name: 'Inserir arquivos…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Inserir arquivos' })
  await expect(dialog.getByRole('radio', { name: 'Copiar para a biblioteca' })).toBeChecked()
  await expect(dialog.getByText(/O backup guarda apenas o vínculo/)).not.toBeVisible()
  return dialog
}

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
  const dialog = await openPicker(page, 1)
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(24)
  const choose = dialog.getByRole('button', { name: 'Escolher arquivos…' })
  await dialog.getByRole('radio', { name: 'Vincular ao original' }).check()
  await choose.click()
  await expect(editor).toBeFocused()
  await expect(editor.locator('img[data-page-image],figure.media-file,figure.document-file')).toHaveCount(0)
  await openPicker(page, 1)
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(24)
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
  await expect.poll(() => savedMarkdown(page)).toContain('audio.mp3')
  await page.evaluate(() => window.desktop.setPreferences({ showSelectedImageInfo: true }))
  await page.reload()
  await expect(inserted).toHaveCount(5)
  await editor.getByRole('img', { name: 'Ilustração' }).click()
  await expect(editor.locator('.image-properties')).toHaveText('JPEG · 300 × 150 px')
})

test('Outros arquivos vincula o lote de TXT e PNG sem copiar os originais nem expor os caminhos', async ({ app, page, dataDir }) => {
  const txt = join(dataDir, 'Legenda.txt')
  const png = join(dataDir, 'Cena.png')
  const image = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await Promise.all([writeFile(txt, 'Uma legenda'), writeFile(png, Buffer.from(image, 'base64'))])
  const rules = () => page.evaluate(async () => (await window.desktop.preferences()).fileAssociations)
  const before = await rules()
  expect(before).toMatchObject({ txt: 'copy', png: 'copy' })
  const requests = await app.evaluateHandle(({ dialog, shell }, paths) => {
    const calls = { filters: [] as string[][], shown: [] as string[] }
    dialog.showOpenDialog = async (_win, options?: Electron.OpenDialogOptions) => {
      calls.filters.push(options?.filters?.flatMap(f => f.extensions) ?? [])
      return { canceled: false, filePaths: paths }
    }
    shell.showItemInFolder = path => { calls.shown.push(path) }
    return calls
  }, [txt, png])
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const cards = editor.locator('figure.project-card')
  const dialog = await openPicker(page)
  const link = dialog.getByRole('radio', { name: 'Vincular ao original' })
  await link.check()
  await expect(dialog.getByText(/O backup guarda apenas o vínculo/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(editor).toBeFocused()
  await expect(cards).toHaveCount(0)
  expect(await requests.evaluate(state => state.filters)).toEqual([])

  await openPicker(page)
  await link.check()
  await dialog.getByRole('button', { name: 'Desmarcar todos' }).click()
  await dialog.getByRole('button', { name: 'Outros arquivos…' }).click()
  await expect(cards.locator('strong')).toHaveText(['Legenda.txt', 'Cena.png'])
  await expect(cards.filter({ hasText: 'Vínculo externo' })).toHaveCount(2)
  expect(await requests.evaluate(state => state.filters)).toEqual([['*']])
  await editor.press('Control+z')
  await expect(cards).toHaveCount(0)
  await editor.press('Control+y')
  await expect(cards).toHaveCount(2)
  await editor.press('Control+s')
  await expect.poll(() => savedMarkdown(page)).toContain('Cena.png')
  const markdown = await savedMarkdown(page)
  expect(markdown.split(projectLinkPrefix).slice(1).map(part => part.match(/^[a-f\d-]+\.(\w+)/)?.[1])).toEqual(['txt', 'png'])
  expect(markdown).not.toContain(basename(dataDir))
  expect(markdown).not.toMatch(/file:\/\/|\.\.\/assets\//)
  expect(await readdir(join(dataDir, 'assets'))).toEqual([])
  await openPicker(page)
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(editor).toBeFocused()
  await page.reload()
  await expect(cards.locator('strong')).toHaveText(['Legenda.txt', 'Cena.png'])
  for (const card of [cards.first(), cards.last()])
    await card.getByRole('button', { name: /^Mostrar na pasta ·/ }).click()
  await expect.poll(() => requests.evaluate(state => state.shown)).toEqual([txt, png])
  await rename(txt, txt + '.movido')
  await page.reload()
  await expect(cards.first()).toContainText('Arquivo indisponível')
  await expect(cards.last()).toContainText('Vínculo externo')
  expect(await savedMarkdown(page)).toBe(markdown)
  expect(await rules()).toEqual(before)
  expect(await readdir(join(dataDir, 'assets'))).toEqual([])
})

test('as regras por extensão valem só para o lote escolhido e a próxima inserção copia mesmo com regra de vínculo', async ({ app, page, dataDir }) => {
  const txt = join(dataDir, 'Poema.txt')
  const md = join(dataDir, 'Ensaio.md')
  await Promise.all([writeFile(txt, 'Verso original'), writeFile(md, '# Ensaio')])
  const rules = await page.evaluate(async () => {
    const { fileAssociations } = await window.desktop.preferences()
    const rules = { ...fileAssociations, txt: 'link' as const }
    await window.desktop.setPreferences({ fileAssociations: rules })
    return rules
  })
  await page.reload()
  await app.evaluate(({ dialog }, { txt, md }) => {
    const batches = [[txt, md], [txt]]
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: batches.shift() ?? [] })
  }, { txt, md })
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const dialog = await openPicker(page)
  const choose = dialog.getByRole('button', { name: 'Escolher arquivos…' })
  await dialog.getByRole('radio', { name: 'Usar regras por extensão' }).check()
  await choose.click()
  const linked = editor.locator('figure.project-card')
  await expect(linked).toContainText('Poema.txt')
  await expect(linked).toContainText('Vínculo externo')
  await expect(editor.getByRole('button', { name: 'Abrir Markdown na nota · Ensaio.md' })).toBeVisible()
  await openPicker(page)
  await choose.click()
  await expect(editor.getByRole('button', { name: 'Abrir TXT na nota · Poema.txt' })).toBeVisible()
  await expect(linked).toHaveCount(1)
  await editor.press('Control+s')
  await expect.poll(() => savedMarkdown(page)).toMatch(/\.\.\/assets\/[a-f\d-]+\.txt/)
  const copy = (await savedMarkdown(page)).match(/assets\/([a-f\d-]+\.txt)/)![1]
  expect(await readFile(join(dataDir, 'assets', copy), 'utf8')).toBe('Verso original')
  expect(await page.evaluate(async () => (await window.desktop.preferences()).fileAssociations)).toEqual(rules)
})

test('a paleta vincula no cursor com o seletor filtrado e volta a oferecer a cópia', async ({ app, page, dataDir }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const txt = join(dataDir, 'Arquivo original.txt')
  await writeFile(txt, 'Exemplo')
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, txt)
  await editor.fill('Antes')
  await editor.press('End')
  await editor.press('Enter')
  await editor.press('Enter')
  await page.keyboard.insertText('Depois')
  await page.keyboard.press('ArrowUp')
  await expect.poll(() => editor.locator('p').first().evaluate(p => p.contains(getSelection()?.focusNode ?? null))).toBe(true)
  await page.keyboard.press('Control+p')
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
  await palette.getByRole('combobox').fill('Inserir arquivos')
  await palette.getByRole('option').filter({ hasText: 'Inserir arquivos' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Inserir arquivos' })
  await dialog.getByRole('radio', { name: 'Vincular ao original' }).check()
  await dialog.getByRole('button', { name: 'Escolher arquivos…' }).click()
  await expect(editor.locator('figure.project-card strong')).toHaveText('Arquivo original.txt')
  await expect(editor.locator(':scope > :first-child')).toHaveText('Antes')
  await expect(editor.locator(':scope > :last-child')).toHaveText('Depois')
  await openPicker(page)
  await page.keyboard.press('Escape')
})

test('Aseprite e extensões longas mantêm o tamanho das caixas dos demais formatos', async ({ page }) => {
  await page.evaluate(async () => {
    const { fileAssociations } = await window.desktop.preferences()
    await window.desktop.setPreferences({ fileAssociations: { ...fileAssociations, projeto_personalizado: 'ask' } })
  })
  await page.reload()
  const dialog = await openPicker(page)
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
