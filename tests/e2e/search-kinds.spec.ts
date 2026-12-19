import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

function searchControls(page: Page) {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const bar = page.getByRole('search', { name: 'Busca', exact: true })
  const button = (name: string) => bar.getByRole('button', { name, exact: true })
  const check = (name: string) => bar.getByRole('checkbox', { name, exact: true })
  return {
    editor, bar, button, check,
    input: bar.getByRole('textbox', { name: 'Pesquisar', exact: true }),
    scope: bar.getByRole('combobox', { name: 'Onde buscar' }),
    results: bar.getByRole('list', { name: 'Resultados da busca' }).getByRole('button'),
  }
}

test('filtra vídeos e PDFs sem palavra, combina tags e abre o segundo YouTube sem reproduzir', async ({ page }) => {
  await page.route(/^https?:\/\//, route => route.abort('internetdisconnected'))
  await page.evaluate(async () => {
    const api = window.desktop
    const lesson = await api.create('page', null, 'Aula de desenho', [
      'Comece pela [Introdução](https://youtu.be/M7lc1UVf-VE?t=191).',
      '[![Animação](https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg)](https://www.youtube.com/watch?v=dQw4w9WgXcQ)',
    ].join('\n\n'))
    await api.create('page', null, 'Outros materiais', [
      '[Entrevista](https://www.youtube.com/watch?v=abcdefghijk)',
      '[Exercício](https://example.org/desenho.mp4)',
      '[Apostila](https://example.org/desenho.pdf)',
    ].join('\n\n'))
    await api.updateTags((await api.tags()).revision, { type: 'create', path: 'Estudar', pageId: lesson.id })
  })
  await page.reload()
  const { editor, bar, button, check, scope, input, results } = searchControls(page)
  await editor.press('Control+f')
  await expect(scope).toHaveValue('page')
  await scope.selectOption('library')
  await button('Filtros').click()
  await expect(input).toHaveValue('')
  await check('YouTube').check()
  await expect(results).toHaveCount(3)
  await check('Vídeos').check()
  await expect(results).toHaveCount(4)
  await check('PDFs').check()
  await expect(results).toHaveCount(5)
  await expect(results.filter({ hasText: 'Apostila' })).toHaveCount(1)
  await bar.getByText('Filtrar por tags', { exact: true }).click()
  await check('Estudar').check()
  await expect(results).toHaveCount(2)
  const storage = bar.getByRole('combobox', { name: 'Localização', exact: true })
  await storage.selectOption('library')
  await expect(results).toHaveCount(0)
  await storage.selectOption('web')
  await expect(results).toHaveCount(2)
  await storage.selectOption('')
  await button('Todos').click()
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('Aula de desenho')
  await check('YouTube').check()
  await expect(results).toHaveCount(2)
  await expect(results.nth(0)).toContainText('Introdução')
  await expect(results.nth(1)).toContainText('Animação')
  await results.nth(1).click()
  await expect(editor.locator('figure.youtube-card')).toHaveClass(/ProseMirror-selectednode/)
  await expect(editor.locator('iframe')).toHaveCount(0)
  await button('Limpar filtros').click()
  await expect(results).toHaveCount(0)
  await input.fill('Outros materiais')
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('Outros materiais')
})

test('Ctrl+F lembra a biblioteca sem manter os filtros e permite voltar à nota como padrão', async ({ page }) => {
  const { editor, bar, button, check, scope, input, results } = searchControls(page)
  await editor.press('Control+f')
  await expect(scope).toHaveValue('page')
  await scope.selectOption('library')
  await button('Filtros').click()
  await check('PDFs').check()
  await button('Fechar pesquisa').click()
  await expect(bar).toHaveCount(0)
  await editor.press('Control+f')
  await expect(scope).toHaveValue('library')
  await input.fill('espaço de anotações')
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('ArcoVerde')
  await page.reload()
  await editor.press('Control+f')
  await expect(scope).toHaveValue('library')
  await expect(input).toHaveValue('')
  await scope.selectOption('page')
  await expect.poll(() => page.evaluate(async () => (await window.desktop.preferences()).searchScope)).toBe('page')
  await page.reload()
  await editor.press('Control+f')
  await expect(scope).toHaveValue('page')
})

test('na nota, restringe o termo às células ou ao código TeX e preserva o documento', async ({ page }) => {
  const markdown = [
    'A velocidade e o termo x^2 aparecem no enunciado.',
    '| Medida | Valor |\n| --- | --- |\n| Velocidade | 12 |',
    'Quadrado $x^2$.',
    '$$\n\\frac{a}{b}\n$$',
  ].join('\n\n') + '\n'
  const id = await page.evaluate(async content => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, content, (await api.readPage(id)).revision)
    return id
  }, markdown)
  await page.reload()
  const { editor, bar, button, check, input } = searchControls(page)
  await editor.press('Control+f')
  await input.fill('velocidade')
  await expect(bar).toContainText('1 de 2')
  await button('Filtros').click()
  await check('Tabelas').check()
  await expect(bar).toContainText('1 de 1')
  await expect(editor.locator('table .search-hit-current')).toHaveText('Velocidade')
  await button('Todos').click()
  await expect(bar).toContainText('1 de 2')
  await check('Fórmulas').check()
  await input.fill('x^2')
  await expect(bar).toContainText('1 de 1')
  await expect(editor.locator('.math-inline.search-hit-current')).toHaveCount(1)
  await input.fill('\\frac')
  await expect(editor.locator('.math-block.search-hit-current')).toHaveCount(1)
  await button('Fechar pesquisa').click()
  await expect(editor.locator('.search-hit')).toHaveCount(0)
  expect(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).toBe(markdown)
})

