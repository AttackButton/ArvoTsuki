import { displayName } from '../../src/shared/branding'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const saved = (page: Page) => page.evaluate(async () => {
  const api = window.desktop
  return (await api.readPage((await api.preferences()).lastPageId!)).markdown
})

async function nativeActions(app: ElectronApplication, responses: number[] = []) {
  return app.evaluateHandle(({ dialog, shell }, responses) => {
    const calls = { prompts: [] as Electron.MessageBoxOptions[], opened: [] as string[], shown: [] as string[] }
    dialog.showMessageBox = async (...args: [Electron.MessageBoxOptions] | [Electron.BaseWindow, Electron.MessageBoxOptions]) => {
      calls.prompts.push(args.length === 2 ? args[1] : args[0])
      return { response: responses.shift() ?? 2, checkboxChecked: false }
    }
    shell.openPath = async path => { calls.opened.push(path); return '' }
    shell.showItemInFolder = path => { calls.shown.push(path) }
    return calls
  }, responses)
}

async function paste(app: ElectronApplication, page: Page, path: string) {
  await app.evaluate(({ clipboard }, url) => clipboard.writeText(url), pathToFileURL(path).href)
  await editor(page).press('Control+v')
}

test('ao colar um LDtk, permite cancelar, vincular o original ou criar uma cópia editável', async ({ app, page, dataDir }) => {
  const calls = await nativeActions(app, [2, 0, 1])
  const path = join(dataDir, 'Mundo piloto.ldtk')
  const content = JSON.stringify({ externalLevels: true, levels: [{ externalRelPath: 'externo.ldtkl' }, {}] })
  await writeFile(path, content)
  const body = editor(page)
  const cards = body.locator('figure.project-card')
  await body.fill('Fim')
  await body.press('Home')
  await paste(app, page, path)
  await expect.poll(() => calls.evaluate(state => state.prompts.length)).toBe(1)
  expect(await calls.evaluate(state => state.prompts[0])).toMatchObject({
    detail: expect.stringContaining(path), buttons: ['Vincular ao original', 'Copiar para o ' + displayName, 'Cancelar'],
    defaultId: 0, cancelId: 2,
  })
  await expect(body).toHaveText('Fim')
  await paste(app, page, path)
  const linked = cards.filter({ hasText: 'Vínculo externo' })
  await expect(linked).toContainText('LDtk · 2 níveis')
  await body.getByText('Fim', { exact: true }).click()
  await body.press('Home')
  await paste(app, page, path)
  const copied = cards.filter({ hasText: 'Cópia no ' + displayName })
  await expect(copied).toContainText('LDtk · 2 níveis')
  await expect(cards).toHaveCount(2)
  expect(await calls.evaluate(state => state.prompts.length)).toBe(3)
  await body.press('Control+s')
  await expect.poll(() => saved(page)).toMatch(/\.\.\/assets\/[a-f\d-]+\.ldtk/)
  const markdown = await saved(page)
  expect(markdown).toMatch(/folio-local:\/\/project\/[a-f\d-]+\.ldtk/)
  expect(markdown).not.toContain(dataDir)
  const copyPath = join(dataDir, 'assets', markdown.match(/assets\/([a-f\d-]+\.ldtk)/)![1])
  expect(await readFile(copyPath, 'utf8')).toBe(content)
  await page.reload()
  for (const card of [linked, copied]) {
    await card.getByRole('button', { name: /^Abrir no aplicativo padrão ·/ }).click()
    await card.getByRole('button', { name: /^Mostrar na pasta ·/ }).click()
  }
  await expect.poll(() => calls.evaluate(state => state.opened)).toEqual([path, copyPath])
  await expect.poll(() => calls.evaluate(state => state.shown)).toEqual([path, copyPath])
  await rename(path, path + '.movido')
  await page.reload()
  await expect(linked).toContainText('Arquivo indisponível')
  await expect(copied).toContainText('2 níveis')
  expect(await saved(page)).toBe(markdown)
})

