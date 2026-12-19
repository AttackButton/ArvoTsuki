import { expect, test } from './electronFixture'

test('digitar um link Markdown continua funcionando sem conversão automática de URLs', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ autoLinkWebUrls: false })
    await api.savePage(id, '', (await api.readPage(id)).revision)
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const link = editor.getByRole('link', { name: 'Pesquisar no Google', exact: true })
  const source = '[Pesquisar no Google](https://www.google.com)'
  await editor.click()
  await page.keyboard.type(source)
  await expect(link).toHaveAttribute('href', 'https://www.google.com')
  await editor.press('Control+z')
  await expect(editor).toHaveText(source)
  await expect(editor.locator('a')).toHaveCount(0)
  await editor.press('Control+y')
  await expect(link).toHaveAttribute('href', 'https://www.google.com')
  await page.keyboard.type(' ou [escreva](mailto:contato@example.org).')
  const mail = editor.getByRole('link', { name: 'escreva', exact: true })
  await expect(mail).toHaveAttribute('href', 'mailto:contato@example.org')
  await editor.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(link).toHaveAttribute('href', 'https://www.google.com')
  await expect(mail).toHaveAttribute('href', 'mailto:contato@example.org')
})
