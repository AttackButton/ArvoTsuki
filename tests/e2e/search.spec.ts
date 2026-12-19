import type { Page } from '@playwright/test'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from './studyFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
function searchControls(page: Page) {
  const bar = page.getByRole('search')
  const list = bar.getByRole('list', { name: 'Resultados da busca' })
  return {
    bar, list,
    query: bar.getByRole('textbox', { name: 'Pesquisar', exact: true }),
    scope: bar.getByRole('combobox', { name: 'Onde buscar' }),
    field: bar.getByRole('combobox', { name: 'Buscar em' }),
    period: bar.getByRole('combobox', { name: 'Data de criação' }),
    results: list.getByRole('button'),
    pick: (path: string) => bar.getByRole('checkbox', { name: path, exact: true }),
  }
}

test('Ctrl+F navega pelas ocorrências que atravessam marcas de texto e mostra qual está selecionada', async ({ page }) => {
  await page.evaluate(async () => {
    const id = (await window.desktop.preferences()).lastPageId!
    const snapshot = await window.desktop.readPage(id)
    await window.desktop.savePage(id, 'Primeira: in**for**mação.\n\nSegunda: INFORMAÇÃO.', snapshot.revision)
  })
  await page.reload()
  const { query, bar, scope } = searchControls(page)
  await editor(page).press('Control+f')
  await expect(query).toBeFocused()
  await expect(scope).toHaveValue('page')
  await query.fill('informacao')
  await expect(bar).toContainText('1 de 2')
  await query.press('Shift+Enter')
  await expect(bar).toContainText('2 de 2')
  await query.press('Enter')
  await expect(bar).toContainText('1 de 2')
  await query.press('Escape')
  await expect(bar).toHaveCount(0)
  await expect(editor(page)).toBeFocused()
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('informação')
})

test('Ctrl+Shift+F mantém a lista e a nota visíveis enquanto a frase é digitada', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const folder = (await api.list()).find(node => node.name === 'Projetos')!
    await api.create('page', folder.id, 'Referência', 'Para comparar, olha a imagem acima.')
  })
  await page.reload()
  const { bar, query, scope, list, results } = searchControls(page)
  await editor(page).press('Control+Shift+f')
  await expect(scope).toHaveValue('library')
  await expect(query).toBeFocused()
  await page.keyboard.type('olh')
  const highlight = results.locator('mark')
  await expect(highlight).toHaveText('olh')
  await expect(query).toBeFocused()
  await expect(results).toContainText('Referência')
  const original = await list.evaluateHandle(list => ({ list, item: list.firstElementChild }))
  for (const [suffix, term] of [['a', 'olha'], [' a imagem acima', 'olha a imagem acima']]) {
    await page.keyboard.type(suffix)
    await expect(query).toHaveValue(term)
    await expect(highlight).toHaveText(term)
    await expect(query).toBeFocused()
    await expect(results).toBeVisible()
    expect(await list.evaluate((list, before) =>
      list === before.list && list.firstElementChild === before.item, original)).toBe(true)
  }
  await original.dispose()
  await page.keyboard.type('xyz')
  await expect(bar.getByRole('status').filter({ hasText: 'Sem resultados' })).toBeVisible()
  await expect(results).toHaveCount(0)
  await expect(query).toBeFocused()
})

