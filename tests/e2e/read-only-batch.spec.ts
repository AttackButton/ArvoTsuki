import { expect, test } from './electronFixture'

test('Localizar e aplicar avisa sobre a nota em modo somente leitura e grava apenas a outra aba', async ({ page }) => {
  const original = await page.evaluate(async () => {
    const api = window.desktop
    const locked = await api.create('page', null, 'Referência', 'Versão inicial')
    const draft = await api.create('page', null, 'Rascunho', 'Texto inicial')
    await api.setPreferences({ lastPageId: locked.id, openPageIds: [locked.id, draft.id] })
    return { id: locked.id, note: await api.readPage(locked.id) }
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toHaveText('Versão inicial')
  await editor.press('Control+Shift+m')
  await expect(editor).toHaveAttribute('aria-readonly', 'true')
  await page.getByRole('tab', { name: 'Rascunho', exact: true }).click()
  await expect(editor).toHaveText('Texto inicial')

  await editor.press('Control+h')
  const panel = page.getByRole('region', { name: 'Localizar e aplicar' })
  await panel.getByLabel('Onde buscar').selectOption('tabs')
  await panel.getByRole('textbox', { name: 'Localizar 1', exact: true }).fill('inicial')
  await panel.getByRole('textbox', { name: 'Substituir por 1' }).fill('final')
  await panel.getByRole('button', { name: 'Gerar prévia' }).click()
  const preview = panel.getByRole('region', { name: 'Prévia das alterações' })
  await expect(preview).toContainText('2 ocorrências em 2 notas')
  await preview.getByRole('button', { name: 'Aplicar a todas' }).click()
  const result = page.getByRole('status').filter({ hasText: '1 nota alterada.' })
  await result.getByText('Ver avisos (1)').click()
  await expect(result.getByRole('listitem')).toHaveText(/Referência.*somente leitura/)

  await page.reload()
  await expect(editor).toHaveText('Texto final')
  await page.getByRole('tab', { name: 'Referência', exact: true }).click()
  await expect(editor).toHaveAttribute('aria-readonly', 'true')
  await expect(editor).toHaveText('Versão inicial')
  expect(await page.evaluate(id => window.desktop.readPage(id), original.id)).toEqual(original.note)
})
