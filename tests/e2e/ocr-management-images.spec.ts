import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { treeRow } from './tree'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const confirmation = (page: Page) => page.getByRole('dialog', { name: 'Limpar cache de OCR?', exact: true })

async function prepare(page: Page, dataDir: string, scan: number[] = []) {
  const { images, ids } = await page.evaluate(async scan => {
    const api = window.desktop
    await api.setPreferences({ enableImageOCR: true, autoImageOCR: false })
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 76
    const ctx = canvas.getContext('2d')!
    const images: string[] = []
    for (const label of ['ALFA', 'BETA', 'GAMA', 'DELTA', 'OUTRA']) {
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = 'black'
      ctx.font = 'bold 44px sans-serif'
      ctx.fillText(label, 22, 52)
      const png = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!)))
      const { src } = await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await png.arrayBuffer()) })
      images.push(src)
    }
    const list = await api.list()
    const id = (name: string) => list.find(node => node.name === name)!.id
    const first = id('Artigo 5º'), outside = id('ArcoVerde')
    const image = (index: number, name: string) => '![' + name + '](' + images[index] + ')'
    await api.savePage(first, [
      'Transcrição já inserida.', image(0, 'Primeira'), image(1, 'Segunda'), image(2, 'Terceira'), image(0, 'Repetida'),
    ].join('\n\n') + '\n', (await api.readPage(first)).revision)
    const other = await api.create('page', id('Administrativo'), 'Outro material', image(3, 'Outra subpasta'))
    await api.savePage(outside, image(4, 'Fora do caderno'), (await api.readPage(outside)).revision)
    for (const index of scan) await api.extractImageText(images[index])
    return { images, ids: [first, other.id, outside] }
  }, scan)
  const files = [
    ...images.map(src => join(dataDir, 'assets', basename(src))),
    ...ids.map(id => join(dataDir, 'pages', id + '.md')),
  ]
  const contents = () => Promise.all(files.map(file => readFile(file)))
  const before = await contents()
  const cached = () => page.evaluate(images =>
    Promise.all(images.map(src => window.desktop.inspectImageOcr(src))), images)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const image = (name: string) => editor.getByRole('img', { name, exact: true })
  await expect(image('Primeira')).toBeVisible()
  expect(await cached()).toEqual(images.map((_, index) => scan.includes(index)))
  return { cached, image, verify: async () => expect(await contents()).toEqual(before) }
}

async function confirmOutsideNote(page: Page, expected: string) {
  const ask = confirmation(page)
  await expect(ask).toBeVisible()
  await ask.getByRole('button', { name: 'Limpar OCR', exact: true }).click()
  const result = page.getByRole('dialog', { name: 'Limpar cache de OCR', exact: true })
  await expect(result.getByRole('status')).toContainText(expected)
  await result.locator('.dialog-actions').getByRole('button', { name: 'Fechar' }).click()
  await expect(result).toBeHidden()
}