test('a busca centraliza tabelas e células e mostra o início de uma tabela maior que a área visível', async ({ page }) => {
  await page.evaluate(async () => {
    const paragraphs = Array.from({ length: 40 }, (_, i) => 'Parágrafo ' + i)
    const rows = Array.from({ length: 60 }, (_, i) => {
      const name = i === 12 ? 'Posto inicial' : i === 42 ? 'Posto central' : 'Trecho ' + i
      return '| ' + name + ' | ' + i + ' |'
    })
    const small = '| Resumo | Total |\n| --- | --- |\n| Percurso | 60 |'
    const tall = ['| Itinerário | Km |', '| --- | --- |', ...rows].join('\n')
    await window.desktop.create('page', null, 'Roteiro', [...paragraphs, small, ...paragraphs, tall, ...paragraphs].join('\n\n'))
  })
  await page.reload()
  const { editor, bar, input, scope, button, check, results } = searchControls(page)
  const expectPosition = async (target: Locator, edge: 'center' | 'top' = 'center') => {
    await expect.poll(() => target.evaluate((el, edge) => {
      const pane = el.closest('.paper-scroll')!.getBoundingClientRect()
      const box = el.getBoundingClientRect()
      const text = el.closest('.tiptap')!
      const line = parseFloat(getComputedStyle(text).lineHeight) * text.currentCSSZoom
      const delta = box.top - pane.top + (edge === 'center' ? (box.height - pane.height) / 2 : 0)
      return Math.abs(delta) / line
    }, edge)).toBeLessThanOrEqual(1)
  }
  await editor.press('Control+Shift+f')
  await button('Filtros').click()
  await check('Tabelas').check()
  await expect(input).toHaveValue('')
  await expect(results).toHaveCount(2)
  const tables = editor.locator('table')
  const cell = (hasText: string) => tables.last().locator('td').filter({ hasText })
  await results.filter({ hasText: 'Resumo' }).click()
  await expectPosition(tables.first())
  await results.filter({ hasText: 'Itinerário' }).click()
  await expectPosition(tables.last(), 'top')
  await input.fill('Posto central')
  await expect(results.locator('mark')).toHaveText('Posto central')
  await results.click()
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Posto central')
  await expectPosition(cell('Posto central'))

  await editor.press('Control+f')
  await expect(scope).toHaveValue('page')
  await input.fill('Posto')
  await expect(bar).toContainText('1 de 2')
  await expectPosition(cell('Posto inicial'))
  await input.press('Enter')
  await expect(bar).toContainText('2 de 2')
  await expectPosition(cell('Posto central'))
})

