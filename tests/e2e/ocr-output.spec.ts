import { expect, test } from './electronFixture'
import { attachSign, button, editor, editPreview, market } from './syntheticOcr'

const create = 'Criar nota com o texto extraído'

test('marcadores, espaçamento e títulos se aplicam no editor e na área de transferência', async ({ page, app }) => {
  const sign = await attachSign(page, market.slice(0, 3), 'review')
  await sign.open()
  await expect(sign.check('Destacar títulos ao inserir')).not.toBeChecked()
  await expect(sign.check('Bullet por parágrafo')).toBeChecked()
  await expect(sign.check('Linha em branco entre parágrafos')).toBeChecked()
  await expect(sign.preview.locator('.image-text-item')).toHaveCount(3)
  await sign.check('Destacar títulos ao inserir').check()
  await sign.press('Copiar texto')
  await expect(sign.dialog.getByRole('status')).toHaveText('Texto copiado.')
  const first = await app.evaluate(({ clipboard }) => clipboard.readText())
  expect(first.replace(/\r/g, '')).toMatch(/Feira da Vila\n\n\S+ Horta do lago\n\n\S+ Banca de flores/)
  await sign.check('Linha em branco entre parágrafos').uncheck()
  await sign.press('Inserir abaixo da imagem')
  const items = editor(page).locator('ul li')
  await expect(items).toHaveCount(3)
  await expect(items.first().locator('strong')).toHaveText('Feira da Vila')
  await expect(items.locator('p')).toHaveCount(3)
  await expect(items.locator('mark')).toHaveCount(3)
  await expect.poll(async () => (await sign.read()).markdown).toContain('Banca de flores')
  await page.reload()
  await expect(items).toHaveCount(3)
  await sign.open()
  await expect(sign.check('Destacar títulos ao inserir')).toBeChecked()
  await expect(sign.check('Linha em branco entre parágrafos')).not.toBeChecked()
})

for (const compact of [false, true]) {
  test('a grade é uma tabela editável com cores e texto simples para outros aplicativos, compacta = ' + compact, async ({ page, app }) => {
    const sign = await attachSign(page, market, 'review')
    await sign.open()
    await sign.press('Em tabela')
    await sign.check('Uma célula por coluna').setChecked(compact)
    await sign.check('Bullet por parágrafo').uncheck()
    await sign.dialog.getByLabel('Estilo de destaque das colunas').selectOption('both')
    const table = sign.dialog.getByRole('table', { name: 'Prévia' })
    await expect(table.locator('tr')).toHaveCount(compact ? 1 : 3)
    await expect(table.locator('mark')).toHaveCount(6)
    await sign.press('Copiar tabela')
    await expect(sign.dialog.getByRole('status')).toHaveText('Tabela copiada')
    const clipboard = await app.evaluate(async ({ clipboard }) => ({
      text: await clipboard.readText(),
      html: await (await (await clipboard.read())[0].getType('text/html')).text(),
    }))
    expect(clipboard.html).toContain('<table')
    expect(clipboard.html).toContain('background-color')
    const order = compact ? 'Feira da Vila\n\nHorta do lago\n\nBanca de flores\tTenda do sol\n\nCesto azul\n\nCesto verde'
      : 'Feira da Vila\tTenda do sol\nHorta do lago\tCesto azul\nBanca de flores\tCesto verde'
    expect(clipboard.text.replace(/\r/g, '')).toBe(order)
    await sign.press('Inserir tabela')
    const cells = editor(page).locator('table td')
    await expect(cells).toHaveCount(compact ? 2 : 6)
    await expect(cells.locator('mark')).toHaveCount(6)
    const colors = await cells.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundColor))
    expect(new Set(colors).size).toBe(2)
    await expect.poll(async () => (await sign.read()).markdown).toContain('Tenda do sol')
    await page.evaluate(async () => {
      const api = window.desktop
      const copy = await api.create('page', null, 'Mapa da feira', 'Nova lista')
      await api.setPreferences({ openPageIds: [copy.id], lastPageId: copy.id })
    })
    await page.reload()
    await expect(editor(page)).toContainText('Nova lista')
    await editor(page).press('Control+End')
    await editor(page).press('Enter')
    await editor(page).press('Control+v')
    await expect(cells).toHaveCount(compact ? 2 : 6)
    await expect(cells.locator('mark')).toHaveCount(6)
    expect(await cells.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundColor))).toEqual(colors)
  })
}

test('a tabela compacta cria uma nota em outra aba e preserva o anexo original', async ({ page }) => {
  const sign = await attachSign(page, market, 'review')
  await sign.open()
  await sign.press('Em tabela')
  await editPreview(sign.dialog.getByRole('region', { name: 'Linha 3, coluna 1' }), 'Quiosque do rio')
  await sign.check('Uma célula por coluna').check()
  await sign.press(create)
  const cells = editor(page).locator('table td')
  await expect(cells).toHaveCount(2)
  await expect(cells.first()).toContainText('Quiosque do rio')
  await expect(cells.first().locator('li')).toHaveCount(3)
  await expect(cells.first().locator('p')).toHaveCount(5)
  await expect(sign.image).toHaveCount(0)
  expect(await sign.read()).toEqual(sign.before)
  expect((await page.evaluate(() => window.desktop.preferences())).lastPageId).not.toBe(sign.id)
})

test('as tarefas e alíneas podem entrar como listas editáveis ou texto sem prefixos', async ({ page, app }) => {
  const sign = await attachSign(page, [
    { text: '1. Abrir', y: 55 }, { text: '2. Arrumar', y: 107 },
    { text: 'a) Frutas', y: 162 }, { text: 'b) Folhas', y: 218 },
    { text: '[x] Pesar', y: 272 }, { text: '[ ] Embalar', y: 332 },
  ], 'review')
  await sign.open()
  const mode = sign.dialog.getByRole('combobox', { name: 'Marcadores' })
  await mode.selectOption('remove')
  await sign.check('Linha em branco entre parágrafos').uncheck()
  await sign.press('Copiar texto')
  await expect(sign.dialog.getByRole('status')).toHaveText('Texto copiado.')
  const result = await app.evaluate(({ clipboard }) => clipboard.readText())
  expect(result.replace(/\r/g, '')).toBe('Abrir\nArrumar\nFrutas\nFolhas\nPesar\nEmbalar')
  await mode.selectOption('native')
  await sign.press(create)
  await expect(editor(page).locator('ol li')).toHaveCount(4)
  await expect(editor(page).locator('li[data-list-marker="a)"]')).toHaveText('Frutas')
  const tasks = editor(page).getByRole('checkbox')
  await expect(tasks).toHaveCount(2)
  await expect(tasks.first()).toBeChecked()
  await expect(tasks.last()).not.toBeChecked()
})

test('a última preferência de tabela se mantém ao fechar a prévia sem inserir', async ({ page }) => {
  const sign = await attachSign(page, market, 'review')
  await sign.open()
  await sign.press('Em tabela')
  await sign.check('Uma célula por coluna').check()
  await sign.check('Destacar colunas').uncheck()
  await sign.press('Cancelar')
  await page.reload()
  await sign.open()
  await expect(button(sign.dialog, 'Em tabela')).toHaveAttribute('aria-pressed', 'true')
  await expect(sign.check('Uma célula por coluna')).toBeChecked()
  await expect(sign.check('Destacar colunas')).not.toBeChecked()
  expect(await sign.read()).toEqual(sign.before)
})