test('a verificação não ativa o reconhecimento sem a escolha do usuário', async ({ page, dataDir }) => {
  const { cached, verify } = await prepare(page, dataDir)
  await page.evaluate(() => window.desktop.setPreferences({ enableImageOCR: false }))
  await page.reload()
  await button(page, 'Editar').click()
  await button(page, 'OCR da nota…').click()
  const dialog = page.getByRole('dialog', { name: 'OCR da nota', exact: true })
  await expect(dialog.getByRole('button', { name: /Sem OCR.*3/ })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Escanear' })).toHaveCount(0)
  expect((await page.evaluate(() => window.desktop.preferences())).enableImageOCR).toBe(false)
  await dialog.getByRole('button', { name: 'Ativar busca em imagens' }).click()
  await expect(dialog.getByRole('button', { name: 'Escanear' })).toHaveCount(3)
  expect((await page.evaluate(() => window.desktop.preferences())).enableImageOCR).toBe(true)
  expect(await cached()).toEqual([false, false, false, false, false])
  await verify()
})

test('a aba mostra imagens pendentes sem duplicatas e permite ler e limpar uma de cada vez', async ({ page, dataDir }) => {
  const { cached, verify } = await prepare(page, dataDir)
  await page.getByRole('tab', { selected: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'OCR da nota…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'OCR da nota', exact: true })
  const rows = dialog.getByRole('listitem')
  await expect(rows).toHaveCount(3)
  await expect(dialog).not.toContainText('Repetida')
  await dialog.getByRole('button', { name: /Sem OCR.*3/ }).click()
  const second = rows.filter({ hasText: 'Segunda' })
  await second.getByRole('button', { name: 'Escanear' }).click()
  await expect(rows).toHaveCount(2, { timeout: 15000 })
  await expect(second).toHaveCount(0)
  expect(await cached()).toEqual([false, true, false, false, false])
  await dialog.getByRole('button', { name: /Todos.*3/ }).click()
  await expect(second).toContainText('OCR concluído')
  await rows.filter({ hasText: 'Primeira' }).getByRole('button', { name: 'Escanear' }).click()
  await expect(rows.filter({ hasText: 'OCR concluído' })).toHaveCount(2, { timeout: 15000 })
  await second.getByRole('checkbox').check()
  const clear = dialog.getByRole('button', { name: 'Limpar OCR da seleção…' })
  const ask = confirmation(page)
  await clear.click()
  await expect(ask).toContainText('Anexos selecionados · 1')
  await ask.getByRole('button', { name: 'Cancelar' }).click()
  expect(await cached()).toEqual([true, true, false, false, false])
  await clear.click()
  await ask.getByRole('button', { name: 'Limpar OCR', exact: true }).click()
  await expect(second).toContainText('Sem OCR')
  expect(await cached()).toEqual([true, false, false, false, false])
  await dialog.locator('.dialog-actions').getByRole('button', { name: 'Fechar' }).click()
  await treeRow(page, 'Artigo 5º').click({ button: 'right' })
  await button(page, 'OCR da nota…').click()
  await expect(dialog.getByRole('button', { name: /Sem OCR.*2/ })).toBeVisible()
  await dialog.getByRole('button', { name: 'Limpar OCR da nota…' }).click()
  await expect(ask).toContainText('Artigo 5º')
  await ask.getByRole('button', { name: 'Limpar OCR', exact: true }).click()
  await expect(dialog.getByRole('button', { name: /Sem OCR.*3/ })).toBeVisible()
  expect(await cached()).toEqual([false, false, false, false, false])
  await verify()
})

test('o menu da imagem limpa apenas os elementos escolhidos com Ctrl ou uma imagem isolada', async ({ page, dataDir }) => {
  const { image, cached, verify } = await prepare(page, dataDir, [0, 1, 2])
  await image('Primeira').click()
  await image('Terceira').click({ modifiers: ['Control'] })
  await image('Terceira').click({ button: 'right' })
  await expect(button(page, 'Limpar OCR da imagem…')).toHaveCount(0)
  await button(page, 'Limpar OCR da seleção…').click()
  await expect(confirmation(page)).toContainText('Anexos selecionados · 2')
  await expect(confirmation(page)).toContainText('O cache é compartilhado')
  expect(await cached()).toEqual([true, true, true, false, false])
  await confirmOutsideNote(page, 'Leituras removidas do cache de OCR · 2')
  expect(await cached()).toEqual([false, true, false, false, false])
  await image('Segunda').click()
  await image('Segunda').click({ button: 'right' })
  const clear = button(page, 'Limpar OCR da imagem…')
  await expect(clear).toBeVisible()
  expect(await clear.evaluate(el => el.previousElementSibling?.textContent)).toBe('Extrair texto da imagem…')
  await clear.click()
  await expect(confirmation(page)).toContainText('Segunda')
  await confirmOutsideNote(page, 'Leituras removidas do cache de OCR · 1')
  expect(await cached()).toEqual([false, false, false, false, false])
  await verify()
})

test('a limpeza do caderno inclui notas fechadas nos subcadernos e só a biblioteca alcança outras pastas', async ({ page, dataDir }) => {
  const { cached, verify } = await prepare(page, dataDir, [0, 3, 4])
  await treeRow(page, 'Direito').click({ button: 'right' })
  await button(page, 'Limpar OCR do caderno…').click()
  await expect(confirmation(page)).toContainText('Direito')
  await confirmOutsideNote(page, 'Leituras removidas do cache de OCR · 2')
  expect(await cached()).toEqual([false, false, false, false, true])
  const library = async () => {
    await button(page, 'Editar').click()
    await button(page, 'Limpar OCR da biblioteca…').click()
    await expect(confirmation(page)).toContainText('Biblioteca inteira')
  }
  await library()
  await confirmation(page).getByRole('button', { name: 'Cancelar' }).click()
  expect(await cached()).toEqual([false, false, false, false, true])
  await library()
  await confirmOutsideNote(page, 'Cache de OCR limpo')
  expect(await cached()).toEqual([false, false, false, false, false])
  await verify()
})
