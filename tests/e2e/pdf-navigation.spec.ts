import { mediaPath } from '../synthetic/paths'
import { expect, test } from './studyFixture'
import { currentPdfPage } from './pdf'

test('navega, busca e altera zoom e noite somente no PDF em foco', async ({ page }) => {
  const state = await page.evaluate(async path => {
    const api = window.desktop
    const { src } = await api.importMedia(path)
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ nightMode: false, pageZoom: 100 })
    const figure = '<figure data-notarium="document"><a href="' + src + '">Apostila.pdf</a></figure>'
    await api.savePage(id, figure, (await api.readPage(id)).revision)
    return { id, snapshot: await api.readPage(id) }
  }, mediaPath('duas-paginas.pdf'))
  await page.reload()
  const card = page.locator('figure.pdf-card')
  const preview = card.locator('.document-preview')
  const current = currentPdfPage(card)
  const button = (name: string) => card.getByRole('button', { name, exact: true })
  await card.getByRole('button', { name: /^Abrir PDF na nota/ }).click()
  await expect(current.locator('.pdf-text-layer')).toContainText('Orbita 1')
  await expect(preview.locator('canvas')).toHaveCount(2)
  await preview.focus()
  await page.keyboard.press('Control+=')
  await expect(button('Ajustar à largura')).toHaveText('110%')
  await page.keyboard.press('Control+0')
  await expect(button('Ajustar à largura')).toHaveText('100%')
  await page.keyboard.press('Control+f')
  const input = preview.getByRole('searchbox', { name: 'Buscar neste PDF' })
  await expect(input).toBeFocused()
  await input.fill('órbita')
  await expect(preview.locator('.pdf-search [role=status]')).toHaveText('1 de 2')
  await input.press('Enter')
  await expect(current).toHaveAttribute('data-page', '2')
  await expect(current.locator('.pdf-search-hit').first()).toBeVisible()
  await input.press('Shift+Enter')
  await expect(current).toHaveAttribute('data-page', '1')
  await input.press('Escape')
  await expect(input).toBeHidden()
  await expect(preview.locator('.pdf-search-hit')).toHaveCount(0)
  await button('Rolagem contínua').click()
  await expect(preview.locator('canvas')).toHaveCount(1)
  await preview.press('PageDown')
  await expect(current.locator('.pdf-text-layer')).toContainText('Orbita 2')
  await button('Mover').click()
  await expect(preview.locator('.pdf-pages')).toHaveCSS('cursor', 'grab')
  await button('Selecionar texto').click()
  await expect(button('Mover')).toHaveAttribute('aria-pressed', 'false')
  await button('Modo noturno neste PDF').click()
  await expect(preview.locator('.document-pdf')).toHaveAttribute('data-pdf-night', '')
  expect(await page.evaluate(() => window.desktop.preferences())).toMatchObject({ nightMode: false, pageZoom: 100 })
  expect(await page.evaluate(id => window.desktop.readPage(id), state.id)).toEqual(state.snapshot)
})
