import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openNote(page: Page, markdown: string, command = 'Cor do texto') {
  await page.evaluate(async text => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, text, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toBeEditable()
  const menu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  const panel = page.getByRole('group', { name: command, exact: true })
  const open = async (target: Locator) => {
    await target.click({ button: 'right' })
    await menu.getByRole('button', { name: command, exact: true }).click()
    await expect(panel).toBeVisible()
  }
  return {
    editor, open, panel,
    colored: editor.locator('span[style*="color"]'),
    swatches: panel.locator('.text-color-swatches button'),
  }
}

test('o marca-texto do menu afeta só a palavra selecionada e compartilha a última cor com a barra', async ({ page }) => {
  const { editor, open, panel } = await openNote(page, 'Antes **palavra** depois', 'Marca-texto')
  const word = editor.locator('strong')
  const mark = editor.locator('mark')
  await word.dblclick()
  await open(word)
  await panel.getByRole('button', { name: 'Turquesa', exact: true }).click()
  await expect(mark).toHaveText('palavra')
  await expect(mark).toHaveAttribute('data-color', '#80d9d3')
  const selection = () => page.evaluate(() => getSelection()?.toString())
  await expect.poll(selection).toBe('')
  await editor.press('Control+z')
  await expect(mark).toHaveCount(0)
  await expect.poll(selection).toBe('palavra')
  await editor.press('Control+y')
  await expect(mark).toHaveText('palavra')
  await expect.poll(selection).toBe('')
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    const prefs = await api.preferences()
    return [prefs.lastHighlight, (await api.readPage(prefs.lastPageId!)).markdown.includes('#80d9d3')]
  })).toEqual(['#80d9d3', true])
  await page.reload()
  await expect(mark).toHaveText('palavra')
  await page.getByRole('button', { name: 'Cores do marca-texto' }).click()
  await expect(page.getByRole('button', { name: 'Turquesa', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await word.dblclick()
  await open(word)
  await panel.getByRole('button', { name: 'Remover marca-texto' }).click()
  await expect(mark).toHaveCount(0)
  await expect(word).toHaveText('palavra')
  await editor.press('Control+z')
  await expect(mark).toHaveAttribute('data-color', '#80d9d3')
})

test('sem seleção o marca-texto do menu respeita as quebras manuais e desfaz a linha inteira', async ({ page }) => {
  const { editor, open, panel } = await openNote(page,
    '<p>Primeira<br>Texto <strong>central</strong> inteiro<br>Terceira</p>', 'Marca-texto')
  await open(editor.locator('strong'))
  await panel.getByRole('button', { name: 'Rosa', exact: true }).click()
  const marks = editor.locator('mark')
  await expect.poll(() => marks.evaluateAll(items => items.map(item => item.textContent).join('')))
    .toBe('Texto central inteiro')
  await editor.press('Control+z')
  await expect(marks).toHaveCount(0)
  await expect(editor.locator('strong')).toHaveText('central')
  await expect(editor.locator('br')).toHaveCount(2)
})

test('o marca-texto pelo clique direito respeita as palavras escolhidas com Ctrl', async ({ page }) => {
  const { editor, open, panel } = await openNote(page,
    '**Primeira** e outra\n\nLinha intermediária\n\nMais uma e **última**', 'Marca-texto')
  const words = editor.locator('strong')
  await words.first().dblclick()
  await words.last().click({ modifiers: ['Control'] })
  await open(words.first())
  await panel.getByRole('button', { name: 'Laranja', exact: true }).click()
  await expect(editor.locator('mark')).toHaveText(['Primeira', 'última'])
  await editor.press('Control+z')
  await expect(editor.locator('mark')).toHaveCount(0)
})

test('sem seleção, a cor do menu abrange apenas a linha entre quebras manuais e desfaz de uma vez', async ({ page }) => {
  const { editor, open, panel, colored, swatches } = await openNote(page,
    '<p>Primeira<br>Texto <strong>central</strong> inteiro<br>Terceira</p>\n\nOutro parágrafo')
  await editor.getByText('Outro parágrafo', { exact: true }).click()
  await open(editor.locator('strong'))
  await expect(panel.getByText('Linha', { exact: true })).toBeVisible()
  await swatches.first().click()
  await expect.poll(() => colored.evaluateAll(spans => spans.map(span => span.textContent).join('')))
    .toBe('Texto central inteiro')
  await expect(colored.first()).toHaveCSS('color', 'rgb(112, 138, 244)')
  await expect(editor.locator('strong')).toHaveText('central')
  await editor.press('Control+z')
  await expect(colored).toHaveCount(0)
  await expect(editor.locator('p')).toHaveText(['Primeira Texto central inteiro Terceira', 'Outro parágrafo'], { useInnerText: true })
  await expect(editor.locator('br')).toHaveCount(2)
})

test('o clique direito em uma das palavras escolhidas com Ctrl preserva os intervalos', async ({ page }) => {
  const { editor, open, panel, colored, swatches } = await openNote(page,
    '**Primeira** e outra\n\nLinha intermediária\n\nMais uma e **última**')
  const words = editor.locator('strong')
  await words.first().dblclick()
  await words.last().click({ modifiers: ['Control'] })
  await open(words.first())
  await expect(panel.getByText('Seleção', { exact: true })).toBeVisible()
  await swatches.nth(2).click()
  await expect(colored).toHaveText(['Primeira', 'última'])
  await editor.press('Control+z')
  await expect(colored).toHaveCount(0)
  await expect(words).toHaveText(['Primeira', 'última'])
})

test('a palavra selecionada usa a mesma paleta da barra e Cor do tema preserva o negrito e o histórico', async ({ page }) => {
  const { editor, open, panel, colored, swatches } = await openNote(page, 'Antes **palavra** depois')
  const word = editor.locator('strong')
  await word.dblclick()
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('palavra')
  await open(word)
  await panel.getByRole('button', { name: 'Mais cores…' }).click()
  await panel.getByRole('textbox', { name: 'Cor hexadecimal' }).fill('#163d51')
  await panel.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(colored).toHaveText('palavra')
  await expect(colored).toHaveCSS('color', 'rgb(22, 61, 81)')
  await page.getByRole('button', { name: 'Cor do texto', exact: true }).click()
  await expect(swatches.first()).toHaveAttribute('data-color', '#163d51')
  const fromToolbar = (await swatches.nth(1).getAttribute('data-color'))!
  await swatches.nth(1).click()
  await expect(colored).toHaveText('palavra')
  await open(word)
  await expect(swatches.first()).toHaveAttribute('data-color', fromToolbar)
  await panel.getByRole('button', { name: 'Cor do tema' }).click()
  await expect(colored).toHaveCount(0)
  await expect(word).toHaveText('palavra')
  await expect.poll(() => page.evaluate(async () => (await window.desktop.preferences()).recentTextColors))
    .toEqual([fromToolbar, '#163d51'])
})

test('o menu de uma linha selecionada pelo marcador respeita as escolhas intercaladas', async ({ page }) => {
  const { editor, open, colored, swatches } = await openNote(page, '1. Alfa\n2. Beta\n3. Gama')
  const items = editor.locator('li')
  const marker = async (index: number) => {
    const box = (await items.nth(index).boundingBox())!
    await page.mouse.click(box.x - 12, box.y + 9)
  }
  await marker(0)
  await page.keyboard.down('Control')
  // The first click picks the list. Ctrl+click removes the middle item.
  try { await marker(1) } finally { await page.keyboard.up('Control') }
  await expect(editor.locator('.marker-line-picked')).toHaveText(['Alfa', 'Gama'])
  await open(items.first().locator('p'))
  await swatches.first().click()
  await expect(colored).toHaveText(['Alfa', 'Gama'])
  await expect(editor.locator('.marker-line-picked')).toHaveText(['Alfa', 'Gama'])
  await editor.press('Control+z')
  await expect(colored).toHaveCount(0)
})