test('inclui materiais do cabeçalho na busca geral e permite restringir ao corpo ou às propriedades', async ({ page }) => {
  await page.route(/^https?:\/\//, route => route.abort('internetdisconnected'))
  await page.evaluate(async () => {
    const api = window.desktop
    const item = await api.create('page', null, 'Laboratório de arte', '[Oficina](https://youtu.be/abcdefghijk)')
    await api.updateHeaders((await api.headers()).revision, { type: 'page', pageId: item.id,
      layout: { fields: [
        { kind: 'name' },
        { kind: 'url', name: 'Material', title: 'Traçado', value: 'https://youtu.be/dQw4w9WgXcQ', display: 'link' },
        { kind: 'url', name: 'Gravação', title: 'Esboço', value: 'https://youtu.be/M7lc1UVf-VE', display: 'link' },
        { kind: 'text', name: 'Assunto', value: 'Cinemática' },
      ] } })
  })
  await page.reload()
  const { editor, bar, input, button, check, results } = searchControls(page)
  await editor.press('Control+Shift+f')
  await expect(check('YouTube')).toHaveCount(0)
  await input.fill('cinematica')
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('Assunto · Cinemática')
  await button('Limpar pesquisa').click()
  await button('Filtros').click()
  await check('YouTube').check()
  await expect(results).toHaveCount(3)
  await expect(button('Localizar e aplicar')).toBeDisabled()
  const field = bar.getByRole('combobox', { name: 'Buscar em', exact: true })
  await field.selectOption('content')
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('Oficina')
  await field.selectOption('header')
  await expect(results).toHaveCount(2)
  await expect(results.first()).toContainText('Material · Traçado')
  await input.fill('esboco')
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('Gravação · Esboço')
  await results.click()
  await expect(page.getByRole('button', { name: 'Opções da propriedade Gravação' })).toBeFocused()
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('a localização distingue originais, cópias, internet e ausências no corpo e no cabeçalho', async ({ page }) => {
  await page.route(/^https?:\/\//, route => route.abort('internetdisconnected'))
  await page.evaluate(async () => {
    const api = window.desktop
    const current = (await api.preferences()).lastPageId!
    const original = 'arvotsuki://project/' + crypto.randomUUID() + '.psd'
    const [copy] = await api.importLocalFiles([new File(['amostra'], 'Nota.txt')])
    const markdown = [
      '<figure data-notarium="document"><a href="' + copy.src + '">Cópia de estudo</a></figure>',
      '[Consulta online](https://example.org/estudo.pdf)',
      '<figure data-notarium="document"><a href="' + original + '">Arte em elaboração</a></figure>',
    ].join('\n\n') + '\n'
    await api.savePage(current, markdown, (await api.readPage(current)).revision)
    await api.updateHeaders((await api.headers()).revision, { type: 'page', pageId: current,
      layout: { fields: [{ kind: 'file', name: 'Edição', title: 'Capa vinculada', value: original }] } })
  })
  await page.reload()
  const { editor, bar, button, check, scope, results } = searchControls(page)
  await editor.press('Control+f')
  await button('Filtros').click()
  const storage = bar.getByRole('combobox', { name: 'Localização', exact: true })
  await storage.selectOption('library')
  await expect(editor.locator('.search-hit-current')).toContainText('Cópia de estudo')
  await storage.selectOption('web')
  await expect(editor.locator('.search-hit-current')).toHaveText('Consulta online')
  await storage.selectOption('external')
  await expect(editor.locator('.search-hit-current')).toContainText('Arte em elaboração')
  await expect(bar.locator('.search-property-match')).toContainText('Capa vinculada')
  await storage.selectOption('missing')
  await expect(results).toHaveCount(2)
  await scope.selectOption('library')
  await expect(results).toHaveCount(2)
  await check('PDFs').check()
  await expect(results).toHaveCount(0)
  await button('Todos').click()
  await expect(results).toHaveCount(2)
  await results.filter({ hasText: 'Arte em elaboração' }).click()
  await expect(editor.locator('.project-card.ProseMirror-selectednode')).toContainText('Arte em elaboração')
  await button('Limpar filtros').click()
  await expect(storage).toHaveValue('')
  await expect(results).toHaveCount(0)
})