test('a busca distingue a pasta, o caderno e a biblioteca e abre a nota escolhida entre homônimas', async ({ page }) => {
  const projectNote = await page.evaluate(async () => {
    const api = window.desktop
    const items = await api.list()
    const folder = items.find(node => node.name === 'Constitucional')!.id
    const projects = items.find(node => node.name === 'Projetos')!.id
    const child = await api.create('notebook', folder, 'Princípios')
    await api.create('page', folder, 'Revisão', 'Há um re**gis**tro direto.')
    await api.create('page', folder, 'Registro das aulas', 'Pauta de hoje.')
    await api.create('page', child.id, 'Detalhes', 'Registro interno do subcaderno.')
    await api.create('page', items.find(node => node.name === 'Informática')!.id, 'Inventário', 'Registro de equipamentos.')
    const other = await api.create('page', projects, 'Revisão', 'Registro do outro caderno.')
    const deleted = await api.create('page', projects, 'Registro excluído', 'Registro descartado.')
    await api.removeMany([deleted.id], true)
    return other.id
  })
  await page.reload()
  const { query, scope, field, list, pick, results } = searchControls(page)
  await editor(page).press('Control+f')
  await scope.selectOption('folder')
  await query.fill('registro')
  await expect(results).toHaveCount(2)
  await expect(list).toContainText('Registro das aulas')
  await expect(list).toContainText('Revisão')
  await scope.selectOption('notebook')
  await expect(results).toHaveCount(4)
  await expect(list).toContainText('Detalhes')
  await expect(list).toContainText('Inventário')
  await scope.selectOption('library')
  await expect(results).toHaveCount(5)
  await expect(list).not.toContainText('Registro excluído')
  await page.getByRole('search').getByRole('button', { name: 'Filtros', exact: true }).click()
  await field.selectOption('name')
  await expect(results).toHaveCount(1)
  await expect(list).toContainText('Registro das aulas')
  await field.selectOption('content')
  await expect(results).toHaveCount(4)
  await expect(list).not.toContainText('Registro das aulas')
  await expect(results.filter({ hasText: 'Revisão' })).toHaveCount(2)
  await scope.selectOption('custom')
  await pick('/Estudos/Direito/Constitucional/Princípios').check()
  await pick('/Projetos/Revisão').check()
  await expect(results).toHaveCount(2)
  await expect(list).toContainText('Registro interno do subcaderno')
  const other = results.filter({ hasText: 'Projetos' })
  await expect(other).toContainText('Revisão')
  await other.click()
  await expect(page.getByRole('tab', { name: 'Revisão', exact: true, selected: true })).toBeVisible()
  await expect(editor(page)).toHaveText('Registro do outro caderno.')
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('Registro')
  await expect.poll(() => page.evaluate(async () => (await window.desktop.preferences()).lastPageId)).toBe(projectNote)
  await expect(scope).toHaveValue('custom')
  await expect(query).toHaveValue('registro')
  await expect(results).toHaveCount(2)
  await editor(page).press('Control+f')
  await expect(query).toBeFocused()
  await expect(scope).toHaveValue('page')
  await query.press('Control+Shift+f')
  await expect(scope).toHaveValue('library')
})

test('Ctrl+Shift+F centraliza o trecho ao abrir outra nota por clique e ao usar Enter na nota ativa', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const folder = (await api.list()).find(node => node.name === 'Projetos')!
    const lines = Array.from({ length: 50 }, (_, i) => 'Parágrafo ' + i)
    const body = ['Prólogo', ...lines, 'O farol da praia.', ...lines, 'Subida ao mirante.', ...lines, 'Epílogo']
    await api.create('page', folder.id, 'Diário de viagem', body.join('\n\n'))
    await api.setPreferences({ pageZoom: 120 })
  })
  await page.reload()
  const { query, results } = searchControls(page)
  const find = async (term: string, click = false) => {
    await editor(page).press('Control+Shift+f')
    await query.fill(term)
    await expect(results.locator('mark')).toHaveText(term)
    if (click) await results.click()
    else await query.press('Enter')
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(term)
  }
  const distanceInLines = () => editor(page).evaluate(el => {
    const area = el.closest('.paper-scroll')!.getBoundingClientRect()
    const text = getSelection()!.getRangeAt(0).getBoundingClientRect()
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight) * el.currentCSSZoom
    return Math.abs(text.top + text.height / 2 - (area.top + area.height / 2)) / lineHeight
  })
  await find('mirante', true)
  await expect(page.getByRole('tab', { name: 'Diário de viagem', exact: true, selected: true })).toBeVisible()
  await expect.poll(distanceInLines).toBeLessThanOrEqual(1)
  await find('farol')
  await expect.poll(distanceInLines).toBeLessThanOrEqual(1)
  const area = page.locator('.paper-scroll')
  await find('Prólogo')
  await expect.poll(() => area.evaluate(el => el.scrollTop)).toBeLessThanOrEqual(1)
  await find('Epílogo')
  await expect.poll(() => area.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1)
})

