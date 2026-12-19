import { displayName } from '../../src/shared/branding'
import { expect, test } from './electronFixture'
import { treeRow } from './tree'

test('na primeira abertura o guia identifica os exemplos e o leitor pode experimentar a lista', async ({ page }) => {
  await expect(page.getByRole('tab', { name: 'Comece por aqui', selected: true })).toBeVisible()
  await expect(treeRow(page, 'Exemplos do ' + displayName)).toHaveAttribute('aria-expanded', 'true')
  await expect(treeRow(page, 'Modelos')).toHaveAttribute('aria-expanded', 'true')
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toContainText(/exemplo/i)
  await treeRow(page, 'Exemplo de lista').click()
  await expect(page.getByRole('tab', { name: 'Exemplo de lista', selected: true })).toBeVisible()
  await expect(editor.locator('ol').first()).toBeVisible()
  const task = editor.getByRole('checkbox').first()
  await expect(task).not.toBeChecked()
  await task.check()
  await expect(task).toBeChecked()
})
