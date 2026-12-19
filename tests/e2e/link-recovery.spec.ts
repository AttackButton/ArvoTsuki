import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const link = (page: Page, name: string) => editor(page).getByRole('link', { name, exact: true })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const selected = (page: Page) => page.getByRole('tab', { selected: true })
const read = (page: Page, id: string) => page.evaluate(id => window.desktop.readPage(id), id)

test('o link de uma nota excluída com o caderno localiza o grupo na Lixeira e restaura o destino pelo UUID', async ({ page }) => {
  const data = await page.evaluate(async () => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    const group = await api.create('notebook', null, 'Matemática')
    const sub = await api.create('notebook', group.id, 'Geometria')
    const target = await api.create('page', sub.id, 'Exercícios', 'Conteúdo original')
    const sibling = await api.create('page', group.id, 'Respostas')
    const href = 'arvotsuki://note/' + target.id
    await api.savePage(source, '[Problemas](' + href + ')', (await api.readPage(source)).revision)
    await api.removeMany([group.id], true)
    const newer = await Promise.all(Array.from({ length: 14 }, (_, i) => api.create('notebook', null, 'Caderno ' + i)))
    await api.removeMany(newer.map(item => item.id), true)
    await api.create('page', null, target.name, 'Outra nota com o mesmo nome')
    return { source, group, target, sibling, href, before: await api.readPage(source) }
  })
  await page.reload()
  const reference = link(page, 'Problemas')
  await reference.click({ modifiers: ['Control'] })
  const recovery = dialog(page, 'Nota encontrada na Lixeira')
  await expect(recovery).toContainText('Exercícios')
  await expect(recovery).toContainText('Matemática')
  await expect(recovery).toContainText(/caderno/i)
  await expect(recovery.getByRole('button', { name: /Criar/ })).toHaveCount(0)
  await recovery.getByRole('button', { name: 'Ver na Lixeira' }).click()
  const trash = dialog(page, 'Lixeira')
  const entry = trash.getByRole('listitem', { name: 'Matemática', exact: true })
  await expect(entry).toBeFocused()
  await expect(entry).toBeInViewport()
  await expect(entry).toHaveClass(/trash-focus/)
  await trash.getByRole('button', { name: 'Fechar', exact: true }).click()

  await reference.click({ button: 'right' })
  await expect(page.getByRole('button', { name: 'Restaurar e abrir' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ver na Lixeira' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Criar e vincular nova nota…' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await reference.click({ modifiers: ['Control'] })
  await recovery.getByRole('button', { name: 'Restaurar e abrir' }).click()
  await expect(selected(page)).toHaveText('Exercícios')
  await expect(editor(page)).toHaveText('Conteúdo original')
  const items = await page.evaluate(() => window.desktop.list())
  expect(items).toContainEqual(data.target)
  expect(items).toContainEqual(data.sibling)
  expect(items.some(item => item.id === data.group.id)).toBe(true)
  expect(await read(page, data.source)).toEqual(data.before)
  await page.getByRole('button', { name: 'Voltar à nota de origem', exact: true }).click()
  await expect(reference).toHaveAttribute('href', data.href)
  await expect(reference.locator('[data-link-state]')).toHaveCount(0)
})

async function prepareMissing(page: Page) {
  const data = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const items = await api.list()
    const source = items.find(item => item.id === id)!
    const existing = items.find(item => item.name === 'ArcoVerde')!
    const removed = await api.create('page', null, 'Destino excluído')
    const href = 'arvotsuki://note/' + removed.id
    const markdown = '[Referência](' + href + ') e [Resumo](' + href + ').'
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    const other = await api.create('page', source.parentId, 'Outra origem', '[Outra referência](' + href + ')')
    await api.removeMany([removed.id], true)
    await api.purgeTrash(removed.id)
    await api.setPreferences({ linkNoteFolder: 'after', showLinkCounts: false })
    return { source, other, existing, href, before: await api.readPage(other.id) }
  })
  await page.reload()
  await expect(link(page, 'Resumo').locator('[data-link-state=unavailable]')).toBeVisible()
  return data
}

test('criar e vincular sugere o rótulo e, por padrão, troca apenas a ocorrência clicada', async ({ page }) => {
  const { source, other, href, before } = await prepareMissing(page)
  await link(page, 'Resumo').click({ modifiers: ['Control'] })
  const recovery = dialog(page, 'Nota de destino indisponível')
  await expect(recovery.getByRole('button', { name: 'Vincular a uma nota existente…' })).toBeVisible()
  await recovery.getByRole('button', { name: 'Criar nova nota…' }).click()
  const create = dialog(page, 'Criar e vincular nova nota')
  const name = create.getByLabel('Nome da nota')
  await expect(name).toHaveValue('Resumo')
  await name.fill('Resumo novo')
  const all = create.getByRole('checkbox', { name: /Atualizar também.*2/ })
  await expect(all).toBeVisible()
  await expect(all).not.toBeChecked()
  await create.getByRole('button', { name: 'Criar e vincular', exact: true }).click()
  await expect(selected(page)).toHaveText('Resumo novo')
  const created = (await page.evaluate(() => window.desktop.list())).find(item => item.name === 'Resumo novo')!
  expect(created).toMatchObject({ kind: 'page', parentId: source.parentId, position: source.position + 1 })
  const replacement = 'folio-local://note/' + created.id
  expect(replacement).not.toBe(href)
  expect((await read(page, source.id)).markdown.trim()).toBe('[Referência](' + href + ') e [Resumo](' + replacement + ').')
  expect(await read(page, other.id)).toEqual(before)
})

