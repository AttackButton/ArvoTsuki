import { mediaPath } from '../synthetic/paths'
import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { currentPdfPage } from './pdf'

const selected = /media-range-selected|ProseMirror-selectednode/

async function prepare(page: Page) {
  await page.evaluate(async file => {
    const api = window.desktop
    const { src } = await api.importMedia(file)
    const id = (await api.preferences()).lastPageId!
    const pdf = (name: string) => '<figure data-notarium="document" data-height="500"><a href="' + src + '">' + name + '.pdf</a></figure>'
    const note = ['Linha de teste', pdf('Aula'), 'Intervalo', pdf('Exercícios'), 'Fim'].join('\n\n')
    await api.savePage(id, note, (await api.readPage(id)).revision)
  }, mediaPath('duas-paginas.pdf'))
  await page.reload()
  const cards = page.locator('figure.pdf-card')
  const card = cards.first()
  const line = page.getByText('Linha de teste', { exact: true })
  const open = card.getByRole('button', { name: /^Abrir PDF na nota/ })
  const word = currentPdfPage(card).locator('.pdf-text-layer').getByText('Orbita 1', { exact: true })
  await expect(open).toBeVisible()
  return { card, other: cards.last(), line, open, word }
}

test('Tab e Shift+Tab recuam o PDF selecionado pelo título e Desfazer mantém a página aberta', async ({ page }) => {
  const { card, other, open, word } = await prepare(page)
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await open.click()
  await expect(word).toBeVisible()
  await card.getByRole('button', { name: 'Próxima página' }).click()
  const current = currentPdfPage(card).locator('.pdf-text-layer')
  await expect(current).toContainText('Orbita 2')
  await card.getByRole('spinbutton', { name: 'Número da página' }).click()
  await card.locator('figcaption strong').click()
  await expect(card).toHaveClass(selected)
  const left = () => card.evaluate(el => el.getBoundingClientRect().left)
  const initial = await left()
  for (const key of ['Control+z', 'Shift+Tab']) {
    await page.keyboard.press('Tab')
    await expect.poll(left).toBeGreaterThan(initial + 8)
    await expect(editor).toBeFocused()
    await expect(card).toHaveClass(selected)
    await expect(current).toContainText('Orbita 2')
    await page.keyboard.press(key)
    await expect.poll(left).toBeCloseTo(initial, 0)
    await expect(card).toHaveClass(selected)
    await expect(current).toContainText('Orbita 2')
  }
  await page.keyboard.press('Shift+Tab')
  await expect(editor).toBeFocused()
  await expect(card).toHaveClass(selected)
  await expect.poll(left).toBeCloseTo(initial, 0)
  await expect(other.getByRole('button', { name: /^Abrir PDF na nota/ })).toBeVisible()
})

test('Tab e Shift+Tab navegam pelos controles do leitor de PDF sem recuar a nota', async ({ page }) => {
  const { card, line, open, word } = await prepare(page)
  const initial = (await card.boundingBox())!.x
  await card.locator('figcaption strong').click()
  await expect(card).toHaveClass(selected)
  await open.click()
  await expect(word).toBeVisible()
  const number = card.getByRole('spinbutton', { name: 'Número da página' })
  const next = card.getByRole('button', { name: 'Próxima página' })
  await number.click()
  await page.keyboard.press('Tab')
  await expect(next).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(number).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(number).toHaveValue('2')
  await expect(card).not.toHaveClass(selected)
  expect((await card.boundingBox())!.x).toBeCloseTo(initial, 0)
  await expect(line).not.toHaveAttribute('data-indent')
})

async function selectThroughPdf(page: Page) {
  const { card, line, open, word, other } = await prepare(page)
  await open.click()
  await expect(word).toBeVisible()
  const start = (await line.boundingBox())!
  const end = (await word.boundingBox())!
  await page.mouse.move(start.x + 2, start.y + 5)
  await page.mouse.down()
  await page.mouse.move(end.x + 5, end.y + 6, { steps: 15 })
  await page.mouse.up()
  await expect(card).toHaveClass(/media-range-selected/)
  return { card, line, word, other }
}

test('Tab e Shift+Tab ajustam a faixa arrastada da linha até o PDF sem alcançar o cartão seguinte', async ({ page }) => {
  const { card, line, other, word } = await selectThroughPdf(page)
  const initial = (await card.boundingBox())!.x
  const otherLeft = (await other.boundingBox())!.x
  await page.keyboard.press('Tab')
  await expect(line).toHaveAttribute('data-indent', '1')
  expect((await card.boundingBox())!.x).toBeGreaterThan(initial + 8)
  expect((await other.boundingBox())!.x).toBeCloseTo(otherLeft, 0)
  await expect(card).toHaveClass(/media-range-selected/)
  await page.keyboard.press('Shift+Tab')
  await expect(line).not.toHaveAttribute('data-indent')
  expect((await card.boundingBox())!.x).toBeCloseTo(initial, 0)
  await expect(card).toHaveClass(/media-range-selected/)
  await expect(word).toBeVisible()
})

test('arrastar da nota até o PDF seleciona o cartão até o próximo clique ou arraste no leitor', async ({ page }) => {
  const { card, word } = await selectThroughPdf(page)
  await word.click()
  await expect(card).not.toHaveClass(selected)
  await expect.poll(() => page.evaluate(() => getSelection()?.isCollapsed)).toBe(true)

  await card.locator('figcaption strong').click()
  await expect(card).toHaveClass(selected)
  const text = (await word.boundingBox())!
  await page.mouse.move(text.x + 2, text.y + 6)
  await page.mouse.down()
  await page.mouse.move(text.x + text.width - 2, text.y + 6, { steps: 12 })
  await page.mouse.up()
  await expect(card).not.toHaveClass(selected)
  await expect.poll(() => page.evaluate(() => getSelection()?.toString().trim())).toBe('Orbita 1')
})

test('Ctrl e Shift selecionam cartões e abrir o PDF selecionado libera a seleção da nota sem interferir na busca', async ({ page }) => {
  const { card, other, line, open, word } = await prepare(page)
  await line.click()
  await open.click({ modifiers: ['Control'] })
  await other.locator('figcaption strong').click({ modifiers: ['Shift'] })
  await expect(card).toHaveClass(selected)
  await expect(other).toHaveClass(selected)
  await open.click()
  await expect(word).toBeVisible()
  await expect(card).not.toHaveClass(selected)
  await expect(other).not.toHaveClass(selected)
  await expect.poll(() => page.evaluate(() => getSelection()?.isCollapsed)).toBe(true)
  await card.locator('.document-preview').press('Control+f')
  const search = card.getByRole('searchbox', { name: 'Buscar neste PDF' })
  await search.fill('órbita')
  await expect(card.locator('.pdf-search [role=status]')).toHaveText('1 de 2')
  const move = card.getByRole('button', { name: 'Mover', exact: true })
  await move.click()
  await card.locator('figcaption strong').click()
  await expect(card).toHaveClass(selected)
  await word.click()
  await expect(card).not.toHaveClass(selected)
  await expect(move).toHaveAttribute('aria-pressed', 'true')
  await expect(currentPdfPage(card).locator('.pdf-search-hit').first()).toBeVisible()
})
