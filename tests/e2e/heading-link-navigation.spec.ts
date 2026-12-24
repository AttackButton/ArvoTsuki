import { expect, test } from './electronFixture'
import { treeRow } from './tree'
import { openSourceAction, returnToSource } from './navigation'

test('o sumário copia o título estável e o link revela o título ou caderno exatos', async ({ page, app }) => {
  const { source, dest, book } = await page.evaluate(async () => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    const book = await api.create('notebook', null, 'Documentação')
    const dest = await api.create('page', book.id, 'Guia', '# Geral\n\n## Meta\n\nTexto da meta')
    await api.setPreferences({ lastPageId: dest.id, openPageIds: [source, dest.id] })
    return { source, dest: dest.id, book: book.id }
  })
  await page.reload()
  await page.getByRole('button', { name: 'Exibir', exact: true }).click()
  await page.getByRole('button', { name: 'Sumário da nota', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Sumário da nota' })
  await dialog.getByRole('button', { name: 'Copiar link para este título · Geral › Meta', exact: true }).click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain('#heading-')
  const href = await app.evaluate(({ clipboard }) => clipboard.readText())
  expect(href.startsWith('folio-local://note/' + dest + '#heading-')).toBe(true)
  const content = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click()
  await page.evaluate(async ({ source, dest, book, href }) => {
    const api = window.desktop
    const target = await api.readPage(dest)
    await api.savePage(dest, target.markdown.replace('>Meta<', '>Meta revisada<'), target.revision)
    await api.savePage(source, '[Seção](' + href + ') e [Pasta](arvotsuki://notebook/' + book + ')', (await api.readPage(source)).revision)
    await api.setPreferences({ lastPageId: dest, openPageIds: [source, dest] })
  }, { source, dest, book, href })
  await page.reload()
  await content.getByRole('button', { name: 'Recolher seção: Geral', exact: true }).click()
  await expect(content.locator('h2')).toBeHidden()
  const originTab = page.getByRole('tab').first()
  await originTab.click()
  await content.getByRole('link', { name: 'Seção', exact: true }).click({ modifiers: ['Control'] })
  await expect(content.locator('h2')).toBeVisible()
  await expect(content.locator('h2')).toHaveText(/Meta revisada/)
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest('h2')?.textContent)).toContain('Meta revisada')
  await returnToSource(page)
  await content.getByRole('link', { name: 'Pasta', exact: true }).click({ modifiers: ['Control'] })
  await expect(treeRow(page, 'Documentação')).toHaveAttribute('aria-selected', 'true')
  await expect(originTab).toHaveAttribute('aria-selected', 'true')
  await expect(content.getByRole('link', { name: 'Pasta', exact: true })).toBeVisible()
})

test('reordenar move o título com seu conteúdo e uma cópia recebe outro endereço', async ({ page }) => {
  const anchor = '01234567-89ab-4def-8123-456789abcdef'
  const id = await page.evaluate(async anchor => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const markdown = [
      'Introdução', '# Zeta', '<h2 data-heading-id="' + anchor + '">Meta</h2>', 'Detalhes Z',
      '# Alfa', 'Texto A', '[Consultar meta](arvotsuki://note/' + id + '#heading-' + anchor + ')',
    ]
    await api.savePage(id, markdown.join('\n\n'), (await api.readPage(id)).revision)
    return id
  }, anchor)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const intro = editor.getByText('Introdução', { exact: true })
  await intro.click()
  await page.keyboard.press('Control+Shift+o')
  const organize = page.getByRole('dialog', { name: 'Organizar linhas' })
  await organize.getByLabel('O que organizar').selectOption({ label: 'Títulos da nota inteira' })
  await organize.getByLabel('Critério').selectOption('alphabetical')
  await organize.getByRole('button', { name: 'Organizar', exact: true }).click()
  await expect(editor.locator('h1')).toHaveText(['Alfa', 'Zeta'])
  await expect(editor.locator('h2')).toHaveAttribute('data-heading-id', anchor)
  await expect(editor.locator('h2 + p')).toHaveText('Detalhes Z')

  // Select the complete subtree between the end of its parent and the end of its body.
  await editor.evaluate(el => {
    const parent = el.querySelectorAll('h1')[1].lastChild!
    const details = el.querySelector('h2 + p')!.lastChild!
    getSelection()!.setBaseAndExtent(parent, parent.textContent!.length, details, details.textContent!.length)
    document.dispatchEvent(new Event('selectionchange'))
  })
  await page.keyboard.press('Control+c')
  await intro.click()
  await page.keyboard.press('End')
  await page.keyboard.press('Control+v')
  const headings = editor.locator('h2')
  await expect(headings).toHaveCount(2)
  const copyId = await headings.first().getAttribute('data-heading-id')
  expect(copyId).toMatch(/^[\da-f-]{36}$/)
  expect(copyId).not.toBe(anchor)
  await expect(headings.last()).toHaveAttribute('data-heading-id', anchor)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).toContain('data-heading-id="' + copyId + '"')
  await page.reload()
  await editor.getByRole('link', { name: 'Consultar meta', exact: true }).click({ modifiers: ['Control'] })
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest('h2')?.dataset.headingId)).toBe(anchor)
  await expect(page.getByRole('button', { name: 'Voltar à última nota acessada', exact: true })).toBeDisabled()
  await returnToSource(page)
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest('p')?.textContent)).toContain('Consultar meta')
  const origin = await openSourceAction(page)
  await expect(page.getByRole('menu', { name: 'Abas recentemente acessadas' })).toBeVisible()
  await expect(origin).toHaveCount(0)
})
