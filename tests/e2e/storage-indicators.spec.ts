import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import type { Preferences } from '../../src/shared/api'
import { expect, test } from './studyFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const read = (page: Page, id: string) => page.evaluate(id => window.desktop.readPage(id), id)

async function indicators(page: Page, mode: Preferences['storageIndicators']) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByRole('searchbox').first().fill('Indicadores de armazenamento')
  await dialog.getByRole('combobox', { name: 'Indicadores de armazenamento' }).selectOption(mode)
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toBeHidden()
}

// A transparent overlay is considered visible by Playwright's toBeVisible.
const visible = (badge: Locator) => badge.evaluateAll(items => items.some(item =>
  item.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })))

test('identifica o vínculo externo, mantém o resumo no botão direito e sempre sinaliza o original ausente', async ({ page, dataDir }) => {
  const original = join(dataDir, 'Estudo de luz.psd')
  await writeFile(original, 'arte')
  const { id, revision } = await page.evaluate(async path => {
    const api = window.desktop
    const { fileAssociations, lastPageId: id } = await api.preferences()
    await api.setPreferences({ fileAssociations: { ...fileAssociations, psd: 'link' } })
    const [file] = await api.importLocalFiles([path])
    const markdown = '<figure data-notarium="document"><a href="' + file.src + '">Estudo de luz.psd</a></figure>\n'
    return { id: id!, revision: await api.savePage(id!, markdown, (await api.readPage(id!)).revision) }
  }, original)
  await page.reload()
  const card = editor(page).locator('figure.project-card')
  const badge = card.locator('.storage-indicator[data-location="external"]')
  const summary = page.getByRole('group', { name: 'Opções da nota', exact: true }).locator('.storage-summary')
  await expect.poll(() => visible(badge)).toBe(true)
  await expect(badge).toHaveAttribute('title', /backup|cópia de segurança/i)
  await expect.poll(() => badge.getAttribute('title')).toContain(original)
  await expect(badge).toHaveAttribute('aria-label', /externo/i)

  await indicators(page, 'hidden')
  await expect.poll(() => visible(badge)).toBe(false)
  await card.locator('.project-icon').click({ button: 'right' })
  await expect(summary).toHaveAttribute('data-location', 'external')
  await expect(summary).toBeVisible()
  await page.keyboard.press('Escape')
  await rename(original, original + '.movido')
  await page.reload()
  await expect(card).toContainText('Arquivo indisponível')
  expect(await page.evaluate(async () => (await window.desktop.preferences()).storageIndicators)).toBe('hidden')
  const missing = card.locator('.storage-indicator[data-location="missing"]')
  await expect.poll(() => visible(missing)).toBe(true)
  await expect.poll(() => missing.getAttribute('title')).toContain(original)
  await card.locator('.project-icon').click({ button: 'right' })
  await expect(summary).toHaveAttribute('data-location', 'missing')
  await expect(page.getByRole('button', { name: 'Localizar arquivo…' })).toBeEnabled()
  await page.keyboard.press('Escape')
  await rename(original + '.movido', original)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(missing).toHaveCount(0)
  await expect(badge).toHaveCount(0)
  await card.locator('.project-icon').click({ button: 'right' })
  await expect(summary).toHaveAttribute('data-location', 'external')
  expect((await read(page, id)).revision).toBe(revision)
})

test('alterna indicadores de cópia e internet sem mudar a nota, a seleção da imagem ou o histórico', async ({ page }) => {
  const { id, revision } = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const canvas = document.createElement('canvas')
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(result => resolve(result!)))
    const { src } = await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()) })
    const site = '<figure data-notarium="website"><a href="https://example.com/">Guia</a></figure>'
    const markdown = '![Exemplo](' + src + ')\n\n' + site + '\n\nFim\n'
    return { id, revision: await api.savePage(id, markdown, (await api.readPage(id)).revision) }
  })
  await page.reload()
  const body = editor(page)
  const image = body.getByAltText('Exemplo')
  const local = page.locator('.reading-body .storage-indicator.storage-image[data-location="library"]')
  const site = body.locator('figure.website-card')
  const web = site.locator('.storage-indicator[data-location="web"]')
  await expect(image).toHaveJSProperty('naturalWidth', 300)
  await expect(site).toBeVisible()
  await expect.poll(() => visible(local)).toBe(false)
  await expect.poll(() => visible(web)).toBe(false)

  await indicators(page, 'always')
  await expect.poll(() => visible(local)).toBe(true)
  await expect.poll(() => visible(web)).toBe(true)
  await expect(local).toHaveAttribute('title', /backup|cópia de segurança/i)
  await expect(body.locator('.storage-image')).toHaveCount(0)
  await expect.poll(async () => {
    const rect = await image.boundingBox()
    const icon = await local.boundingBox()
    return rect && icon && Math.abs(rect.x + rect.width - icon.x - icon.width) < 8 && Math.abs(rect.y - icon.y) < 8
  }).toBe(true)
  await local.click({ button: 'right' })
  await expect(page.locator('.storage-summary[data-location="library"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await image.click()
  await expect(image).toHaveClass(/ProseMirror-selectednode/)
  await page.reload()
  await expect.poll(() => visible(local)).toBe(true)
  await expect.poll(() => visible(web)).toBe(true)
  await indicators(page, 'hover')
  await image.hover()
  await expect.poll(() => visible(local)).toBe(true)
  await expect.poll(() => visible(web)).toBe(false)
  await site.hover()
  await expect.poll(() => visible(local)).toBe(false)
  await expect.poll(() => visible(web)).toBe(true)
  expect((await read(page, id)).revision).toBe(revision)

  await body.getByText('Fim', { exact: true }).click()
  await body.press('End')
  await page.keyboard.insertText(' da nota')
  await body.press('Control+s')
  await expect.poll(async () => (await read(page, id)).markdown).toContain('Fim da nota')
  expect((await read(page, id)).markdown).not.toMatch(/storage-indicator|data-location|backup/i)
  await body.press('Control+z')
  await expect(body.getByText('Fim', { exact: true })).toBeVisible()
})