// One 1×1 RGBA frame, with a blue cel at half opacity over a red cel.
function spriteFile() {
  const bytes = Buffer.alloc(252)
  bytes.writeUInt32LE(bytes.length)
  bytes.writeUInt16LE(0xa5e0, 4)
  bytes[6] = bytes[8] = bytes[10] = bytes[14] = 1
  bytes[12] = 32
  bytes.writeUInt32LE(bytes.length - 128, 128)
  bytes.writeUInt16LE(0xf1fa, 132)
  bytes[134] = bytes[140] = 4
  bytes[136] = 100
  for (const i of [0, 1]) {
    const layer = 144 + 24 * i
    bytes.writeUInt32LE(24, layer)
    bytes.writeUInt16LE(0x2004, layer + 4)
    bytes[layer + 6] = 1
    bytes[layer + 18] = 255
    const cel = 192 + 30 * i
    bytes.writeUInt32LE(30, cel)
    bytes.writeUInt16LE(0x2005, cel + 4)
    bytes[cel + 6] = i
    bytes[cel + 12] = i ? 128 : 255
    bytes[cel + 22] = bytes[cel + 24] = 1
    bytes.set(i ? [0, 0, 255, 255] : [255, 0, 0, 255], cel + 26)
  }
  return bytes
}

test('arrasta um Aseprite e mostra o pixel das camadas combinadas sem gravar a prévia no Markdown', async ({ app, page, dataDir }) => {
  const calls = await nativeActions(app)
  const body = editor(page)
  await body.fill('')
  const sprite = spriteFile()
  await body.locator('p').first().evaluate((el, bytes) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([Uint8Array.from(bytes)], 'Rosto.aseprite'))
    const { left, top } = el.getBoundingClientRect()
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer, clientX: left + 2, clientY: top + 5 }))
  }, [...sprite])
  const card = body.locator('figure.project-card')
  await expect(card).toContainText('Aseprite · 1 × 1 px · Cópia no ' + displayName)
  const image = card.getByRole('img', { name: 'Prévia de Rosto.aseprite' })
  expect(await image.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(img, 0, 0)
    return [...ctx.getImageData(0, 0, 1, 1).data]
  })).toEqual([127, 0, 128, 255])
  await body.press('Control+s')
  await expect.poll(() => saved(page)).toContain('Rosto.aseprite')
  const markdown = await saved(page)
  expect(markdown).not.toContain('data:image')
  const copyPath = join(dataDir, 'assets', markdown.match(/assets\/([a-f\d-]+\.aseprite)/)![1])
  expect(await readFile(copyPath)).toEqual(sprite)
  await card.locator('.project-icon').click({ button: 'right' })
  await page.getByRole('button', { name: 'Mostrar na pasta', exact: true }).click()
  await expect.poll(() => calls.evaluate(state => state.shown)).toEqual([copyPath])
  expect(await calls.evaluate(state => state.prompts)).toEqual([])
})

test('as escolhas automáticas de projeto e de prévia permanecem após reabrir', async ({ app, page, dataDir }) => {
  const calls = await nativeActions(app)
  const path = join(dataDir, 'Atalho.ase')
  await writeFile(path, spriteFile())
  const body = editor(page)
  const cards = body.locator('figure.project-card')
  await page.evaluate(() => window.desktop.setPreferences({ projectImport: 'link', previewAseprite: false }))
  await page.reload()
  await body.fill('')
  await paste(app, page, path)
  await expect(cards).toContainText('Vínculo externo')
  await body.press('Control+s')
  await expect.poll(() => saved(page)).toContain('folio-local://project/')
  await expect(cards.locator('img')).toHaveCount(0)
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByRole('searchbox').first().fill('Aseprite')
  await dialog.getByRole('combobox', { name: 'Ao inserir .ase', exact: true }).selectOption('copy')
  await dialog.getByRole('checkbox', { name: 'Mostrar prévia dos arquivos do Aseprite' }).check()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(cards.locator('img')).toBeVisible()
  await page.reload()
  await expect(cards.locator('img')).toBeVisible()
  await body.press('Control+End')
  await body.press('Enter')
  await paste(app, page, path)
  await expect(cards.filter({ hasText: 'Cópia no ' + displayName })).toContainText('1 × 1 px')
  await expect(cards.locator('img')).toHaveCount(2)
  expect(await calls.evaluate(state => state.prompts)).toEqual([])
})
