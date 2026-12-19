import { expect, test } from './electronFixture'

test('organiza as seções da nota a partir de um parágrafo e os subtítulos a partir do pai', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, '# Zeta\n\n## Beta\n\nCorpo B\n\n## Alfa\n\nCorpo A\n\n# Fim\n\nOutra seção', (await api.readPage(id)).revision)
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const dialog = page.getByRole('dialog', { name: 'Organizar linhas' })
  const scope = dialog.getByLabel('O que organizar')
  const criterion = dialog.getByLabel('Critério')

  await editor.getByText('Zeta', { exact: true }).click()
  await page.keyboard.press('Control+Shift+o')
  await expect(scope.locator('option:checked')).toHaveText('Subtítulos do título atual')
  await criterion.selectOption('alphabetical')
  await dialog.getByRole('button', { name: 'Organizar', exact: true }).click()
  await expect(editor.locator(':scope > *')).toHaveText(['Zeta', 'Alfa', 'Corpo A', 'Beta', 'Corpo B', 'Fim', 'Outra seção'])

  await editor.getByText('Corpo A', { exact: true }).click()
  await page.keyboard.press('Control+Shift+o')
  await scope.selectOption({ label: 'Títulos da nota inteira' })
  await criterion.selectOption('alphabetical')
  await dialog.getByRole('button', { name: 'Organizar', exact: true }).click()
  await expect(editor.locator(':scope > *')).toHaveText(['Fim', 'Outra seção', 'Zeta', 'Alfa', 'Corpo A', 'Beta', 'Corpo B'])
  await page.keyboard.press('Control+z')
  await expect(editor.locator(':scope > h1')).toHaveText(['Zeta', 'Fim'])
})

test('organiza cartões de tarefa intercalados, conserva a numeração e grava a nova ordem', async ({ page }) => {
  const source = '7. [x] Zulu\n8. Intacta\n9. [ ] Alfa'
  const id = await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    return id
  }, source)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const lines = editor.locator('ol > li > p')
  await expect(lines).toHaveText(['Zulu', 'Intacta', 'Alfa'])
  await lines.first().click()
  await lines.last().click({ modifiers: ['Control'] })
  const button = page.getByRole('button', { name: 'Organizar linhas…', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Organizar linhas', exact: true })
  await button.click()
  await expect(dialog.getByRole('checkbox', { name: 'Mover subitens com a linha' })).toBeChecked()
  const criterion = dialog.getByRole('combobox', { name: 'Critério' })
  await expect(criterion.locator('option').last()).toHaveAttribute('value', 'shuffle')
  await criterion.selectOption('alphabetical')
  await dialog.getByRole('button', { name: 'Organizar', exact: true }).press('Enter')
  await expect(lines).toHaveText(['Alfa', 'Intacta', 'Zulu'])
  await expect(editor.getByRole('checkbox').last()).toBeChecked()
  await page.keyboard.press('Control+z')
  await expect(lines).toHaveText(['Zulu', 'Intacta', 'Alfa'])
  await page.keyboard.press('Control+y')
  await expect(lines).toHaveText(['Alfa', 'Intacta', 'Zulu'])
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
    .toMatch(/Alfa[\s\S]*Intacta[\s\S]*Zulu/)
  await page.reload()
  await expect(lines).toHaveText(['Alfa', 'Intacta', 'Zulu'])
  await expect(editor.locator('ol').first()).toHaveAttribute('start', '7')
  await expect(editor.getByRole('checkbox').first()).not.toBeChecked()
  await expect(editor.getByRole('checkbox').last()).toBeChecked()
})

test('organiza os filhos da linha clicada e conserva seleções intercaladas pelo menu de contexto', async ({ page }) => {
  const markdown = '- Pesquisa\n  - Zulu\n  - Gama\n  - Beta\n  - Alfa\n- Revisão\n  - Dois\n  - Um'
  await page.evaluate(async source => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, source, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const paragraphs = editor.locator('li > p')
  const menu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  const action = menu.getByRole('button', { name: 'Organizar linhas…', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Organizar linhas', exact: true })
  const scope = dialog.getByLabel('O que organizar').locator('option:checked')
  const criterion = dialog.getByLabel('Critério')
  const confirm = dialog.getByRole('button', { name: 'Organizar', exact: true })

  await editor.getByText('Revisão', { exact: true }).click()
  await editor.getByText('Pesquisa', { exact: true }).click({ button: 'right' })
  await action.click()
  await expect(scope).toHaveText('Filhos da linha atual')
  await criterion.selectOption('alphabetical')
  await confirm.click()
  await expect(paragraphs).toHaveText(['Pesquisa', 'Alfa', 'Beta', 'Gama', 'Zulu', 'Revisão', 'Dois', 'Um'])

  await editor.getByText('Alfa', { exact: true }).click()
  await editor.getByText('Zulu', { exact: true }).click({ modifiers: ['Control'] })
  await editor.getByText('Alfa', { exact: true }).click({ button: 'right' })
  await action.click()
  await expect(scope).toHaveText('Linhas selecionadas')
  await criterion.selectOption('reverse')
  await confirm.click()
  await expect(paragraphs).toHaveText(['Pesquisa', 'Zulu', 'Beta', 'Gama', 'Alfa', 'Revisão', 'Dois', 'Um'])
})
