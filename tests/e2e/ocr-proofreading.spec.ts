import { expect, test } from './electronFixture'
import { attachSign, button, editor, editPreview, market } from './syntheticOcr'

test('o recorte permite corrigir uma palavra sem substituir sua segunda ocorrência', async ({ page }) => {
  const sign = await attachSign(page, [
    { text: 'Cest0', y: 85, size: 42, uncertain: true },
    { text: 'Cest0', y: 260, size: 42, uncertain: true },
  ], 'review')
  await sign.open()
  await sign.check('Destacar possíveis erros').check()
  const words = button(sign.dialog, 'Conferir “Cest0”')
  await expect(words).toHaveCount(2)
  await words.first().click()
  const review = sign.dialog.getByRole('group', { name: 'Conferir “Cest0”' })
  await expect(review.getByRole('img', { name: 'Recorte ampliado' })).toBeVisible()
  await expect(review).toContainText('38%')
  await review.getByLabel('Correção').fill('Cesto')
  await review.getByLabel('Adicionar ao dicionário').check()
  await button(review, 'Aplicar à ocorrência atual').click()
  await expect(sign.preview).toContainText('Cesto')
  await expect(sign.preview).toContainText('Cest0')
  expect((await sign.reviews()).corrections).toEqual([{ from: 'Cest0', to: 'Cesto' }])
  await sign.dialog.getByRole('button', { name: /^Dicionário/ }).click()
  await sign.press('Aplicar')
  await expect(sign.preview).not.toContainText('Cest0')
  await sign.save()
  expect((await sign.reviews()).current?.columns).toBe('Cesto\n\nCesto')
  expect(await sign.read()).toEqual(sign.before)
})

test('o revisor pode recuperar apenas um bloco filtrado por engano', async ({ page }) => {
  const sign = await attachSign(page, [
    { text: 'Porta de entrada', y: 57 },
    { text: 'BX', y: 143, noise: true },
    { text: 'Saída para o jardim', y: 237 },
    { text: 'ZZ', y: 325, noise: true },
  ], 'review')
  await sign.open()
  await expect(sign.preview).not.toContainText(/BX|ZZ/)
  await expect(button(sign.dialog, 'Possíveis ruídos · 2')).toHaveAttribute('aria-expanded', 'true')
  await sign.check('BX').check()
  await expect(button(sign.dialog, 'Trecho BX')).toHaveAttribute('aria-pressed', 'true')
  await expect(sign.preview).toContainText('BX')
  await expect(sign.preview).not.toContainText('ZZ')
  await sign.save()
  await sign.press('Cancelar')
  await sign.open()
  await expect(sign.preview).toContainText('BX')
  await expect(sign.preview).not.toContainText('ZZ')
  expect((await sign.reviews()).current?.restored).toEqual([0])
})

test('as leituras em colunas, linhas e células preservam correções independentes', async ({ page }) => {
  const sign = await attachSign(page, market, 'review')
  await sign.open()
  await expect(button(sign.dialog, 'Por colunas')).toHaveAttribute('aria-pressed', 'true')
  await expect(sign.preview.locator('mark')).toHaveText(market.map(line => line.text))
  await editPreview(sign.preview, 'Colunas revistas')
  await sign.press('Por linhas')
  await expect(sign.preview.locator('mark')).toHaveText([0, 3, 1, 4, 2, 5].map(i => market[i].text))
  await editPreview(sign.preview, 'Linhas revistas')
  await sign.press('Em tabela')
  const cell = sign.dialog.getByRole('region', { name: 'Linha 2, coluna 2' })
  await editPreview(cell, 'Cesto vermelho')
  await sign.save()
  await sign.press('Cancelar')
  await page.reload()
  await sign.open()
  await expect(cell).toContainText('Cesto vermelho')
  await sign.press('Por linhas')
  await expect(sign.preview).toContainText('Linhas revistas')
  await sign.press('Por colunas')
  await expect(sign.preview).toContainText('Colunas revistas')
  expect(await sign.read()).toEqual(sign.before)
})

test('preservar as quebras conserva a revisão feita antes da mudança de formato', async ({ page, app }) => {
  const sign = await attachSign(page, [
    { text: 'O sino da praça toca', y: 80 },
    { text: 'quando começa a feira.', y: 120, wrap: true },
    { text: 'A banca abre cedo.', y: 250 },
  ], 'review')
  await sign.open()
  await sign.check('Bullet por parágrafo').uncheck()
  await editPreview(sign.preview, 'O sino da praça toca quando começa a feira.\n\nA tenda abre cedo.')
  await sign.check('Preservar quebras de linha originais').check()
  await sign.save()
  await sign.press('Cancelar')
  await sign.open()
  await expect(sign.check('Preservar quebras de linha originais')).toBeChecked()
  await sign.press('Copiar texto')
  const preserved = 'O sino da praça toca\nquando começa a feira.\n\nA tenda abre cedo.'
  await expect.poll(async () => (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r/g, '')).toBe(preserved)
  await sign.check('Preservar quebras de linha originais').uncheck()
  await expect(sign.preview.locator('mark')).toHaveText(['O sino da praça toca quando começa a feira.', 'A tenda abre cedo.'])
})

test('cada estrofe recebe um marcador e mantém a quebra entre seus versos', async ({ page }) => {
  const sign = await attachSign(page, [
    { text: 'Um barco de papel', y: 60 },
    { text: 'cruza o lago azul.', y: 105, wrap: true },
    { text: 'O vento no cordel', y: 210 },
    { text: 'leva a tarde ao sul.', y: 255, wrap: true },
  ], 'review')
  await sign.open()
  await sign.check('Preservar quebras de linha originais').check()
  await sign.press('Inserir abaixo da imagem')
  const items = editor(page).locator('ul li')
  await expect(items).toHaveCount(2)
  await expect(items.first().locator('mark')).toHaveText(['Um barco de papel', 'cruza o lago azul.'])
  await expect(items.last().locator('mark')).toHaveText(['O vento no cordel', 'leva a tarde ao sul.'])
})
