import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function placeCaret(page: Page, line: Locator) {
  await line.scrollIntoViewIfNeeded()
  const point = await line.evaluate(block => {
    const range = document.createRange()
    range.setStart(block.firstChild!, 0)
    range.setEnd(block.firstChild!, 1)
    const box = range.getBoundingClientRect()
    return { x: box.left + 1, y: box.top + box.height / 2 }
  })
  await page.mouse.click(point.x, point.y)
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  expect(await page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset]))
    .toEqual([await line.textContent(), 1])
}

async function openExample(page: Page, markdown: string, focus: string) {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await page.evaluate(async content => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, content, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  const line = editor.getByText(focus, { exact: true })
  await expect(line).toBeVisible()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await placeCaret(page, line)
  return editor
}

// Text ranges include the visual indentation from markers, paragraphs and ancestors.
async function columns(editor: Locator) {
  return editor.locator('p').evaluateAll(lines => lines.map(line => {
    const range = document.createRange()
    range.selectNodeContents(line)
    const item = line.closest('li')
    return { name: line.textContent, x: range.getBoundingClientRect().left, marked: item?.firstElementChild === line }
  }))
}

function indentStep(editor: Locator) {
  return editor.evaluate(root => parseFloat(getComputedStyle(root).getPropertyValue('--folio-line-step')))
}

test('o recuo move o ramo de aah com irmãos recuados, sublista e parágrafo fora da lista', async ({ page }) => {
  const tree = [
    '<ul><li><p data-indent="1">aah</p></li>',
    '<li data-item-indent="1"><p>Filho</p><ul><li><p>Neto</p></li></ul></li>',
    '<li data-item-indent="2"><p data-indent="1">Detalhe</p></li></ul>',
  ].join('')
  const editor = await openExample(page, [tree, '<p data-indent="2">Texto filho</p>',
    'Mesmo nível'].join('\n\n'), 'aah')
  const include = page.getByRole('checkbox', { name: 'Incluir subitens' })
  await expect(include).toBeChecked()
  const before = await columns(editor)
  const step = await indentStep(editor)
  expect(step).toBeGreaterThan(5)
  async function verify(moved: string[]) {
    const after = await columns(editor)
    expect(after.map(row => [row.name, row.marked])).toEqual(before.map(row => [row.name, row.marked]))
    for (const [i, row] of after.entries()) {
      const expected = before[i].x + (moved.includes(row.name) ? step : 0)
      expect(Math.abs(row.x - expected), `${row.name}: ${before[i].x} → ${row.x}, esperado ${expected}`).toBeLessThan(1)
    }
  }
  await page.keyboard.press('Alt+ArrowRight')
  await verify(['aah', 'Filho', 'Neto', 'Detalhe', 'Texto filho'])
  await page.keyboard.press('Alt+ArrowLeft')
  await verify([])
  await include.uncheck()
  await page.getByRole('button', { name: /^Aumentar recuo/ }).click()
  await verify(['aah'])
})

for (const numbered of [true, false]) {
  test(`linha ${numbered ? 'numerada' : 'sem marcador'} leva descendentes visuais com e sem marcador`, async ({ page }) => {
    const name = 'Ideias para o meu espaço de anotações.'
    const head = numbered ? '1. ' + name : `<p data-indent="1">${name}</p>`
    const editor = await openExample(page, ['Antes', head, '<p data-indent="2">Filha sem marcador</p>',
      '<ul><li data-item-indent="2"><p>Neta com bullet</p></li></ul>', 'Depois'].join('\n\n'), name)
    const before = await columns(editor)
    const order = [name, 'Filha sem marcador', 'Neta com bullet', 'Antes', 'Depois']
    await page.keyboard.press('Alt+ArrowUp')
    await expect(editor.locator('p')).toHaveText(order)
    await page.keyboard.press('Control+s')
    await page.reload()
    await expect(editor.locator('p')).toHaveText(order)
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    const after = await columns(editor)
    for (const row of before) {
      const moved = after.find(item => item.name === row.name)!
      expect(moved.marked, row.name).toBe(row.marked)
      expect(Math.abs(moved.x - row.x), row.name).toBeLessThan(1)
    }
    await placeCaret(page, editor.getByText(name, { exact: true }))
    await page.keyboard.press('Tab')
    const indented = await columns(editor)
    const step = await indentStep(editor)
    expect(step).toBeGreaterThan(5)
    for (const [i, row] of indented.entries()) {
      const expected = after[i].x + (i < 3 ? step : 0)
      expect(Math.abs(row.x - expected), row.name).toBeLessThan(1)
    }
  })
}

const gestureExample = [
  '- Alvo\n  - Filha original', 'Vizinha',
  '<ul><li data-item-indent="1"><p>Extra</p></li></ul>', 'Fim',
].join('\n\n')

for (const release of [false, true]) {
  test(`o bloco ${release ? 'é recalculado ao soltar' : 'conserva os membros enquanto se segura'} Alt`, async ({ page }) => {
    const editor = await openExample(page, gestureExample, 'Alvo')
    await page.keyboard.down('Alt')
    await page.keyboard.press('ArrowDown')
    await expect(editor.locator('p')).toHaveText(['Vizinha', 'Alvo', 'Filha original', 'Extra', 'Fim'])
    if (release) {
      await page.keyboard.up('Alt')
      await page.keyboard.down('Alt')
    }
    await page.keyboard.press('ArrowDown')
    await page.keyboard.up('Alt')
    await expect(editor.locator('p')).toHaveText(release
      ? ['Vizinha', 'Fim', 'Alvo', 'Filha original', 'Extra']
      : ['Vizinha', 'Extra', 'Alvo', 'Filha original', 'Fim'])
    const caret = await page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset])
    expect(caret).toEqual(['Alvo', 1])
  })
}

test('mudar da seta para baixo para a direita com Alt pressionado conserva os mesmos descendentes', async ({ page }) => {
  const editor = await openExample(page, [
    '1. Alvo', '<p data-indent="2">Filha original</p>', 'Vizinha',
    '<p data-indent="2">Extra</p>', 'Fim',
  ].join('\n\n'), 'Alvo')
  await page.keyboard.down('Alt')
  await page.keyboard.press('ArrowDown')
  await expect(editor.locator('p')).toHaveText(['Vizinha', 'Alvo', 'Filha original', 'Extra', 'Fim'])
  const before = await columns(editor)
  const step = await indentStep(editor)
  expect(step).toBeGreaterThan(5)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.up('Alt')
  const after = await columns(editor)
  expect(after.map(row => row.name)).toEqual(before.map(row => row.name))
  for (const [i, row] of after.entries()) {
    const expected = before[i].x + (['Alvo', 'Filha original'].includes(row.name) ? step : 0)
    expect(Math.abs(row.x - expected), row.name).toBeLessThan(1)
  }
})
