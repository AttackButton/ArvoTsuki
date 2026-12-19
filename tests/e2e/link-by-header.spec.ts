import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

async function prepare(page: Page) {
  const data = await page.evaluate(async () => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    const books = await api.create('notebook', null, 'Livros')
    const first = await api.create('page', books.id, 'Memórias póstumas')
    const second = await api.create('page', books.id, 'O Alienista')
    const third = await api.create('page', books.id, 'Memórias de um sargento')
    const markdown = '[Leitura](arvotsuki://note/7c312cd5-f70c-43fe-92b1-96df2c4a4dad)\n\nRegistros.'
    await api.savePage(source, markdown, (await api.readPage(source)).revision)
    let tags = await api.tags()
    for (const item of [first, third]) {
      tags = await api.updateTags(tags.revision, { type: 'create', pageId: item.id, path: 'Romance' })
    }
    let headers = await api.headers()
    for (const item of [first, second, third]) {
      headers = await api.updateHeaders(headers.revision, {
        type: 'page', pageId: item.id, layout: { hidden: item === first, fields: [
          { kind: 'name' }, { kind: 'text', name: 'Autor', value: item === third ? 'Manuel Antônio de Almeida' : 'Machado de Assis' },
          { kind: 'number', name: 'Ano de publicação', value: item === first ? '1881' : item === second ? '1882' : '1854' },
        ] },
      })
    }
    await api.setPreferences({ showLinkCounts: false })
    return { source, first: 'folio-local://note/' + first.id, second: 'folio-local://note/' + second.id }
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.press('Control+End')
  await editor.press('Enter')
  const panel = page.getByRole('group', { name: 'Sugestões de links' })
  return { ...data, editor, panel }
}

test('a escrita cruza nome, propriedade e tag, inclusive quando as propriedades estão ocultas', async ({ page }) => {
  const { editor, panel, first } = await prepare(page)
  await page.keyboard.type('[[memorias @autor: Machado de Assis #romance')
  const rows = panel.getByRole('button', { name: /^Nota ·/ })
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Autor · Machado de Assis')
  await expect(rows).toContainText('Romance')
  await expect(panel.getByRole('button', { name: 'Inserir link pendente' })).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(editor.getByRole('link', { name: 'Memórias póstumas' })).toHaveAttribute('href', first)
  await expect(editor).toBeFocused()
})

test('os colchetes fechados deixam escolher o destino por propriedade sem reservar um link pendente', async ({ page }) => {
  const { editor, panel, second } = await prepare(page)
  await page.keyboard.type('[[Autor: Machado]]')
  await expect(panel.getByRole('button', { name: /^Nota ·/ })).toHaveCount(2)
  await panel.getByRole('button', { name: 'Nota · Livros › O Alienista' }).click()
  await expect(editor.getByRole('link', { name: 'O Alienista' })).toHaveAttribute('href', second)
  expect(await page.evaluate(async () => (await window.desktop.preferences()).pendingNoteLinks)).toEqual({})
})

test('o seletor de campos devolve o foco ao editor e Ctrl+K insere os destinos marcados em ordem', async ({ page }) => {
  const { editor, panel, first, second } = await prepare(page)
  await page.keyboard.type('[[')
  await panel.getByRole('checkbox', { name: 'Cabeçalho', exact: true }).check()
  const field = panel.getByRole('combobox', { name: 'Campo do cabeçalho' })
  await field.selectOption({ label: 'Ano de publicação' })
  await expect(editor).toBeFocused()
  await page.keyboard.type('1882')
  await expect(panel.getByRole('button', { name: /^Nota ·/ })).toHaveCount(1)
  await expect(panel.getByRole('button', { name: /O Alienista/ })).toContainText('Ano de publicação · 1882')
  await page.keyboard.press('Escape')
  await editor.press('Enter')
  await editor.press('Control+k')
  const dialog = page.getByRole('dialog', { name: 'Inserir link' })
  await dialog.getByRole('combobox', { name: 'Campo do cabeçalho' }).selectOption({ label: 'Autor' })
  await dialog.getByRole('checkbox', { name: 'Nome', exact: true }).uncheck()
  await dialog.getByRole('checkbox', { name: 'Tags', exact: true }).uncheck()
  await dialog.getByRole('searchbox').fill('machado')
  await dialog.getByRole('checkbox', { name: 'Marcar Livros › O Alienista' }).check()
  await dialog.getByRole('checkbox', { name: 'Marcar Livros › Memórias póstumas' }).check()
  await dialog.getByRole('button', { name: 'Inserir links selecionados' }).click()
  const links = editor.locator('p').last().getByRole('link')
  await expect(links).toHaveCount(2)
  await expect(links.first()).toHaveAttribute('href', second)
  await expect(links.last()).toHaveAttribute('href', first)
})

test('a recuperação pelo menu filtra por caminho e propriedade, preservando o rótulo', async ({ page }) => {
  const { editor, source, second } = await prepare(page)
  const link = editor.getByRole('link', { name: 'Leitura' })
  await expect(link.locator('[data-link-state=unavailable]')).toBeVisible()
  await link.click({ button: 'right' })
  await page.getByRole('button', { name: 'Vincular a outra nota…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Vincular a outra nota' })
  await dialog.getByRole('searchbox').fill('livros @ano de publicacao: 1882')
  const row = dialog.getByRole('button', { name: /^Nota ·/ })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Ano de publicação · 1882')
  await row.click()
  await dialog.getByRole('button', { name: 'Vincular', exact: true }).click()
  await expect(page.getByRole('tab', { selected: true })).toHaveText('O Alienista')
  const saved = await page.evaluate(id => window.desktop.readPage(id), source)
  expect(saved.markdown).toContain('[Leitura](' + second + ')')
})
