import { expect, test } from './electronFixture'

test('as preferências das divisões lembram ícones e cores de forma independente', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  const open = async () => {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    await dialog.getByRole('searchbox').fill('split')
  }
  const saveAndReopen = async () => {
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(dialog).toBeHidden()
    await page.reload()
    await open()
  }
  const group = dialog.getByRole('group', { name: 'Divisões de notas' })
  const colors = group.getByRole('checkbox', { name: 'Destacar as divisões e suas abas com cores' })
  const glyphs = group.getByRole('checkbox', { name: 'Mostrar ícones e números nas abas divididas' })
  const first = group.getByLabel('Cor da primeira divisão')
  const reset = group.getByRole('button', { name: 'Usar cor padrão' })

  await open()
  await expect(colors).toBeChecked()
  await expect(glyphs).toBeChecked()
  await expect(first).toHaveValue('#c65362')
  await first.evaluate(input => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(input, '#aabb22')
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await expect(reset).toBeEnabled()
  await colors.uncheck()
  await expect(first).toBeDisabled()
  await saveAndReopen()
  await expect(colors).not.toBeChecked()
  await expect(glyphs).toBeChecked()
  await expect(first).toHaveValue('#aabb22')

  await colors.check()
  await glyphs.uncheck()
  await reset.click()
  await saveAndReopen()
  await expect(colors).toBeChecked()
  await expect(glyphs).not.toBeChecked()
  await expect(first).toHaveValue('#c65362')
})
