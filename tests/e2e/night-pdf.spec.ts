import { mediaPath } from '../synthetic/paths'
import { displayName } from '../../src/shared/branding'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { currentPdfPage } from './pdf'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const pixel = (canvas: Locator, x: number, y: number) => canvas.evaluate((c: HTMLCanvasElement, [x, y]) => {
  const rgba = c.getContext('2d')!.getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data
  return [rgba[0], rgba[1], rgba[2]]
}, [x, y])

async function option(page: Page, name: string) {
  const setting = button(page, name)
  if (!await setting.isVisible()) await button(page, 'Opções do modo noturno').click()
  await setting.click()
  if (await setting.isVisible()) await page.keyboard.press('Escape')
}

test('modo noturno muda a página do PDF aberto sem perder posição, texto, destaques ou a nota', async ({ page, app }) => {
  const note = await page.evaluate(async path => {
    const api = window.desktop
    const { src } = await api.importMedia(path)
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ theme: 'light' })
    const figure = '<figure data-notarium="document"><a href="' + src + '">Livro.pdf</a></figure>'
    await api.savePage(id, figure, (await api.readPage(id)).revision)
    return { id, snapshot: await api.readPage(id) }
  }, mediaPath('duas-paginas.pdf'))
  await page.reload()
  const card = page.locator('figure.document-file')
  await card.getByRole('button', { name: /^Abrir PDF na nota/ }).click()
  const current = currentPdfPage(card)
  const canvas = current.locator('canvas')
  const text = current.locator('.pdf-text-layer')
  await expect(text).toContainText('Orbita 1')
  const paper = page.locator('.paper-scroll')
  const original = await paper.evaluate(el => getComputedStyle(el).backgroundColor)
  await button(page, 'Modo noturno').click()
  await expect(paper).not.toHaveCSS('background-color', original)
  await expect.poll(async () => (await pixel(canvas, .5, .04))[0]).toBeLessThan(40)
  await card.getByRole('button', { name: 'Próxima página', exact: true }).click()
  await expect(text).toContainText('Orbita 2')
  const pageNumber = card.getByRole('spinbutton', { name: 'Número da página' })
  const blue = () => pixel(canvas, .5, .8)
  const adjusted = await blue()
  expect(adjusted[2]).toBeGreaterThan(adjusted[0])
  expect(adjusted).not.toEqual([0, 0, 255])
  await text.getByText('Orbita 2').dblclick({ position: { x: 6, y: 5 } })
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Orbita')
  await card.getByRole('button', { name: 'Destacar seleção', exact: true }).click()
  const mark = current.locator('.pdf-highlight').first()
  await expect(mark).toHaveCSS('mix-blend-mode', 'normal')
  await option(page, 'Somente notas')
  await expect(paper).not.toHaveCSS('background-color', original)
  await expect.poll(blue).toEqual([0, 0, 255])
  await expect(mark).toHaveCSS('mix-blend-mode', 'multiply')
  await option(page, 'Somente PDFs')
  await expect(paper).toHaveCSS('background-color', original)
  await expect.poll(blue).toEqual(adjusted)
  await expect(mark).toHaveCSS('mix-blend-mode', 'normal')
  await option(page, 'Notas e PDFs')
  await expect(paper).not.toHaveCSS('background-color', original)
  await expect.poll(blue).toEqual(adjusted)
  await button(page, 'Modo noturno').click()
  await expect.poll(blue).toEqual([0, 0, 255])
  await expect(pageNumber).toHaveValue('2')
  await expect(mark).toBeVisible()
  expect(await page.evaluate(id => window.desktop.readPage(id), note.id)).toEqual(note.snapshot)
})

// A single PDF page with a red raster square centered on white paper.
function illustratedPage() {
  const stream = (data: string, attrs = '') => '<< ' + attrs + ' /Length ' + data.length + ' >>\nstream\n' + data + '\nendstream'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /XObject << /Pic 5 0 R >> >> >>',
    stream('q 100 0 0 100 50 50 cm /Pic Do Q'),
    stream('ff0000'.repeat(4) + '>', '/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode'),
  ]
  let file = '%PDF-1.4\n'
  const offsets = objects.map((obj, i) => {
    const start = file.length
    file += (i + 1) + ' 0 obj\n' + obj + '\nendobj\n'
    return String(start).padStart(10, '0') + ' 00000 n \n'
  })
  const xref = file.length
  return file + 'xref\n0 6\n0000000000 65535 f \n' + offsets.join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n'
}

test('o PDF do leitor lateral preserva as fotos e permite aplicar preto e branco a elas', async ({ page, dataDir }) => {
  const file = join(dataDir, 'Fotografia.pdf')
  const bytes = illustratedPage()
  await writeFile(file, bytes)
  const imported = await page.evaluate(async path => {
    const api = window.desktop
    const { src, name } = await api.importMedia(path)
    const pageId = (await api.preferences()).lastPageId!
    await api.updateHeaders((await api.headers()).revision, { type: 'page', pageId, layout: { fields: [
      { kind: 'file', name: 'Fotografia', value: src, title: name, display: 'link' },
    ] } })
    await api.setPreferences({ theme: 'light', nightMode: true, nightScope: 'pdf', nightMonochrome: true })
    return src
  }, file)
  await page.reload()
  await button(page, 'Abrir Fotografia').click()
  const canvas = currentPdfPage(page.getByRole('complementary', { name: 'Leitor lateral' })).locator('canvas')
  const paper = page.locator('.paper-scroll')
  const background = await paper.evaluate(el => getComputedStyle(el).backgroundColor)
  const center = () => pixel(canvas, .5, .5)
  await expect.poll(async () => (await pixel(canvas, .05, .05))[0]).toBeLessThan(40)
  await expect.poll(center).toEqual([255, 0, 0])
  const reader = page.getByRole('complementary', { name: 'Leitor lateral' })
  await reader.getByRole('button', { name: 'Aparência deste PDF' }).click()
  await reader.getByRole('checkbox', { name: 'Preservar imagens' }).uncheck()
  await expect.poll(async () => new Set(await center()).size).toBe(1)
  expect(await page.evaluate(() => window.desktop.preferences())).toMatchObject({ nightPreserveImages: true })
  await reader.getByRole('button', { name: 'Seguir o ' + displayName }).click()
  await expect.poll(center).toEqual([255, 0, 0])
  await option(page, 'Preservar imagens')
  await expect.poll(async () => new Set(await center()).size).toBe(1)
  await option(page, 'Preservar imagens')
  await expect.poll(center).toEqual([255, 0, 0])
  await button(page, 'Modo noturno').click()
  await expect.poll(() => pixel(canvas, .05, .05)).toEqual([255, 255, 255])
  await expect(paper).toHaveCSS('background-color', background)
  expect(await readFile(join(dataDir, 'assets', basename(imported)), 'utf8')).toBe(bytes)
})
