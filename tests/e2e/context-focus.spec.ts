import { expect, test } from './electronFixture'

test('o clique direito após digitar dispensa o contorno inicial e as setas voltam a mostrá-lo', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.fill('Uma linha')
  await editor.press('End')
  await page.keyboard.type(' da nota')
  const line = editor.getByText('Uma linha da nota', { exact: true })
  const menu = page.getByRole('group', { name: 'Opções da nota' })
  const insert = menu.getByRole('button', { name: 'Inserir tabela…', exact: true })
  for (const keyboard of [false, true, false]) {
    if (keyboard) await editor.press('Shift+F10')
    else await line.click({ button: 'right' })
    await expect(insert).toBeFocused()
    await expect(insert).toHaveCSS('outline-style', keyboard ? 'solid' : 'none')
    await page.keyboard.press('ArrowDown')
    await expect(insert).not.toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(insert).toBeFocused()
    await expect(insert).toHaveCSS('outline-style', 'solid')
    await page.keyboard.press('Escape')
    await expect(editor).toBeFocused()
  }
})
