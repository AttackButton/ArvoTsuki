import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

async function prepare(page: Page) {
  await page.evaluate(async () => {
    const api = window.desktop
    const book = await api.create('notebook', null, 'Oficina')
    let headers = await api.headers()
    for (const [title, author] of [['Aula', 'José Ávila'], ['Oficina', 'José Souza'], ['Esboço', '']]) {
      const item = await api.create('page', book.id, 'Resumo de ' + title, 'Protocolo de cadastro da turma ' + title)
      headers = await api.updateHeaders(headers.revision, { type: 'page', pageId: item.id,
        layout: { hidden: title === 'Aula', fields: [
          { kind: 'name' },
          { kind: 'text', name: 'Responsável', value: author },
          { kind: 'checkbox', name: 'Revisado', value: String(title === 'Oficina') },
        ] } })
      if (title === 'Oficina') {
        const state = await api.tags()
        await api.updateTags(state.revision, { type: 'create', path: 'Conferir', pageId: item.id })
      }
    }
    await api.create('page', book.id, 'Resumo de projeto', 'Protocolo de cadastro do projeto')
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.press('Control+Shift+f')
  const search = page.getByRole('search', { name: 'Busca', exact: true })
  await search.getByRole('button', { name: 'Filtros', exact: true }).click()
  return {
    search, editor,
    text: search.getByRole('textbox', { name: 'Pesquisar', exact: true }),
    field: search.getByRole('combobox', { name: 'Buscar em', exact: true }),
    property: search.getByRole('combobox', { name: 'Campo do cabeçalho', exact: true }),
    value: search.getByRole('searchbox', { name: 'Valor do cabeçalho', exact: true }),
    results: search.getByRole('list', { name: 'Resultados da busca' }).getByRole('button'),
  }
}

test('a busca pelo cabeçalho reconhece campos novos, valores vazios e propriedades ocultas', async ({ page }) => {
  const { editor, text, field, property, results } = await prepare(page)
  await field.selectOption({ label: 'Cabeçalho' })
  await text.fill('RESPONSAVEL')
  await expect(results).toHaveCount(3)
  await expect(results.filter({ hasText: 'Resumo de Esboço' })).toContainText('Responsável · Sem valor')
  await text.fill('jose avila')
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('Responsável · José Ávila')
  await results.click()
  await expect(editor).toHaveText('Protocolo de cadastro da turma Aula')
  await expect(text).toHaveValue('jose avila')
  await property.selectOption({ label: 'Revisado' })
  await text.fill('sim')
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('Resumo de Oficina')
  await expect(results).toContainText('Revisado · Sim')
  await property.selectOption({ label: 'Caminho da nota' })
  await text.fill('oficina')
  await expect(results).toHaveCount(4)
  await property.selectOption({ label: 'Tags da nota' })
  await text.fill('conferir')
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('Tags da nota · Conferir')
})

test('combina campo, nome, conteúdo e tag e mantém a restrição ao abrir Localizar e aplicar', async ({ page }) => {
  const { search, text, field, property, value, results } = await prepare(page)
  await field.selectOption({ label: 'Nome' })
  await text.fill('Resumo de')
  await expect(results).toHaveCount(4)
  await property.selectOption({ label: 'Responsável' })
  await expect(results).toHaveCount(3)
  await value.fill('jose')
  await expect(results).toHaveCount(2)
  await search.getByText('Filtrar por tags', { exact: true }).click()
  const tag = search.getByRole('checkbox', { name: 'Conferir', exact: true })
  await tag.check()
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('Resumo de Oficina')
  await tag.uncheck()
  await field.selectOption({ label: 'Conteúdo' })
  await text.fill('Protocolo de cadastro')
  await expect(results).toHaveCount(2)
  await expect(results.first()).toContainText('Protocolo de cadastro')
  await search.getByRole('button', { name: 'Localizar e aplicar' }).click()
  const panel = page.getByRole('region', { name: 'Localizar e aplicar' })
  await expect(panel.getByRole('textbox', { name: 'Localizar 1', exact: true })).toHaveValue('Protocolo de cadastro')
  await panel.getByRole('textbox', { name: 'Substituir por 1', exact: true }).fill('Ficha de cadastro')
  const generate = panel.getByRole('button', { name: 'Gerar prévia' })
  const preview = panel.getByRole('region', { name: 'Prévia das alterações' })
  await generate.click()
  await expect(preview).toContainText('2 ocorrências em 2 notas')
  await panel.getByRole('button', { name: 'Remover filtro de cabeçalho' }).click()
  await expect(preview).toHaveCount(0)
  await generate.click()
  await expect(preview).toContainText('4 ocorrências em 4 notas')
})
