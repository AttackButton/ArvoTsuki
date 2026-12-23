import type { Page } from '@playwright/test'
import { test, expect } from './studyFixture'

async function prepare(page: Page) {
  const target = await page.evaluate(async () => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    await api.savePage(source, '# Revisão\n\nEscreva aqui.', (await api.readPage(source)).revision)
    const other = (await api.list()).find(item => item.name === 'ArcoVerde')!
    let state = await api.tags()
    for (const path of ['Estudos/Direito Civil', 'Revisão'])
      state = await api.updateTags(state.revision, { type: 'create', path, pageId: other.id })
    await api.setPreferences({ showLinkCounts: false })
    return other.id
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.click()
  await editor.press('Control+End')
  await editor.press('Enter')
  return { editor, panel: page.getByRole('group', { name: 'Sugestões de links' }),
    href: 'folio-local://note/' + target }
}

test('a escrita combina nome e tags e mantém títulos, foco, Esc e Enter', async ({ page }) => {
  const { editor, panel, href } = await prepare(page)
  const destination = panel.getByRole('button', { name: 'Nota · Projetos › ArcoVerde' })
  await page.keyboard.type('[[#revisao')
  await expect(panel.getByRole('status')).toContainText('Título ·')
  await expect(destination).toContainText('Revisão')
  const names = panel.getByRole('checkbox', { name: 'Nome', exact: true })
  await names.uncheck()
  await expect(editor).toBeFocused()
  await expect(panel.getByRole('status')).toContainText('Nota · Projetos › ArcoVerde')
  await expect(panel.getByRole('button', { name: /^Título ·/ })).toHaveCount(0)
  await names.check()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(editor).toContainText('[[#revisao')
  await editor.press('Enter')
  await page.keyboard.type('[[arcov #"estudos/direito civil" #revi')
  await expect(destination).toContainText('Estudos/Direito Civil')
  await page.keyboard.press('Enter')
  await expect(editor.getByRole('link', { name: 'ArcoVerde' })).toHaveAttribute('href', href)
  await expect(editor).toBeFocused()
})

test('prosa e colchetes fechados permitem selecionar uma nota por tag sem reservar um destino', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({ linkSuggestionsProse: true }))
  const { editor, panel, href } = await prepare(page)
  await page.keyboard.type('revisao')
  await expect(panel.getByRole('status')).toBeEmpty()
  await page.keyboard.press('ArrowDown')
  await expect(panel.getByRole('status')).toContainText('Nota · Projetos › ArcoVerde')
  await page.keyboard.press('Enter')
  await expect(editor.getByRole('link', { name: 'ArcoVerde' })).toHaveAttribute('href', href)
  await editor.press('Enter')
  await page.keyboard.type('[[revisao]]')
  await expect(panel).toContainText('Escolha o destino do link.')
  await panel.getByRole('button', { name: 'Nota · Projetos › ArcoVerde' }).click()
  await expect(editor.getByRole('link', { name: 'ArcoVerde' })).toHaveCount(2)
  await expect(editor).not.toContainText('[[revisao]]')
  expect(await page.evaluate(async () => (await window.desktop.preferences()).pendingNoteLinks)).toEqual({})
})

test('o menu da nota e Ctrl+K oferecem os mesmos filtros no seletor de links', async ({ page }) => {
  const { editor, href } = await prepare(page)
  const dialog = page.getByRole('dialog', { name: 'Inserir link' })
  const search = dialog.getByRole('searchbox', { name: 'Pesquisar na biblioteca' })
  const target = dialog.getByRole('button', { name: 'Nota · Projetos › ArcoVerde' })
  await editor.press('Control+k')
  await search.fill('revisao')
  await expect(target).toBeVisible()
  const tags = dialog.getByRole('checkbox', { name: 'Tags', exact: true })
  await tags.uncheck()
  await expect(target).toHaveCount(0)
  await tags.check()
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await editor.getByText('Escreva aqui.').click({ button: 'right' })
  await page.getByRole('button', { name: /^Inserir link…/ }).click()
  await search.fill('arcov #"direito civil"')
  await expect(target).toBeVisible()
  await dialog.getByRole('checkbox', { name: 'Nome', exact: true }).uncheck()
  await expect(search).toHaveValue('arcov #"direito civil"')
  await expect(target).toBeVisible()
  await search.fill('direito civil')
  await target.click()
  await dialog.getByRole('button', { name: 'Inserir', exact: true }).click()
  await expect(editor.getByRole('link', { name: 'ArcoVerde' })).toHaveAttribute('href', href)
})
