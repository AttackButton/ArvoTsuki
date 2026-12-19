import { displayName } from '../../src/shared/branding'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

const body = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const rules = (page: Page) => page.evaluate(async () => (await window.desktop.preferences()).fileAssociations)
const prompts = (app: ElectronApplication, replies: [string, boolean][]) => app.evaluateHandle(({ dialog }, replies) => {
  const calls: Electron.MessageBoxOptions[] = []
  dialog.showMessageBox = async (...args: [Electron.MessageBoxOptions] | [Electron.BaseWindow, Electron.MessageBoxOptions]) => {
    const options = args.length === 2 ? args[1] : args[0]
    calls.push(options)
    const [label, checkboxChecked] = replies.shift() ?? ['Cancelar', false]
    return { response: options.buttons!.indexOf(label), checkboxChecked }
  }
  return calls
}, replies)

// Use actual Chromium file handles so Electron receives real paths, not only bytes.
async function drop(page: Page, paths: string[]) {
  await page.evaluate(() => {
    const input = document.body.appendChild(document.createElement('input'))
    input.type = 'file'
    input.id = 'batch'
    input.multiple = true
    input.hidden = true
  })
  await page.locator('#batch').setInputFiles(paths)
  await body(page).locator('p,h1').first().evaluate(el => {
    const input = document.getElementById('batch') as HTMLInputElement
    const dataTransfer = new DataTransfer()
    for (const file of input.files!) dataTransfer.items.add(file)
    const { left, top } = el.getBoundingClientRect()
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer, clientX: left + 2, clientY: top + 4 }))
    input.remove()
  })
}

test('um lote pode ser cancelado ou decidido por extensão, preservando a ordem e as escolhas anteriores', async ({ page, app, dataDir }) => {
  const paths = ['A.xcf', 'B.txt', 'C.dwg', 'D.XCF'].map(name => join(dataDir, name))
  await Promise.all(paths.map(path => writeFile(path, 'arte')))
  const calls = await prompts(app, [
    ['Escolher por extensão…', false], ['Vincular ao original', true], ['Cancelar', false],
    ['Escolher por extensão…', true], ['Vincular ao original', true], ['Copiar para o ' + displayName, false],
  ])
  const editor = body(page)
  await editor.fill('Fim')
  await drop(page, paths)
  await expect.poll(() => calls.evaluate(log => log.length)).toBe(3)
  await expect(editor).toHaveText('Fim')
  expect(await rules(page)).not.toHaveProperty('xcf')
  expect(await readdir(join(dataDir, 'assets'))).toEqual([])
  await drop(page, paths)
  const cards = editor.locator('figure.document-file')
  await expect(cards.locator('strong')).toHaveText(['A.xcf', 'B.txt', 'C.dwg', 'D.XCF'])
  await expect(cards.filter({ hasText: 'Vínculo externo' })).toHaveCount(2)
  await expect(cards.nth(2)).toContainText('Cópia no ' + displayName)
  const log = await calls.jsonValue()
  expect(log).toHaveLength(6)
  expect(log[3].checkboxLabel).toContain('.xcf, .dwg')
  expect(log[3].detail).not.toContain('B.txt')
  expect(log[4].detail).toContain('D.XCF')
  expect(log[4].checkboxChecked).toBe(true)
  expect(await rules(page)).toMatchObject({ xcf: 'link', txt: 'copy' })
  expect(await rules(page)).not.toHaveProperty('dwg')
  await cards.first().locator('.project-icon').click({ button: 'right' })
  await page.getByRole('button', { name: 'Associar .xcf e copiar para a biblioteca' }).click()
  await expect(cards.first()).toContainText('Cópia no ' + displayName)
  await expect(cards.last()).toContainText('Vínculo externo')
  expect((await rules(page)).xcf).toBe('copy')
  expect(await readFile(paths[0], 'utf8')).toBe('arte')
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toMatch(/\.xcf">A.xcf[\s\S]+folio-local:\/\/project\/.+\.xcf">D.XCF/)
  await page.reload()
  await expect(cards.first()).toContainText('Cópia no ' + displayName)
  await expect(cards.last()).toContainText('Vínculo externo')
})

test('associa o lote inteiro e volta a perguntar somente pela extensão removida nas preferências', async ({ page, app, dataDir }) => {
  const paths = ['a.fbx', 'b.glb'].map(name => join(dataDir, name))
  await Promise.all(paths.map(path => writeFile(path, '3d')))
  const calls = await prompts(app, [['Copiar para o ' + displayName, true], ['Vincular ao original', false]])
  await body(page).fill('Fim')
  await drop(page, paths)
  await expect(body(page).locator('.project-card')).toHaveCount(2)
  expect(await rules(page)).toMatchObject({ fbx: 'copy', glb: 'copy' })
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByRole('searchbox').first().fill('Arquivos e anexos')
  await expect(dialog.getByLabel('Ao inserir .fbx', { exact: true })).toHaveValue('copy')
  await dialog.getByRole('button', { name: 'Desassociar .fbx' }).click()
  await dialog.getByLabel('Adicionar extensões').fill('dxf, .DXF .ai')
  await dialog.getByLabel('Adicionar extensões').press('Enter')
  await dialog.getByLabel('Aplicar à seleção').selectOption('link')
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(await rules(page)).toMatchObject({ glb: 'copy', ai: 'link', dxf: 'link' })
  expect(await rules(page)).not.toHaveProperty('fbx')
  await page.reload()
  await expect(body(page).locator('.project-card')).toHaveCount(2)
  await drop(page, paths)
  await expect(body(page).locator('.project-card')).toHaveCount(4)
  await expect(body(page).locator('.project-card').filter({ hasText: 'Vínculo externo' })).toHaveCount(1)
  const log = await calls.jsonValue()
  expect(log).toHaveLength(2)
  expect(log[1].detail).toContain('a.fbx')
  expect(log[1].detail).not.toContain('b.glb')
  expect(await rules(page)).not.toHaveProperty('fbx')
})