test('busca e formatação alcançam as abas restauradas, inclusive as ainda não visitadas', async ({ page }) => {
  const ids = await page.evaluate(async () => {
    const api = window.desktop
    const notebook = await api.create('notebook', null, 'Relatórios')
    const current = await api.create('page', notebook.id, 'Relatório ativo', 'texto comum')
    const closed = await api.create('page', notebook.id, 'Relatório fechado', 'texto comum')
    const other = await api.create('page', notebook.id, 'Outra aba', 'texto comum')
    await api.setPreferences({ openPageIds: [other.id, current.id], lastPageId: current.id })
    return [other.id, current.id, closed.id]
  })
  await page.reload()
  await editor(page).press('Control+f')
  const { query, scope, results } = searchControls(page)
  await scope.selectOption({ label: 'Abas abertas' })
  await query.fill('texto comum')
  await expect(results).toHaveCount(2)
  await expect(results.nth(0)).toContainText('Outra aba')
  await expect(results.nth(1)).toContainText('Relatório ativo')
  await query.press('Escape')
  await page.getByRole('button', { name: 'Maiúsculas e minúsculas', exact: true }).click()
  await page.getByRole('button', { name: 'Todas em maiúsculas', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Todas em maiúsculas' })
  await dialog.getByLabel('Aplicar em').selectOption({ label: 'Abas abertas' })
  await expect(dialog.getByRole('status')).toHaveText('2 notas no alcance')
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect.poll(() => page.evaluate(async ids => Promise.all(
    ids.map(async id => (await window.desktop.readPage(id)).markdown.trim())), ids))
    .toEqual(['TEXTO COMUM', 'TEXTO COMUM', 'texto comum'])
})

test('a data de criação filtra sem palavra, com dias estritos e as duas pontas do intervalo incluídas', async ({ page, dataDir }) => {
  const ids = await page.evaluate(async () => {
    const api = window.desktop
    const notebook = await api.create('notebook', null, 'Cronologia')
    const notes = []
    for (const name of ['Véspera', 'Primeiro dia', 'Último dia', 'Dia seguinte'])
      notes.push((await api.create('page', notebook.id, name)).id)
    return notes
  })
  // Use local midnight and the final millisecond of the day, including when UTC falls on a different date.
  const days = [new Date(2024, 6, 19, 23, 59, 59, 999), new Date(2024, 6, 20),
    new Date(2024, 6, 21, 23, 59, 59, 999), new Date(2024, 6, 22)]
  const db = new DatabaseSync(join(dataDir, 'library.sqlite'))
  try {
    const stamp = db.prepare('UPDATE items SET createdAt=? WHERE id=?')
    ids.forEach((id, index) => stamp.run(days[index].toISOString(), id))
  } finally {
    db.close()
  }
  await page.reload()
  await editor(page).press('Control+Shift+f')
  const { bar, query, scope, pick, period, list, results } = searchControls(page)
  await expect(scope).toHaveValue('library')
  await scope.selectOption('custom')
  await pick('/Cronologia').check()
  await expect(query).toHaveValue('')
  await bar.getByRole('button', { name: 'Filtros', exact: true }).click()
  await period.selectOption('before')
  await bar.getByLabel('Antes de', { exact: true }).fill('2024-07-20')
  await expect(results).toHaveCount(1)
  await expect(list).toContainText('Véspera')
  await period.selectOption('after')
  await bar.getByLabel('Depois de', { exact: true }).fill('2024-07-21')
  await expect(results).toHaveCount(1)
  await expect(list).toContainText('Dia seguinte')
  await period.selectOption('between')
  await bar.getByLabel('Data inicial').fill('2024-07-20')
  await bar.getByLabel('Data final').fill('2024-07-21')
  await expect(results).toHaveCount(2)
  await expect(list).toContainText('Primeiro dia')
  await expect(list).toContainText('Último dia')
})

test('encontra o texto ainda pendente da página ativa e informa quando um arquivo da biblioteca está indisponível', async ({ page, dataDir }) => {
  const { active, missing } = await page.evaluate(async () => {
    const api = window.desktop
    const folder = (await api.list()).find(node => node.name === 'Projetos')!
    const note = await api.create('page', folder.id, 'Arquivo indisponível', 'Inédito.')
    return { active: (await api.preferences()).lastPageId!, missing: note.id }
  })
  const activeFile = join(dataDir, 'pages', active + '.md')
  const missingFile = join(dataDir, 'pages', missing + '.md')
  const original = await readFile(activeFile)
  const external = '# Edição no disco\n'
  await rename(missingFile, missingFile + '.backup')
  try {
    await writeFile(activeFile, external)
    await editor(page).fill('Inédito no rascunho.')
    await editor(page).press('Control+Shift+f')
    const { bar, query, results } = searchControls(page)
    await query.fill('inedito')
    await expect(results).toHaveCount(1)
    await expect(results.first()).toContainText('Artigo 5º')
    await expect(results.first()).toContainText('Inédito no rascunho')
    await expect(bar.getByRole('status').filter({ hasText: '1 nota não pôde ser lida.' })).toBeVisible()
    expect(await readFile(activeFile, 'utf8')).toBe(external)
  } finally {
    await writeFile(activeFile, original)
    await rename(missingFile + '.backup', missingFile)
  }
  await editor(page).press('Control+s')
  await expect.poll(() => readFile(activeFile, 'utf8')).toContain('Inédito no rascunho')
})

test('com todas as abas fechadas é possível encontrar e abrir uma página da biblioteca', async ({ page }) => {
  await page.getByRole('button', { name: /Fechar aba .*Artigo 5º/ }).click()
  await expect(page.getByRole('tab')).toHaveCount(0)
  await page.keyboard.press('Control+f')
  const { query, scope, results } = searchControls(page)
  await expect(query).toBeFocused()
  await expect(scope).toHaveValue('library')
  await query.fill('espaço de anotações')
  await expect(results).toHaveCount(1)
  await results.first().press('Enter')
  await expect(page.getByRole('tab', { name: 'ArcoVerde', exact: true, selected: true })).toBeVisible()
  await expect(editor(page)).toContainText('Ideias para o meu espaço de anotações')
})
