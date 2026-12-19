import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { prepareMixedPdf } from './mixedPdf'
import { expect, test } from './studyFixture'

function scans(dataDir: string) {
  const path = join(dataDir, 'ocr-cache', 'text.sqlite')
  if (!existsSync(path)) return []
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    return db.prepare("SELECT value FROM recognition WHERE key LIKE '%:page:%'").all()
      .map(row => JSON.parse(String(row.value)).text as string)
  } finally { db.close() }
}

test('OCR da nota deixa escolher uma página digitalizada por vez e pede confirmação para limpar', async ({ page, dataDir }) => {
  const verifyOriginal = await prepareMixedPdf(page, dataDir, 'OUTRO TEXTO')
  const card = page.locator('figure.pdf-card')
  const dialog = page.getByRole('dialog', { name: 'OCR da nota', exact: true })
  const open = async () => {
    await expect(card).toBeVisible()
    await page.getByRole('button', { name: 'Editar', exact: true }).click()
    await page.getByRole('button', { name: 'OCR da nota…', exact: true }).click()
  }
  await open()
  const scan = dialog.getByRole('button', { name: 'Escanear', exact: true })
  await expect(scan).toBeEnabled()
  const pages = dialog.getByRole('combobox', { name: 'Páginas para escanear' })
  await expect(pages.locator('option')).toHaveText(['Todas as pendentes', 'Página 2', 'Página 3'])
  await pages.selectOption('2')
  expect(scans(dataDir)).toEqual([])
  await scan.click()
  await expect(dialog).toContainText('Páginas sem OCR · 1', { timeout: 15000 })
  expect(scans(dataDir)).toEqual([expect.stringMatching(/AUTO LAYOUT/i)])
  await scan.click()
  await expect(dialog).toContainText('OCR concluído', { timeout: 15000 })
  expect(scans(dataDir)).toHaveLength(2)

  const clear = dialog.getByRole('button', { name: 'Limpar OCR da nota…', exact: true })
  const confirm = page.getByRole('dialog', { name: 'Limpar cache de OCR?' })
  await clear.click()
  await confirm.getByRole('button', { name: 'Cancelar' }).click()
  await expect(confirm).toBeHidden()
  expect(scans(dataDir)).toHaveLength(2)
  await clear.click()
  await confirm.getByRole('button', { name: 'Limpar OCR', exact: true }).click()
  await expect(confirm).toBeHidden()
  await expect(dialog).toContainText('Páginas sem OCR · 2')
  expect(scans(dataDir)).toEqual([])
  await page.reload()
  await open()
  await expect(scan).toBeEnabled()
  expect(scans(dataDir)).toEqual([])
  await verifyOriginal()
})

test('limpar o OCR dos resultados da busca preserva a outra página do mesmo PDF', async ({ page, dataDir }) => {
  const verifyOriginal = await prepareMixedPdf(page, dataDir, 'OUTRO TEXTO')
  await expect(page.locator('figure.pdf-card')).toBeVisible()
  await page.getByRole('textbox', { name: 'Conteúdo da nota' }).press('Control+Shift+f')
  const search = page.getByRole('search')
  await search.getByRole('textbox', { name: 'Pesquisar', exact: true }).fill('auto layout')
  const hit = search.getByRole('list', { name: 'Resultados da busca' }).getByRole('button')
  await expect(hit).toContainText('PDF · Pág. 2', { timeout: 15000 })
  const clear = search.getByRole('button', { name: 'Limpar OCR dos resultados…' })
  await expect(clear).toBeEnabled({ timeout: 15000 })
  await expect.poll(() => scans(dataDir).length, { timeout: 15000 }).toBe(2)
  await clear.click()
  const confirm = page.getByRole('dialog', { name: 'Limpar cache de OCR?', exact: true })
  await confirm.getByRole('button', { name: 'Limpar OCR', exact: true }).click()
  const done = page.getByRole('dialog', { name: 'Limpar cache de OCR', exact: true })
  await expect(done).toContainText('Leituras removidas do cache de OCR · 1')
  await done.locator('.dialog-actions').getByRole('button', { name: 'Fechar', exact: true }).click()
  await expect(search).toBeHidden()
  expect(scans(dataDir)).toEqual([expect.stringMatching(/OUTRO TEXTO/i)])
  await page.locator('figure.pdf-card figcaption').first().click({ button: 'right' })
  await page.getByRole('button', { name: 'Limpar OCR do PDF…' }).click()
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: 'Limpar OCR', exact: true }).click()
  await expect(done).toContainText('Leituras removidas do cache de OCR · 1')
  expect(scans(dataDir)).toEqual([])
  await verifyOriginal()
})
