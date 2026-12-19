import { displayName } from '../../src/shared/branding'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from './studyFixture'

test('o menu do cartão permite localizar um original movido e copiar só este anexo', async ({ app, page, dataDir }) => {
  const original = join(dataDir, 'Capa.psd')
  const moved = join(dataDir, 'Capa final.psd')
  await writeFile(original, 'arte')
  await page.evaluate(async () => {
    const { fileAssociations } = await window.desktop.preferences()
    await window.desktop.setPreferences({ fileAssociations: { ...fileAssociations, psd: 'link' } })
  })
  await app.evaluate(({ dialog, clipboard }, { url, moved }) => {
    clipboard.writeText(url)
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [moved] })
  }, { url: pathToFileURL(original).href, moved })
  const body = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const card = body.locator('figure.project-card')
  const options = card.getByRole('button', { name: /^Opções do arquivo ·/ })
  const menu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  const embed = menu.getByRole('button', { name: 'Copiar só este arquivo para a biblioteca' })
  await body.fill('')
  await body.press('Control+v')
  await expect(card).toContainText('PSD · 4 B · Vínculo externo')
  await options.click()
  await menu.getByRole('button', { name: 'Copiar caminho', exact: true }).click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(original)
  await body.press('Control+s')
  const saved = () => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })
  await expect.poll(saved).toContain('folio-local://project/')
  await rename(original, moved)
  await page.reload()
  await expect(card).toContainText('Arquivo indisponível')
  await card.locator('.project-icon').click({ button: 'right' })
  await expect(embed).toBeDisabled()
  await menu.getByRole('button', { name: 'Localizar arquivo…' }).click()
  await expect(card).toContainText('Capa final.psd')
  await expect(card).toContainText('PSD · 4 B · Vínculo externo')
  await options.click()
  await embed.click()
  await expect(card).toContainText('PSD · 4 B · Cópia no ' + displayName)
  await expect.poll(saved).toMatch(/\.\.\/assets\/[a-f\d-]+\.psd/)
  expect(await page.evaluate(async () => (await window.desktop.preferences()).fileAssociations.psd)).toBe('link')
  expect(await readFile(moved, 'utf8')).toBe('arte')
  await page.reload()
  await expect(card).toContainText('PSD · 4 B · Cópia no ' + displayName)
  await options.click()
  await expect(menu.getByRole('button', { name: 'Copiar caminho', exact: true })).toBeVisible()
  await expect(embed).toHaveCount(0)
})