test('vincular em lote pelo menu troca os endereços e conserva os três rótulos em duas notas', async ({ page }) => {
  const { source, other, existing } = await prepareMissing(page)
  await link(page, 'Resumo').click({ button: 'right' })
  await expect(page.getByRole('button', { name: 'Criar e vincular nova nota…' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Restaurar e abrir' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Vincular a outra nota…' }).click()
  const picker = dialog(page, 'Vincular a outra nota')
  await picker.getByRole('searchbox').fill('ArcoVerde')
  await picker.getByRole('button', { name: /Nota · Projetos.*ArcoVerde/ }).click()
  const all = picker.getByRole('checkbox', { name: /Atualizar também.*2/ })
  await expect(all).toBeVisible()
  await expect(all).not.toBeChecked()
  await all.check()
  await picker.getByRole('button', { name: 'Vincular', exact: true }).click()
  await expect(selected(page)).toHaveText('ArcoVerde')
  const href = 'folio-local://note/' + existing.id
  expect((await read(page, source.id)).markdown.trim()).toBe('[Referência](' + href + ') e [Resumo](' + href + ').')
  expect((await read(page, other.id)).markdown.trim()).toBe('[Outra referência](' + href + ')')
})

test('atualizar o nome do link preserva os outros rótulos e permite desfazer', async ({ page }) => {
  const href = await page.evaluate(async () => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    const target = await api.create('page', null, 'Aula antiga')
    const href = 'arvotsuki://note/' + target.id
    const markdown = '[Aula antiga](' + href + ') e [Meu alias](' + href + ').'
    await api.savePage(source, markdown, (await api.readPage(source)).revision)
    await api.rename(target.id, 'Aula revisada')
    return href
  })
  await page.reload()
  const update = page.getByRole('button', { name: /^Atualizar nome do link/ })
  await link(page, 'Aula antiga').click({ button: 'right' })
  await update.click()
  await expect(link(page, 'Aula revisada')).toHaveAttribute('href', href)
  await expect(link(page, 'Meu alias')).toHaveAttribute('href', href)
  await link(page, 'Aula revisada').click({ button: 'right' })
  await expect(page.getByRole('button', { name: 'Editar alias…' })).toBeVisible()
  await expect(update).toHaveCount(0)
  await page.keyboard.press('Escape')
  await link(page, 'Meu alias').click({ button: 'right' })
  await expect(update).toHaveAttribute('title', /Aula revisada/)
  await page.keyboard.press('Escape')
  await editor(page).press('Control+z')
  await expect(link(page, 'Aula antiga')).toHaveAttribute('href', href)
  await expect(link(page, 'Meu alias')).toHaveAttribute('href', href)
})

test('atualiza uma ocorrência antiga sem histórico de renomeação pelo UUID e persiste após reabrir', async ({ page }) => {
  const { source, href } = await page.evaluate(async () => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    const target = await api.create('page', null, 'Aula prática 123')
    await api.create('page', null, 'Aula prática')
    const href = 'arvotsuki://note/' + target.id
    const text = '[Aula prática](' + href + ')'
    await api.savePage(source, text + ' e ' + text + '.', (await api.readPage(source)).revision)
    return { source, href }
  })
  await page.reload()
  await link(page, 'Aula prática').last().click({ button: 'right' })
  const update = page.getByRole('button', { name: 'Atualizar nome do link', exact: true })
  await expect(update).toHaveAttribute('title', /Aula prática 123/)
  await update.click()
  await expect(link(page, 'Aula prática 123')).toHaveAttribute('href', href)
  await editor(page).press('Control+s')
  await expect.poll(async () => (await read(page, source)).markdown.trim()).toBe(
    '[Aula prática](' + href + ') e [Aula prática 123](' + href + ').')
  await page.reload()
  await expect(link(page, 'Aula prática')).toHaveAttribute('href', href)
  await expect(link(page, 'Aula prática 123')).toHaveAttribute('href', href)
})

test('o menu de teclado mantém o foco e copiar um link excluído preserva o UUID', async ({ page, app }) => {
  const { href } = await prepareMissing(page)
  await link(page, 'Resumo').click()
  await editor(page).press('Shift+F10')
  await expect(page.getByRole('button', { name: 'Vincular a outra nota…' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Recuperar link…' })).toBeFocused()
  await page.keyboard.press('Enter')
  const prompt = dialog(page, 'Nota de destino indisponível')
  await prompt.getByRole('button', { name: 'Cancelar' }).click()
  await link(page, 'Resumo').click({ button: 'right' })
  await page.getByRole('button', { name: 'Copiar link', exact: true }).click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(href)
})
