import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const source = [
  'Antes',
  '<table><tr><th>A</th><th>A2</th></tr><tr><td><strong>a</strong></td><td>a2</td></tr></table>',
  'Após A',
  '<table><tr><td data-colwidth="110">Intacta</td></tr></table>',
  'Após Intacta',
  '<table><tr><td>B</td></tr></table>',
  'Após B',
  '<table><tr><th data-colwidth="150">C</th></tr><tr><td data-colwidth="150">c</td></tr></table>',
  'Depois',
].join('\n\n')

async function open(page: Page, content = source) {
  await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, content)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const tables = editor.locator('table')
  await expect(tables).toHaveCount(content.match(/<table>/g)!.length)
  const corner = { x: 1, y: 1 }
  const cell = (index: number) => tables.nth(index).locator('th, td').first()
  const pick = (index: number, ctrl = true) =>
    cell(index).click({ position: corner, modifiers: ctrl ? ['Control'] : [] })
  const action = (name: string) => page.locator('.popup').getByRole('button', { name, exact: true })
  const vertical = action('Mesclar uma abaixo da outra')
  const horizontal = action('Mesclar lado a lado')
  const order = () => editor.locator(':scope > p, :scope > .tableWrapper').evaluateAll(blocks =>
    blocks.map(block => (block.querySelector('td, th') ?? block).textContent).filter(Boolean))
  return { editor, tables, pick, cell, corner, vertical, horizontal, order }
}

async function expectRows(table: Locator, rows: string[][]) {
  const actual = table.locator('tr')
  await expect(actual).toHaveCount(rows.length)
  for (const [i, row] of rows.entries()) await expect(actual.nth(i).locator('td, th')).toHaveText(row)
}

test('mescla três tabelas de baixo para cima na ordem dos cliques, desfaz em um passo e reabre', async ({ page, app }) => {
  const { editor, tables, pick, cell, vertical, horizontal, order } = await open(page)
  await pick(3, false)
  await pick(2)
  await pick(0)
  const numbers = () => editor.locator('.tableWrapper').evaluateAll(wrappers =>
    wrappers.map(wrapper => wrapper.getAttribute('data-table-order')))
  expect(await numbers()).toEqual(['3', null, '2', '1'])
  await expect(page.locator('.selection-count')).toHaveText('3 tabelas selecionadas')
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('C\nc\n\nB\n\nA\tA2\na\ta2')
  await cell(2).click({ button: 'right' })
  await expect(horizontal).toBeEnabled()
  await vertical.click()

  async function checkResult() {
    await expect(tables).toHaveCount(2)
    await expect.poll(order).toEqual(['Antes', 'Após A', 'Intacta', 'Após Intacta', 'Após B', 'C', 'Depois'])
    await expectRows(tables.first(), [['Intacta']])
    await expectRows(tables.last(), [['C', ''], ['c', ''], ['B', ''], ['A', 'A2'], ['a', 'a2']])
    await expect(tables.last().locator('strong')).toHaveText('a')
    await expect(cell(1)).toHaveAttribute('data-colwidth', '150')
  }
  await checkResult()
  await page.keyboard.press('Control+z')
  await expect(tables).toHaveCount(4)
  expect(await numbers()).toEqual(['3', null, '2', '1'])
  await expect.poll(order).toEqual(['Antes', 'A', 'Após A', 'Intacta', 'Após Intacta', 'B', 'Após B', 'C', 'Depois'])
  await expectRows(tables.first(), [['A', 'A2'], ['a', 'a2']])
  await expectRows(tables.last(), [['C'], ['c']])
  await page.keyboard.press('Control+Shift+z')
  await checkResult()
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    const saved = await api.readPage((await api.preferences()).lastPageId!)
    return saved.markdown.match(/<table\b/g)?.length
  })).toBe(2)
  await page.reload()
  await checkResult()
})

test('retirar e reincluir a primeira tabela a coloca no fim ao mesclar lado a lado pelo canto', async ({ page }) => {
  const { tables, pick, cell, corner, horizontal, order } = await open(page)
  await pick(2)
  await pick(0)
  await pick(3)
  await pick(2)
  await pick(2)
  await cell(0).click({ button: 'right', position: corner })
  await horizontal.click()
  await expect(tables).toHaveCount(2)
  await expect.poll(order).toEqual(['Antes', 'A', 'Após A', 'Intacta', 'Após Intacta', 'Após B', 'Depois'])
  await expectRows(tables.first(), [['A', 'A2', 'C', 'B'], ['a', 'a2', 'c', '']])
  await expectRows(tables.last(), [['Intacta']])
})

test('Esc limpa a seleção múltipla e Shift+F10 permite mesclar só as duas próximas tabelas escolhidas', async ({ page }) => {
  const { editor, tables, pick, horizontal, vertical } = await open(page)
  await pick(1, false)
  await pick(3)
  await page.keyboard.press('Escape')
  await expect(editor.locator('.selectedCell')).toHaveCount(0)
  await pick(2)
  await page.keyboard.press('Shift+F10')
  await expect(page.locator('.popup').getByRole('button', { name: 'Selecionar tabela', exact: true })).toBeVisible()
  await expect(vertical).toHaveCount(0)
  await expect(horizontal).toHaveCount(0)
  await page.keyboard.press('Escape')
  await pick(0)
  await page.keyboard.press('Shift+F10')
  await vertical.press('Enter')
  await expect(tables).toHaveCount(3)
  await expectRows(tables.nth(1), [['B', ''], ['A', 'A2'], ['a', 'a2']])
})

test('a seleção da nota oferece mesclagem apenas para as direções que cabem na grade', async ({ page }) => {
  const wide = (letter: string) => '<table><tr><td colspan="26">' + letter + '</td></tr></table>'
  const { editor, tables, cell, horizontal, vertical } = await open(page,
    ['Antes', wide('A'), 'Entre', wide('B'), 'Depois'].join('\n\n'))
  await editor.locator(':scope > p').first().click()
  await page.keyboard.press('Control+a')
  await cell(0).click({ button: 'right' })
  await expect(horizontal).toBeDisabled()
  await expect(horizontal).toContainText('1 × 52')
  await expect(vertical).toContainText('2 × 26')
  await vertical.click()
  await expect(tables).toHaveCount(1)
  await expect(tables.locator('td')).toHaveText(['A', 'B'])
  await expect(editor.locator(':scope > p')).toHaveText(['Antes', 'Entre', 'Depois'])
})

test('o menu do indicador de seleção também mescla as tabelas numeradas', async ({ page }) => {
  const { tables, pick, horizontal } = await open(page)
  await pick(3)
  await pick(2)
  await page.locator('.selection-count').click({ button: 'right' })
  await horizontal.click()
  await expect(tables).toHaveCount(3)
  await expectRows(tables.last(), [['C', 'B'], ['c', '']])
})
