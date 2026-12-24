import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'
import { treeRow } from './tree'
import { openSourceAction, returnToSource } from './navigation'

const content = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const targetName = 'Medidas <A> & B'

async function createNotes(page: Page) {
  const ids = await page.evaluate(async name => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    const lines = Array.from({ length: 100 }, (_, i) => 'Passagem ' + i)
    lines[60] = 'Consulte a referência'
    await api.savePage(source, lines.join('\n\n'), (await api.readPage(source)).revision)
    const target = await api.create('page', null, name, 'Medidas do destino original')
    await api.setPreferences({ lastPageId: source, openPageIds: [source, target.id] })
    return { source, target: target.id }
  }, targetName)
  await page.reload()
  await expect(content(page).getByText('Passagem 0', { exact: true })).toBeAttached()
  return ids
}

test('o link copiado da árvore segue a nota renomeada e movida e volta ao trecho de origem', async ({ page, app }) => {
  const { source, target } = await createNotes(page)
  const href = 'folio-local://note/' + target
  const editor = content(page)
  await treeRow(page, targetName).click({ button: 'right' })
  await page.getByRole('button', { name: 'Copiar link da nota', exact: true }).click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(href)
  await editor.getByText('Consulte a referência', { exact: true }).click()
  await editor.press('End')
  await editor.press('Space')
  await editor.press('Control+v')
  const link = editor.getByRole('link', { name: targetName, exact: true })
  await expect(link).toHaveAttribute('href', href)
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, source)).toContain(href)

  await page.evaluate(async ({ id, oldName }) => {
    const api = window.desktop
    const folder = await api.create('notebook', null, 'Referências')
    await api.rename(id, 'Medidas revisadas')
    await api.move(id, folder.id, 0)
    await api.create('page', null, oldName, 'Outra nota com o nome antigo')
  }, { id: target, oldName: targetName })
  await page.reload()
  await expect(link).toHaveAttribute('href', href)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await link.click()
  const area = page.locator('.paper-scroll')
  const top = await area.evaluate(el => el.scrollTop)
  expect(top).toBeGreaterThan(100)
  const opened = await app.evaluateHandle(({ shell }) => {
    const urls: string[] = []
    shell.openExternal = async url => { urls.push(url) }
    return urls
  })
  await link.click({ modifiers: ['Control'] })
  await expect(editor).toHaveText('Medidas do destino original')
  await expect(page.getByRole('tab', { name: 'Medidas revisadas' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab')).toHaveCount(2)
  await returnToSource(page)
  await expect(link).toBeInViewport()
  await expect.poll(() => area.evaluate(el => el.scrollTop)).toBeCloseTo(top, 0)
  await expect.poll(() => page.evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest('p')?.textContent))
    .toContain('Consulte a referência')
  expect(await opened.jsonValue()).toEqual([])
})

test('copiar de uma aba inativa, colar como texto e abrir por teclado depois de restaurar a nota', async ({ page, app }) => {
  const { source, target } = await createNotes(page)
  const editor = content(page)
  const tab = page.getByRole('tab', { name: targetName, exact: true })
  await tab.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Copiar link da nota', exact: true }).click()
  await expect(tab).toHaveAttribute('aria-selected', 'false')
  const href = 'folio-local://note/' + target
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(href)
  await app.evaluate(({ clipboard }, url) => clipboard.writeText(url), href)
  await editor.getByText('Passagem 0', { exact: true }).click()
  await editor.press('End')
  await editor.press('Enter')
  await editor.press('Control+v')
  const link = editor.locator('a').filter({ hasText: href })
  await expect(link).toHaveAttribute('href', href)
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, source)).toContain(href)

  await page.evaluate(id => window.desktop.removeMany([id], true), target)
  await page.reload()
  await link.click({ modifiers: ['Control'] })
  const recovery = page.getByRole('dialog', { name: 'Nota encontrada na Lixeira' })
  await expect(recovery).toContainText(targetName)
  await recovery.getByRole('button', { name: 'Cancelar' }).click()
  await expect(link).toBeInViewport()
  await page.evaluate(id => window.desktop.restore(id, null), target)
  await page.reload()
  await link.click()
  await editor.press('Shift+F10')
  const open = page.getByRole('button', { name: 'Abrir nota vinculada', exact: true })
  await expect(open).toBeFocused()
  await open.press('Enter')
  await expect(editor).toHaveText('Medidas do destino original')
})

test('Voltar ao trecho de origem percorre na ordem inversa os links seguidos entre três notas', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const first = (await api.preferences()).lastPageId!
    const last = await api.create('page', null, 'Resultados', 'Resultado final')
    const next = await api.create('page', null, 'Medidas', 'Veja os [resultados](notarium://note/' + last.id + ').')
    await api.savePage(first, 'Consulte as [medidas](arvotsuki://note/' + next.id + ').', (await api.readPage(first)).revision)
    await api.setPreferences({ openPageIds: [first], lastPageId: first, openLinksOnClick: true })
  })
  await page.reload()
  const editor = content(page)
  const firstLink = editor.getByRole('link', { name: 'medidas' })
  const nextLink = editor.getByRole('link', { name: 'resultados' })
  await firstLink.click()
  await nextLink.click()
  await expect(editor).toHaveText('Resultado final')
  const origin = await openSourceAction(page)
  await expect(origin).toContainText('Medidas')
  await origin.press('Enter')
  await expect(nextLink).toBeVisible()
  await returnToSource(page)
  await expect(firstLink).toBeVisible()
})

test('Ctrl+K mostra o caminho de notas homônimas e mantém o texto selecionado como rótulo', async ({ page }) => {
  const target = await page.evaluate(async () => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    const study = await api.create('notebook', null, 'Estudo')
    const project = await api.create('notebook', null, 'Projeto')
    await api.create('page', study.id, 'Roteiro', 'Conteúdo do estudo')
    const target = await api.create('page', project.id, 'Roteiro', 'Conteúdo do projeto')
    await api.savePage(source, 'Consulte o **planejamento** atualizado.', (await api.readPage(source)).revision)
    return target.id
  })
  await page.reload()
  const editor = content(page)
  await editor.getByText('planejamento', { exact: true }).dblclick()
  await editor.press('Control+k')
  const dialog = page.getByRole('dialog', { name: 'Inserir link' })
  await dialog.getByLabel('Pesquisar na biblioteca').fill('Roteiro')
  await expect(dialog.getByRole('button', { name: /Nota · Estudo.*Roteiro/ })).toBeVisible()
  await dialog.getByRole('button', { name: /Nota · Projeto.*Roteiro/ }).click()
  await expect(dialog.getByLabel('Endereço')).toHaveValue('folio-local://note/' + target)
  await dialog.getByRole('button', { name: 'Inserir', exact: true }).click()
  const link = editor.getByRole('link', { name: 'planejamento', exact: true })
  await expect(link).toHaveAttribute('href', 'folio-local://note/' + target)
  await expect(editor.locator('strong')).toHaveText('planejamento')
  await expect(editor).toHaveText('Consulte o planejamento atualizado.')
  await link.click({ modifiers: ['Control'] })
  await expect(editor).toHaveText('Conteúdo do projeto')
})
