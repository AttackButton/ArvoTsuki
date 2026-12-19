import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'
import { attachSign, button, drawSign, editor, editPreview, type Line } from './syntheticOcr'

const banner = [{ text: 'MERCADO CENTRAL', y: 215, size: 76 }]

test('a extração avulsa funciona sem ativar a pesquisa nem criar cache', async ({ page, app }) => {
  const sign = await attachSign(page, banner, 'once')
  await sign.image.click({ button: 'right' })
  await expect(button(page, 'Copiar texto da imagem')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await sign.open()
  await expect(sign.preview).toContainText(/mercado central/i)
  await sign.check('Bullet por parágrafo').uncheck()
  await editPreview(sign.preview, 'Mercado do bairro')
  await sign.press('Copiar texto')
  await expect(sign.dialog.getByRole('status')).toHaveText('Texto copiado.')
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Mercado do bairro')
  expect(await sign.read()).toEqual(sign.before)
  await sign.press('Inserir abaixo da imagem')
  await expect(editor(page)).toContainText('Mercado do bairro')
  expect(await sign.cached()).toBe(false)
  expect((await page.evaluate(() => window.desktop.preferences())).enableImageOCR).toBe(false)
})

test('o reconhecimento automático usa os idiomas integrados e a limpeza preserva o anexo', async ({ page }) => {
  const sign = await attachSign(page, banner, 'auto')
  await expect.poll(sign.cached, { timeout: 20000 }).toBe(true)
  await button(page, 'Ferramentas').click()
  await button(page, 'Preferências').click()
  const prefs = page.getByRole('dialog', { name: 'Preferências' })
  await prefs.getByRole('searchbox').fill('OCR')
  await expect(prefs.getByLabel('Processar novas imagens automaticamente')).toBeChecked()
  await prefs.getByText('Idiomas do OCR', { exact: true }).click()
  await expect(prefs.getByText('Integrado', { exact: true })).toHaveCount(2)
  await button(prefs, 'Limpar cache de OCR').click()
  await button(page.getByRole('dialog', { name: 'Limpar cache de OCR?' }), 'Limpar OCR').click()
  await expect(prefs.getByRole('status')).toContainText('Cache de OCR limpo.')
  expect(await sign.cached()).toBe(false)
  expect(await sign.read()).toEqual(sign.before)
  await button(prefs, 'Salvar').click()
  await sign.open()
  await expect(sign.preview).toContainText(/mercado central/i)
})

test('o menu copia texto local e uma imagem em branco preserva a área de transferência', async ({ page, app }) => {
  const sign = await attachSign(page, banner)
  await sign.image.click({ button: 'right' })
  await button(page, 'Copiar texto da imagem').click()
  const clipboard = () => app.evaluate(({ clipboard }) => clipboard.readText())
  await expect.poll(clipboard, { timeout: 20000 }).toMatch(/mercado central/i)
  const original = await clipboard()
  expect(await sign.read()).toEqual(sign.before)
  const blank = await attachSign(page, [])
  expect(await page.evaluate(src => window.desktop.copyImageText(src), blank.src)).toBe(false)
  expect(await clipboard()).toEqual(original)
  await expect(page.evaluate(() => window.desktop.copyImageText('https://example.invalid/photo.png'))).rejects.toThrow()
})

test('o histórico sobrevive à limpeza da leitura e o original pode ser restaurado', async ({ page }) => {
  const sign = await attachSign(page, banner)
  await sign.open()
  expect(await sign.cached()).toBe(true)
  await sign.press('Cancelar')
  await sign.open()
  await expect(sign.dialog.getByText('Leitura anterior')).toBeVisible()
  await editPreview(sign.preview, 'Pavilhão norte')
  await sign.press('Escanear novamente')
  await sign.press('Manter edições')
  await expect(sign.preview).toContainText('Pavilhão norte')
  await sign.save()
  await editPreview(sign.preview, 'Pavilhão sul')
  await sign.save()
  await sign.press('Cancelar')
  await page.evaluate(() => window.desktop.clearOcrCache())
  await page.reload()
  await sign.open()
  await expect(sign.preview).toContainText('Pavilhão sul')
  await sign.press('Histórico')
  await button(sign.dialog, 'Abrir').last().click()
  await expect(sign.preview).toContainText('Pavilhão norte')
  await sign.press('Histórico')
  await sign.press('Ver leitura original')
  await expect(sign.preview).toContainText(/mercado central/i)
  expect(await sign.cached()).toBe(false)
  expect(await sign.read()).toEqual(sign.before)
})

test('o modelo de áreas lê o quadro sem a faixa inferior e preserva o cache integral', async ({ page }) => {
  const sign = await attachSign(page, [
    { text: 'MERCADO CENTRAL', y: 120, size: 65 },
    { text: 'ESTOQUE', y: 330, size: 65 },
  ])
  await sign.open()
  await expect(sign.preview).toContainText(/estoque/i)
  await sign.press('Áreas')
  async function drag(top: number, bottom: number) {
    const panel = sign.dialog.locator('.ocr-photo')
    await panel.scrollIntoViewIfNeeded()
    const { x, y, width, height } = (await panel.boundingBox())!
    await page.mouse.move(x + width * .01, y + height * top)
    await page.mouse.down()
    await page.mouse.move(x + width * .97, y + height * bottom, { steps: 5 })
    await page.mouse.up()
  }
  await sign.press('Ler somente')
  await drag(.02, .97)
  await sign.press('Ignorar')
  await drag(.59, .96)
  await sign.dialog.getByLabel('Nome do modelo').fill('Sem estoque')
  await sign.press('Salvar modelo')
  await expect(sign.dialog.getByText('Modelo salvo.')).toBeVisible()
  await sign.press('Limpar áreas')
  await sign.dialog.getByLabel('Modelos de áreas').selectOption({ label: 'Sem estoque' })
  await sign.press('Ler áreas')
  await expect(sign.dialog.getByText('A imagem foi lida novamente.')).toBeVisible({ timeout: 20000 })
  await expect(sign.preview).toContainText(/mercado central/i)
  await expect(sign.preview).not.toContainText(/estoque/i)
  await sign.save()
  expect((await sign.reviews()).current?.regions.map(r => r.kind)).toEqual(['include', 'exclude'])
  const full = await page.evaluate(src => window.desktop.extractImageText(src), sign.src)
  expect(full.cached).toBe(true)
  expect(full.text).toMatch(/estoque/i)
})

async function scanPdf(page: Page, dataDir: string, lines: Line[]) {
  const document = await PDFDocument.create()
  const image = await document.embedPng(await drawSign(page, lines))
  document.addPage([500, 200]).drawImage(image, { width: 500, height: 200, x: 0, y: 0 })
  document.addPage([500, 200]).drawText('Somente no verso')
  const file = join(dataDir, 'feira.pdf')
  const bytes = await document.save()
  await writeFile(file, bytes)
  const initial = await page.evaluate(async file => {
    const api = window.desktop
    await api.setPreferences({ enablePdfOCR: true })
    const { src } = await api.importMedia(file)
    const id = (await api.preferences()).lastPageId!
    const markup = '<figure data-notarium="document"><a href="' + src + '">Feira.pdf</a></figure>'
    await api.savePage(id, markup, (await api.readPage(id)).revision)
    return { id, src, snapshot: await api.readPage(id) }
  }, file)
  await page.reload()
  const card = editor(page).locator('figure.pdf-card')
  await card.getByRole('button', { name: /^Abrir PDF na nota/ }).click()
  await button(card, 'Texto desta página').click()
  const panel = card.getByRole('region', { name: 'Texto desta página' })
  await expect(panel.getByRole('textbox')).toHaveValue(/\S/, { timeout: 20000 })
  const verify = async () => {
    expect(await page.evaluate(id => window.desktop.readPage(id), initial.id)).toEqual(initial.snapshot)
    expect(await readFile(join(dataDir, 'assets', initial.src.split('/').at(-1)!))).toEqual(Buffer.from(bytes))
  }
  return { panel, card, verify }
}

test('a página digitalizada de um PDF pode virar uma nota independente', async ({ page, app, dataDir }) => {
  const { panel, card, verify } = await scanPdf(page, dataDir, banner)
  await expect(panel.getByRole('textbox')).toHaveValue(/mercado central/i)
  await button(panel, 'Copiar texto').click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toMatch(/mercado central/i)
  await button(panel, 'Criar nota com o texto extraído').click()
  await expect(card).toHaveCount(0)
  await expect(editor(page)).toContainText(/mercado central/i)
  await expect(editor(page)).not.toContainText('Somente no verso')
  await verify()
})

test('na página de PDF a quebra original volta sem uma segunda leitura', async ({ page, app, dataDir }) => {
  const { panel, verify } = await scanPdf(page, dataDir, [
    { text: 'Na manhã de domingo, as bancas da feira voltam', size: 36, y: 128 },
    { text: 'a ocupar toda a praça perto do rio.', size: 36, y: 174 },
  ])
  const text = panel.getByRole('textbox')
  await expect(text).toHaveValue(/voltam a ocupar/i)
  await panel.getByRole('checkbox', { name: 'Preservar quebras de linha originais' }).check()
  await expect(text).toHaveValue(/voltam\na ocupar/i)
  await button(panel, 'Copiar texto').click()
  await expect.poll(async () => (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r/g, ''))
    .toBe(await text.inputValue())
  await verify()
})

test('as duas colunas impressas ficam em células com coordenadas correspondentes', async ({ page }) => {
  const sign = await attachSign(page, [
    { text: 'Jardim norte', x: 45, y: 85, size: 40 },
    { text: 'Jardim sul', x: 595, y: 85, size: 40 },
    { text: 'Banco azul', x: 45, y: 205, size: 40 },
    { text: 'Banco verde', x: 595, y: 205, size: 40 },
    { text: 'Ponte alta', x: 45, y: 325, size: 40 },
    { text: 'Ponte baixa', x: 595, y: 325, size: 40 },
  ])
  await sign.open()
  await expect(button(sign.dialog, 'Em tabela')).toBeVisible()
  await sign.press('Em tabela')
  const cells = sign.dialog.getByRole('table').getByRole('cell')
  await expect(cells).toHaveText([/Jardim norte/i, /Jardim sul/i, /Banco azul/i, /Banco verde/i, /Ponte alta/i, /Ponte baixa/i])
})

test('a lista numerada impressa ganha marcadores nativos sem prefixos duplicados', async ({ page }) => {
  const sign = await attachSign(page, [
    { text: '1. Preparar a barraca', y: 103, size: 46 },
    { text: '2. Separar as frutas', y: 194, size: 46 },
    { text: '3. Guardar as caixas', y: 285, size: 46 },
  ])
  await sign.open()
  const mode = sign.dialog.getByRole('combobox', { name: 'Marcadores' })
  await expect(mode).toBeVisible()
  await mode.selectOption('native')
  await sign.press('Inserir abaixo da imagem')
  await expect(editor(page).locator('ol li')).toHaveText([/^Preparar a barraca/i, /^Separar as frutas/i, /^Guardar as caixas/i])
})
