import { expect, test } from './electronFixture'

test('o recuo de uma seção fechada mede a largura no título e conserva o corpo oculto', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const content = '# Plano\n\n<p data-indent="10">Detalhe muito recuado</p>\n\n# Entrega'
    await api.savePage(id, content, (await api.readPage(id)).revision)
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const heading = editor.locator('h1').filter({ hasText: 'Plano' })
  const detail = editor.locator('p').filter({ hasText: 'Detalhe' })
  await editor.getByRole('button', { name: 'Recolher seção: Plano' }).click()
  await expect(detail).toBeHidden()
  await heading.click()
  await editor.evaluate(async root => {
    await document.fonts.ready
    const step = parseFloat(getComputedStyle(root).getPropertyValue('--folio-line-step'))
    root.closest<HTMLElement>('.paper')!.style.width = 11 * step + 'px'
  })
  await page.getByRole('toolbar', { name: 'Formatação' }).getByRole('button', { name: /^Aumentar recuo/ }).click()
  await expect(heading).toHaveAttribute('data-indent', '1')
  await expect(detail).toHaveAttribute('data-indent', '11')
  await expect(detail).toBeHidden()
  await expect(editor.locator('h1').last()).not.toHaveAttribute('data-indent')
  // Heading and body now share one step. Check both sides of the threshold
  // for preserving the minimum writing column on the visible line.
  const resize = (level: number, extra: number) => heading.evaluate((title, { level, extra }) => {
    const style = getComputedStyle(title)
    const step = parseFloat(style.getPropertyValue('--folio-line-step'))
    title.closest<HTMLElement>('.paper')!.style.width = (6 + level) * step + extra + 'px'
  }, { level, extra })
  await resize(2, -4)
  await heading.click()
  await page.keyboard.press('Tab')
  await expect(heading).toHaveAttribute('data-indent', '1')
  await expect(detail).toBeHidden()
  await resize(2, 4)
  await page.keyboard.press('Alt+ArrowRight')
  await expect(heading).toHaveAttribute('data-indent', '2')
  await expect(detail).toHaveAttribute('data-indent', '12')
  await expect(detail).toBeHidden()
  await page.keyboard.press('Tab')
  await expect(heading).toHaveAttribute('data-indent', '2')
  await page.keyboard.press('Control+z')
  await expect(heading).toHaveAttribute('data-indent', '1')
  await page.keyboard.press('Control+z')
  await expect(heading).not.toHaveAttribute('data-indent')
  await expect(detail).toHaveAttribute('data-indent', '10')
  await expect(detail).toBeHidden()
  await page.keyboard.press('Control+y')
  await resize(5, 4)
  for (let i = 0; i < 5; i++) await page.keyboard.press('Tab')
  await expect(heading).toHaveAttribute('data-indent', '5')
  await expect(detail).toHaveAttribute('data-indent', '15')
  await expect(detail).toBeHidden()
  await editor.getByRole('button', { name: 'Expandir seção: Plano' }).click()
  await expect(detail).toBeVisible()
  await expect(detail).toHaveAttribute('data-indent', '15')
})
