import { expect, test } from './electronFixture'

test('na tabela que abre a nota, o primeiro comando cria o parágrafo acima e exibe Alt+Shift+Enter', async ({ page, app }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, '| A | B |\n| --- | --- |\n| C | D |', (await api.readPage(id)).revision)
  })
  await page.reload()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(640, 480))
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const cell = editor.locator('td').last()
  const menu = page.locator('.popup')
  const first = menu.getByRole('button').first()
  for (const source of ['right', 'keyboard', 'toolbar']) {
    if (source === 'right') await cell.click({ button: 'right' })
    else {
      await cell.click()
      if (source === 'keyboard') await page.keyboard.press('Shift+F10')
      else await page.getByRole('button', { name: 'Opções da tabela', exact: true }).click()
    }
    await expect(first).toHaveAccessibleName('Inserir parágrafo acima da tabela')
    await expect(first).toBeInViewport({ ratio: .99 })
    await expect(first).toBeFocused()
    await expect(first.locator('kbd')).toHaveText('Alt+Shift+Enter')
    const second = menu.getByRole('button').nth(1)
    await expect(second).toHaveAccessibleName('Inserir parágrafo abaixo da tabela')
    await expect(second.locator('kbd')).toHaveText('Alt+Enter')
    await first.click()
    await expect(editor).toBeFocused()
    await expect(editor.locator(':scope > p')).toHaveText([''])
    await expect(editor.locator(':scope > p + .tableWrapper')).toHaveCount(1)
    await page.keyboard.press('Control+z')
    await expect(editor.locator(':scope > p')).toHaveCount(0)
  }
})

test('o menu e a barra inserem parágrafos de ambos os lados, mantendo a tabela e o texto ao reabrir', async ({ page }) => {
  const id = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const markdown = 'Antes\n\n| A | B |\n| --- | --- |\n| C | D |\n\nDepois'
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    await api.setPreferences({ shortcuts: { tableLeaveBefore: 'Alt+Shift+q' } })
    return id
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const cell = editor.locator('td').last()
  const lines = editor.locator(':scope > p')
  const menu = page.locator('.popup')
  await cell.click({ button: 'right' })
  await expect(menu.getByRole('button').first()).toHaveAccessibleName('Inserir parágrafo acima da tabela')
  await expect(menu.getByRole('button', { name: 'Inserir parágrafo acima da tabela' }).locator('kbd')).toHaveText('Alt+Shift+Q')
  await menu.getByRole('button', { name: 'Inserir parágrafo acima da tabela' }).click()
  await expect(editor).toBeFocused()
  await expect(lines).toHaveText(['Antes', '', 'Depois'])
  await page.keyboard.type('Acima')
  await cell.click()
  await page.getByRole('button', { name: 'Opções da tabela', exact: true }).click()
  await menu.getByRole('button', { name: 'Inserir parágrafo abaixo da tabela' }).click()
  await expect(editor).toBeFocused()
  await expect(lines).toHaveText(['Antes', 'Acima', '', 'Depois'])
  await page.keyboard.type('Abaixo')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).toContain('Abaixo')
  await page.reload()
  await expect(lines).toHaveText(['Antes', 'Acima', 'Abaixo', 'Depois'])
  await expect(editor.locator('th,td')).toHaveText(['A', 'B', 'C', 'D'])
  await cell.click()
  await page.keyboard.press('Alt+Shift+q')
  await page.keyboard.type('!')
  await expect(lines).toHaveText(['Antes', 'Acima', '!', 'Abaixo', 'Depois'])
  await cell.click()
  await page.keyboard.press('Alt+Enter')
  await page.keyboard.type('?')
  await expect(lines).toHaveText(['Antes', 'Acima', '!', '?', 'Abaixo', 'Depois'])
})
