import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mediaPath } from '../synthetic/paths'
import type { Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { expect, test } from './studyFixture'
import { treeRow } from './tree'

async function prepare(page: Page, { remote = '', keepPdfOpen = true, pdfResume = true } = {}) {
  await page.evaluate(async ({ file, remote, keepPdfOpen, pdfResume }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const src = remote || (await api.importMedia(file)).src
    const card = '<figure data-notarium="document"><a href="' + src + '">Livro</a></figure>'
    await api.setPreferences({ keepPdfOpen, pdfResume })
    await api.savePage(id, 'Antes\n\n' + card + '\n\n' + card, (await api.readPage(id)).revision)
  }, { file: mediaPath('duas-paginas.pdf'), remote, keepPdfOpen, pdfResume })
  await page.reload()
  const card = page.locator('figure.pdf-card').first()
  await card.getByRole('button', { name: /Abrir PDF na nota/ }).click()
  await card.getByRole('button', { name: 'Próxima página' }).click()
  await expect(card.getByRole('spinbutton')).toHaveValue('2')
  return card
}

async function revisit(page: Page) {
  await treeRow(page, 'ArcoVerde').click()
  await expect(page.locator('.pdf-card')).toHaveCount(0)
  await treeRow(page, 'Artigo 5º').click()
  await expect(page.locator('.pdf-card')).toHaveCount(2)
  await expect(page.locator('.document-pdf')).toHaveCount(0)
}

test('ao voltar à nota, oferece a página só do cartão que ficou aberto e respeita o recolhimento', async ({ page }) => {
  const card = await prepare(page)
  await revisit(page)
  const resume = card.getByRole('button', { name: /^Retomar · página 2/ })
  await expect(resume).toBeVisible()
  await expect(page.locator('.pdf-card').last().getByRole('button', { name: /Abrir PDF na nota/ })).toBeVisible()
  await revisit(page)
  await resume.click()
  await expect(card.getByRole('spinbutton')).toHaveValue('2')
  await card.getByRole('button', { name: /Recolher documento/ }).click()
  await revisit(page)
  await expect(page.getByRole('button', { name: /Abrir PDF na nota/ })).toHaveCount(2)
})

test('descarta as posições do cartão se a nota foi alterada enquanto estava fechada', async ({ page }) => {
  await prepare(page)
  const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
  await treeRow(page, 'ArcoVerde').click()
  await expect(page.locator('.pdf-card')).toHaveCount(0)
  await page.evaluate(async id => {
    const api = window.desktop
    const { markdown, revision } = await api.readPage(id)
    await api.savePage(id, markdown.replace('Antes', 'Outro'), revision)
  }, id)
  await treeRow(page, 'Artigo 5º').click()
  await expect(page.getByText('Outro', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Abrir PDF na nota/ })).toHaveCount(2)
})

test('desligar a prévia impede a retomada de uma nota fechada', async ({ page }) => {
  const card = await prepare(page)
  async function preview(enabled: boolean) {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Preferências' })
    await dialog.getByRole('searchbox').fill('Permitir abrir PDF')
    await dialog.getByRole('checkbox', { name: 'Permitir abrir PDF dentro da nota' }).setChecked(enabled)
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  }
  await treeRow(page, 'ArcoVerde').click()
  await expect(page.locator('.pdf-card')).toHaveCount(0)
  await preview(false)
  await treeRow(page, 'Artigo 5º').click()
  await expect(card).toBeVisible()
  await expect(card.locator('.pdf-toggle-preview')).toBeHidden()
  await preview(true)
  await expect(page.getByRole('button', { name: /Abrir PDF na nota/ })).toHaveCount(2)
  await expect(page.locator('.document-pdf')).toHaveCount(0)
})

test('retomar um PDF remoto só acessa o servidor ao clicar e confere se o arquivo mudou', async ({ page }) => {
  let pdf = await readFile(mediaPath('duas-paginas.pdf'))
  let hits = 0
  const server = createServer((_req, res) => {
    hits++
    res.writeHead(200, { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' }).end(pdf)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const remote = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/livro.pdf'
    const card = await prepare(page, { remote })
    const resume = card.getByRole('button', { name: /^Retomar · página 2/ })
    await revisit(page)
    await expect(resume).toBeVisible()
    expect(hits).toBe(1)
    await resume.click()
    await expect(card.getByRole('spinbutton')).toHaveValue('2')
    const replacement = await PDFDocument.create()
    replacement.addPage()
    replacement.addPage()
    pdf = Buffer.from(await replacement.save())
    await revisit(page)
    await expect(resume).toBeVisible()
    expect(hits).toBe(2)
    await resume.click()
    await expect(card.getByRole('spinbutton')).toHaveValue('1')
    expect(hits).toBe(3)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

for (const setting of ['keepPdfOpen', 'pdfResume'] as const) {
  test('não oferece retomar o cartão se ' + setting + ' estiver desativado', async ({ page }) => {
    await prepare(page, { [setting]: false })
    await revisit(page)
    await expect(page.getByRole('button', { name: /Abrir PDF na nota/ })).toHaveCount(2)
  })
}
