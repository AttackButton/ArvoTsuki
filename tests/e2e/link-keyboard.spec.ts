import { expect, test } from './electronFixture'

test('sugestões de links anunciam o destino ativo e preservam Tab nas células durante a escrita comum', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    await api.create('page', null, 'Registro local')
    await api.savePage(source, '| A | B |\n| --- | --- |\n| Primeira | Segunda |', (await api.readPage(source)).revision)
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const cells = editor.getByRole('cell')
  await cells.first().click()
  await editor.press('End')
  await page.keyboard.type(' Regist')
  const suggestions = page.getByRole('group', { name: 'Sugestões de links' })
  await expect(suggestions).toBeVisible()
  await expect(editor).toHaveAttribute('aria-controls', (await suggestions.getAttribute('id'))!)
  await expect(suggestions.getByRole('status')).toBeEmpty()
  await page.keyboard.press('Tab')
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest('td')?.cellIndex)).toBe(1)
  await expect(suggestions).toBeHidden()
  await expect(editor).not.toHaveAttribute('aria-controls', /.+/)
  await editor.press('End')
  await page.keyboard.type(' [[Regist')
  await expect(suggestions.getByRole('status')).toContainText('Registro local')
  await page.keyboard.press('Escape')
  await expect(suggestions).toBeHidden()
  await expect(cells.last()).toContainText('[[Regist')
})
