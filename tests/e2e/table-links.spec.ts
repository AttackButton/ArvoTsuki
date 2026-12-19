import { expect, test } from './electronFixture'

test('o link colado numa célula abre a tabela exata em outra nota e volta ao texto original', async ({ page, app }) => {
  const { source, dest } = await page.evaluate(async () => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    await api.savePage(source, '<table><tr><td>Consulte</td><td></td></tr></table>', (await api.readPage(source)).revision)
    const dest = await api.create('page', null, 'Materiais',
      '<table><tr><td>Primeira</td></tr></table>\n\n# Assuntos\n\n| Disciplina | Valor |\n| --- | --- |\n| Física | 10 |')
    await api.setPreferences({ lastPageId: dest.id, openPageIds: [source, dest.id] })
    return { source, dest: dest.id }
  })
  await page.reload()
  const content = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const target = content.locator('table').last()
  await target.getByText('Física', { exact: true }).click({ button: 'right' })
  await page.locator('.popup').getByRole('button', { name: 'Copiar link da tabela', exact: true }).click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain('#table-')
  const href = await app.evaluate(({ clipboard }) => clipboard.readText())
  expect(href.startsWith('folio-local://note/' + dest + '#table-')).toBe(true)
  const anchor = href.split('#table-')[1]
  await expect(target).toHaveAttribute('data-table-id', anchor)
  expect(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, dest)).toContain('data-table-id="' + anchor + '"')
  await page.getByRole('tab').first().click()
  await content.locator('td').last().click()
  await page.keyboard.press('Control+v')
  const link = content.locator('td a')
  await expect(link).toHaveText('Tabela 2 · Materiais')
  await expect(link).toHaveAttribute('href', href)
  await expect(content.locator('table')).toHaveCount(1)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, source)).toContain(href)

  await page.reload()
  await page.getByRole('tab', { name: 'Materiais', exact: true }).click()
  await content.getByRole('button', { name: 'Recolher seção: Assuntos', exact: true }).click()
  await expect(target).toBeHidden()
  await page.getByRole('tab').first().click()
  await link.click({ modifiers: ['Control'] })
  await expect(target).toBeVisible()
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest('table')?.dataset.tableId)).toBe(anchor)
  await page.getByRole('button', { name: 'Voltar à nota de origem', exact: true }).click()
  await expect(link).toBeVisible()
  await expect(content.locator('table')).toHaveCount(1)
})

test('o menu do link navega na mesma nota sem incorporar a tabela', async ({ page }) => {
  const anchor = '11a64067-2900-446a-92a7-c19bd28cc03d'
  await page.evaluate(async id => {
    const api = window.desktop
    const pageId = (await api.preferences()).lastPageId!
    const href = 'arvotsuki://note/' + pageId + '#table-' + id
    await api.savePage(pageId, '[Ver prazos](' + href + ')\n\n<table data-table-id="' + id +
      '"><tr><td>Prazo</td></tr></table>', (await api.readPage(pageId)).revision)
  }, anchor)
  await page.reload()
  const content = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await content.locator('a').first().click({ button: 'right' })
  await page.locator('.popup').getByRole('button', { name: 'Ir à tabela vinculada', exact: true }).click()
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest('table')?.dataset.tableId)).toBe(anchor)
  await expect(content.locator('table')).toHaveCount(1)
})
