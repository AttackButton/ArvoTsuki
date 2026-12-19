import { mediaPath } from '../synthetic/paths'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { Page } from '@playwright/test'
import { PDFDocument, PDFName } from 'pdf-lib'
import { expect, test } from './studyFixture'


async function prepare(page: Page, { expand = false, longNote = false } = {}) {
  const src = await page.evaluate(async ({ file, expand, longNote }) => {
    const api = window.desktop
    const { src } = await api.importMedia(file)
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ pdfExpand: expand, pageZoom: 120 })
    const size = longNote ? ' data-height="340"' : ''
    const figure = '<figure data-notarium="document"' + size + '><a href="' + src + '">Apostila.pdf</a></figure>'
    await api.savePage(id, 'Antes\n\n'.repeat(longNote ? 60 : 1) + figure + '\n\nDepois', (await api.readPage(id)).revision)
    await api.attachmentDocument({ src, name: 'Apostila.pdf' }, { type: 'mark', page: 2, label: 'Capítulo final', boxes: [] })
    return src
  }, { file: mediaPath('duas-paginas.pdf'), expand, longNote })
  await page.reload()
  return src
}

test('um PDF no fim da nota volta ao mesmo lugar e conserva a página lida em tela cheia', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await prepare(page, { longNote: true })
  const card = page.locator('figure.pdf-card')
  const button = (name: string) => card.getByRole('button', { name, exact: true })
  const pane = page.locator('.paper-scroll')
  const top = () => pane.evaluate(el => el.scrollTop)
  await card.getByRole('button', { name: /^Abrir PDF na nota/ }).click()
  await expect(card.locator('canvas').first()).toBeVisible()
  await pane.evaluate(el => { el.scrollTop = el.scrollHeight })
  const before = await top()
  expect(before).toBeGreaterThan(1000)
  await button('Tela cheia').click()
  await button('Próxima página').click()
  const number = card.getByRole('spinbutton', { name: 'Número da página' })
  await expect(number).toHaveValue('2')
  await page.keyboard.press('Escape')
  await expect(button('Tela cheia')).toBeVisible()
  await expect.poll(top).toBe(before)
  await expect(number).toHaveValue('2')

  await button('Ocupar toda a nota').click()
  await button('Tela cheia').click()
  await button('Sair da tela cheia').click()
  await button('Restaurar tamanho').click()
  await expect.poll(top).toBe(before)
  await expect(number).toHaveValue('2')
})

test('amplia somente o PDF da divisão e mantém o painel acessível em tela cheia', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await prepare(page, { expand: true })
  await page.getByRole('tab', { name: 'Artigo 5º', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Dividir aba', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Dividir à direita', exact: true }).click()
  const pane = page.locator('article[data-pane="1"]')
  const card = pane.locator('figure.pdf-card')
  const button = (name: string) => card.getByRole('button', { name, exact: true })
  await card.getByRole('button', { name: /^Abrir PDF na nota/ }).click()
  await expect(button('Restaurar tamanho')).toBeEnabled()
  await expect(card.locator('canvas').first()).toBeVisible()
  await expect(page.locator('article[data-pane="0"] .document-preview')).toBeHidden()
  const header = (await pane.locator('.split-header').boundingBox())!
  const frame = (await card.boundingBox())!
  expect(Math.abs(frame.y - (header.y + header.height))).toBeLessThan(2)
  expect(Math.abs(frame.width - (await pane.boundingBox())!.width)).toBeLessThan(2)
  await button('Tela cheia').click()
  await expect(button('Restaurar tamanho')).toBeDisabled()
  await button('Opções do PDF').click()
  await card.locator('.pdf-card-menu').getByRole('button', { name: 'Marcadores e destaques' }).click()
  const panel = card.getByRole('region', { name: 'Anotações do PDF' })
  await expect(panel.getByRole('button', { name: 'Capítulo final', exact: true })).toBeVisible()
  expect(await card.evaluate(el => el === document.fullscreenElement)).toBe(true)
  await button('Sair da tela cheia').click()
  await expect(button('Restaurar tamanho')).toBeEnabled()
  await button('Restaurar tamanho').click()
  await expect(button('Ocupar toda a nota')).toBeVisible()
  await expect(pane.locator('.split-header')).toBeVisible()
})

test('exporta uma cópia pelo cartão recolhido mantendo a origem e os dados da biblioteca', async ({ app, page, dataDir }) => {
  const src = await prepare(page)
  const card = page.locator('figure.pdf-card')
  const folder = await mkdtemp(join(tmpdir(), 'folio-export-annotated-'))
  try {
    const output = join(folder, 'apostila.pdf')
    await app.evaluate(({ dialog }, filePath) => {
      const original = dialog.showSaveDialog
      dialog.showSaveDialog = async () => {
        dialog.showSaveDialog = original
        return { canceled: false, filePath }
      }
    }, output)
    await card.getByRole('button', { name: 'Opções de salvamento' }).click()
    await card.getByRole('button', { name: 'Exportar cópia anotada…' }).click()
    const dialog = card.getByRole('dialog', { name: 'Exportar cópia anotada' })
    await expect(dialog.getByRole('checkbox', { name: 'Incluir comentários e balões' })).not.toBeChecked()
    await dialog.getByRole('button', { name: 'Exportar', exact: true }).click()
    await expect.poll(() => readFile(output).then(() => true, () => false), { timeout: 12_000 }).toBe(true)
    const copy = await PDFDocument.load(await readFile(output))
    expect(copy.catalog.has(PDFName.of('Outlines'))).toBe(true)
    expect(copy.getPageCount()).toBe(2)
    expect(await readFile(join(dataDir, 'assets', basename(src)))).toEqual(await readFile(mediaPath('duas-paginas.pdf')))
    await expect(card.locator('canvas')).toHaveCount(0)
    await card.getByRole('button', { name: 'Opções do PDF' }).click()
    await card.locator('.pdf-card-menu').getByRole('button', { name: 'Quem cita' }).click()
    await expect(card.locator('.pdf-side').getByRole('button', { name: 'Quem cita' })).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
