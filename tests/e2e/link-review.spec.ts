import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

const body = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const read = (page: Page, id: string) => page.evaluate(id => window.desktop.readPage(id), id)
async function review(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Revisar links…' }).click()
  return page.getByRole('dialog', { name: 'Revisar links' })
}

test('seleção de nomes por ocorrência e cadernos preserva alias, endereços e origens não escolhidas', async ({ page }) => {
  const data = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const projects = (await api.list()).find(item => item.name === 'Projetos')!
    const dest = await api.create('page', null, 'Título atual')
    const href = 'arvotsuki://note/' + dest.id
    const first = '[Antigo](' + href + ')'
    const a = await api.create('page', projects.id, 'Fonte A', 'Um ' + first + ' e outro ' + first + '.')
    const b = await api.create('page', null, 'Fonte B', first)
    const pending = await api.reserveNoteLink('Para criar')
    const md = first + ' e [Alias pessoal](' + href + ') e [Título atual](' + href + ').\n\n' +
      '[Futuro](arvotsuki://note/' + pending.id + ') e [Ausente](arvotsuki://note/' + crypto.randomUUID() + ')'
    await api.savePage(id, md, (await api.readPage(id)).revision)
    return { id, a: a.id, b: b.id, href, first, before: await api.readPage(b.id) }
  })
  await page.reload()
  const dialog = await review(page)
  const results = dialog.getByRole('list', { name: 'Ocorrências' })
  await expect(results.getByRole('checkbox')).toHaveCount(5)
  await expect(results.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Pendentes (1)' }).click()
  await expect(results).toContainText('Futuro')
  await dialog.getByRole('button', { name: 'Quebrados (1)' }).click()
  await expect(results).toContainText('Ausente')
  await dialog.getByRole('button', { name: 'Atualizar nomes (5)' }).click()
  await dialog.getByRole('combobox', { name: 'Onde procurar os links' }).selectOption('custom')
  await dialog.getByRole('checkbox', { name: '/Estudos', exact: true }).check()
  await dialog.getByRole('checkbox', { name: '/Projetos', exact: true }).check()
  await expect(results.getByRole('checkbox')).toHaveCount(4)
  await results.getByRole('checkbox', { name: /Artigo 5º.*Antigo/ }).check()
  await results.getByRole('checkbox', { name: /Fonte A.*2\/2/ }).check()
  await dialog.getByRole('button', { name: 'Conferir seleção' }).click()
  const confirm = page.getByRole('dialog', { name: 'Confirmar atualização dos nomes' })
  await expect(confirm.getByRole('listitem')).toHaveCount(2)
  await confirm.getByRole('button', { name: 'Atualizar nomes', exact: true }).click()
  await expect(dialog.getByText('2 nomes atualizados.')).toBeVisible()
  const updated = '[Título atual](' + data.href + ')'
  expect((await read(page, data.id)).markdown).toContain(updated + ' e [Alias pessoal](' + data.href + ') e ' + updated)
  expect((await read(page, data.a)).markdown.trim()).toBe('Um ' + data.first + ' e outro ' + updated + '.')
  expect(await read(page, data.b)).toEqual(data.before)
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).last().click()
  await expect(body(page).getByRole('link', { name: 'Título atual' })).toHaveCount(2)
  await body(page).press('Control+z')
  await expect(body(page).getByRole('link', { name: 'Antigo' })).toHaveAttribute('href', data.href)
})

test('excluir vínculo pendente ou quebrado conserva o texto e a formatação, com desfazer e persistência', async ({ page }) => {
  const data = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const pending = await api.reserveNoteLink('Revisão')
    const missing = await api.create('page', null, 'Título removido')
    const href = 'arvotsuki://note/' + pending.id
    const other = 'arvotsuki://note/' + missing.id
    const markdown = '[**Revisão**](' + href + ') e [Outra](' + href + ') e [Histórico](' + other + ').'
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    await api.removeMany([missing.id], true)
    return { id, href, other }
  })
  await page.reload()
  const editor = body(page)
  const link = (name: string) => editor.getByRole('link', { name, exact: true })
  for (const [name, type, href] of [['Revisão', 'pendente', data.href], ['Histórico', 'quebrado', data.other]]) {
    const action = page.getByRole('button', { name: 'Excluir link ' + type, exact: true })
    await link(name).click({ button: 'right' })
    await expect(action).toHaveClass(/danger/)
    await action.click()
    await expect(link(name)).toHaveCount(0)
    await expect(editor).toContainText('Revisão e Outra e Histórico.')
    await editor.press('Control+z')
    await expect(link(name)).toHaveAttribute('href', href)
    await link(name).click({ button: 'right' })
    await action.click()
    await expect(link(name)).toHaveCount(0)
  }
  await editor.press('Control+s')
  await expect.poll(async () => (await read(page, data.id)).markdown.trim()).toBe('**Revisão** e [Outra](' + data.href + ') e Histórico.')
  await page.reload()
  await expect(editor.locator('strong')).toHaveText('Revisão')
  await expect(link('Outra')).toHaveAttribute('href', data.href)
  await expect(editor.getByRole('link')).toHaveCount(1)
})

test('a revisão distingue âncoras removidas e preserva links válidos para títulos e tabelas', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const title = crypto.randomUUID(), table = crypto.randomUUID()
    const dest = await api.create('page', null, 'Destino',
      '<h2 data-heading-id="' + title + '">Título</h2>\n\n<table data-table-id="' + table + '"><tr><td>A</td></tr></table>')
    const url = 'arvotsuki://note/' + dest.id
    const md = '[Presente](' + url + '#heading-' + title + ') e [Tabela](' + url + '#table-' + table +
      ') e [Sumiu](' + url + '#heading-' + crypto.randomUUID() + ') e [Anterior](' + url + '#table-' + crypto.randomUUID() + ')'
    await api.savePage(id, md, (await api.readPage(id)).revision)
  })
  await page.reload()
  const panel = await review(page)
  await expect(panel.getByRole('button', { name: 'Atualizar nomes (0)' })).toBeVisible()
  await panel.getByRole('button', { name: 'Quebrados (2)' }).click()
  await expect(panel.getByText('Título ausente em Destino')).toBeVisible()
  await expect(panel.getByText('Tabela ausente em Destino')).toBeVisible()
  await panel.getByRole('button', { name: /Abrir citação.*Sumiu/ }).click()
  await body(page).getByRole('link', { name: 'Sumiu' }).click({ button: 'right' })
  await page.getByRole('button', { name: 'Excluir link quebrado' }).click()
  await expect(body(page).getByRole('link')).toHaveCount(3)
  await expect(body(page)).toContainText('Sumiu')
})
