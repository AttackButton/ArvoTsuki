import { readFileSync } from 'node:fs'
import metadata from '../../package.json' with { type: 'json' }
import { displayName } from '../../src/shared/branding'
import { expect, test } from './electronFixture'

test('Sobre mostra os créditos e as licenças completas sem acesso à rede', async ({ page }) => {
  await page.context().setOffline(true)
  const name = 'Sobre o ' + displayName
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name, exact: true }).click()
  const dialog = page.getByRole('dialog', { name })
  await expect(dialog).toContainText('Versão ' + metadata.version)
  await expect(dialog).toContainText('© 2026 ' + metadata.author)
  await expect(dialog).toContainText('modificar e redistribuir')
  await expect(dialog).toContainText('sem garantia')
  for (const [license, file] of [
    ['AGPL-3.0-or-later', 'LICENSE'],
    ['CC BY-SA 4.0', 'LICENSES/CC-BY-SA-4.0.txt'],
  ]) {
    await dialog.locator('summary').filter({ hasText: license }).click()
    const text = dialog.getByRole('region', { name: license })
    await expect(text).toBeVisible()
    await expect(text).toHaveText(readFileSync(file, 'utf8'))
    await expect(dialog.locator('details[open]')).toHaveCount(1)
  }
  await dialog.locator('summary').filter({ hasText: 'Créditos de terceiros' }).click()
  await expect(dialog.getByText(/resources\/notices/)).toBeVisible()
  await expect(dialog.getByText(/LICENSES\.chromium\.html/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('a paleta encontra a versão do aplicativo e devolve o foco ao editor', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.focus()
  await page.keyboard.press('Control+p')
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
  await palette.getByRole('combobox').fill('versão')
  await palette.getByRole('option').filter({ hasText: 'Sobre o ' + displayName }).click()
  const dialog = page.getByRole('dialog', { name: 'Sobre o ' + displayName })
  await expect(dialog).toContainText('Versão ' + metadata.version)
  await dialog.locator('.dialog-actions').getByRole('button', { name: 'Fechar' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(editor).toBeFocused()
})
