import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const data = '<table><tr data-row-height="64"><th data-colwidth="128">Direito</th><th data-colwidth="82"></th>' +
  '<th data-colwidth="110"></th><th data-colwidth="146"></th></tr>' +
  ['Civil', 'Penal', 'Fiscal'].map((text, i) =>
    '<tr data-row-height="' + (48 + i * 12) + '"><td data-colwidth="128">' + text + '</td><td data-colwidth="82">' +
    (i + 1) + '</td><td data-colwidth="110">Notas</td><td data-colwidth="146">' + (i ? '' : 'Prova') + '</td></tr>').join('') + '</table>'

async function open(page: Page) {
  const id = await page.evaluate(async html => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Antes\n\n' + html + '\n\nDepois', (await api.readPage(id)).revision)
    return id
  }, data)
  await page.reload()
  const note = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const table = note.locator('table')
  const cells = table.locator('th,td')
  await expect(cells).toHaveCount(16)
  const save = async (value: string) => {
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).toContain(value)
    await page.reload()
    await expect(cells).toHaveCount(16)
  }
  return { note, table, cells, save }
}

const item = (page: Page, name: string) => page.locator('.popup').getByRole('button', { name, exact: true })
async function command(cell: Locator, name: string) {
  await cell.click({ button: 'right' })
  await item(cell.page(), name).click()
  return cell.page().getByRole('dialog')
}

async function edge(cell: Locator, axis: 'row' | 'column') {
  const { x, y, width, height } = (await cell.boundingBox())!
  await cell.page().mouse.click(x + (axis === 'row' ? 1 : width / 2), y + (axis === 'row' ? height / 2 : 1))
}

async function centerDelta(title: Locator, horizontal: boolean) {
  return title.evaluate((cell, horizontal) => {
    const range = document.createRange()
    range.selectNodeContents(cell.firstElementChild!)
    const text = range.getBoundingClientRect()
    const grid = cell.closest('table')!.getBoundingClientRect()
    return Math.abs(horizontal ? (grid.left + grid.right - text.left - text.right) / 2 :
      (grid.top + grid.bottom - text.top - text.bottom) / 2)
  }, horizontal)
}

test('o menu oculta e restaura as divisórias da tabela por direção, inclusive após reabrir', async ({ page }) => {
  const { table, cells, save } = await open(page)
  const first = cells.first(), cell = cells.nth(5)
  await command(cell, 'Ocultar divisórias entre linhas')
  await expect(table).toHaveAttribute('data-hidden-dividers', 'rows')
  await expect(first).toHaveCSS('border-bottom-style', 'none')
  await expect(cell).toHaveCSS('border-top-style', 'none')
  await expect(cell).toHaveCSS('border-right-style', 'solid')
  await command(first, 'Ocultar divisórias entre colunas')
  await expect(cell).toHaveCSS('border-right-style', 'none')
  await page.keyboard.press('Control+z')
  await expect(table).toHaveAttribute('data-hidden-dividers', 'rows')
  await page.keyboard.press('Control+y')
  await save('data-hidden-dividers="both"')
  await expect(table).toHaveCSS('border-top-style', 'solid')
  await expect(table).toHaveCSS('border-left-style', 'solid')
  await expect(cell).toHaveCSS('border-top-style', 'none')
  await expect(cell).toHaveCSS('border-left-style', 'none')
  await command(cell, 'Mostrar divisórias entre linhas')
  await expect(table).toHaveAttribute('data-hidden-dividers', 'columns')
  await expect(cell).toHaveCSS('border-top-style', 'solid')
  await command(cell, 'Mostrar divisórias entre colunas')
  await expect(table).not.toHaveAttribute('data-hidden-dividers')
  await expect(first).toHaveCSS('border-right-style', 'solid')
})

test('agrupa quatro colunas desiguais sem mesclar e revela as divisórias ao digitar', async ({ page }) => {
  const { note, table, cells, save } = await open(page)
  const first = cells.first()
  await edge(first, 'row')
  await expect(table.locator('.selectedCell')).toHaveCount(4)
  await command(first, 'Agrupar visualmente')
  const grouped = table.locator('[data-visual-group]')
  await expect(grouped).toHaveCount(4)
  await expect(table.locator('[colspan], [rowspan]')).toHaveCount(0)
  await note.getByText('Depois').click()
  await expect.poll(() => centerDelta(first, true)).toBeLessThan(2)
  await expect(first).toHaveCSS('border-right-style', 'hidden')
  await save('data-visual-group="h-')
  await expect(grouped).toHaveCount(4)
  await expect.poll(() => centerDelta(first, true)).toBeLessThan(2)
  await cells.nth(3).click()
  await expect(first).toHaveCSS('border-right-style', 'dotted')
  await page.keyboard.insertText('Novo')
  await expect(grouped).toHaveCount(0)
  await expect(first).toHaveText('Direito')
  await expect(cells.nth(3)).toHaveText('Novo')
  await page.keyboard.press('Control+z')
  await expect(grouped).toHaveCount(4)
  await expect(cells.nth(3)).toHaveText('')
  await command(cells.nth(3), 'Desagrupar visualmente')
  await expect(grouped).toHaveCount(0)
  await expect(first).toHaveCSS('border-right-style', 'solid')
  await edge(cells.nth(4), 'row')
  await cells.nth(4).click({ button: 'right' })
  await expect(item(page, 'Agrupar visualmente')).toBeDisabled()
})

test('título vertical centralizado nas quatro linhas preserva conteúdo, rotação e grade', async ({ page }) => {
  const { note, table, cells, save } = await open(page)
  const title = cells.nth(7)
  const dialog = await command(title, 'Bordas e orientação…')
  await dialog.getByLabel('Orientação do texto').selectOption('270')
  await dialog.getByRole('button', { name: 'Aplicar' }).click()
  await expect(title.locator('p')).toHaveCSS('writing-mode', 'vertical-rl')
  await expect(title.locator('p')).toHaveCSS('rotate', '180deg')
  await edge(cells.nth(3), 'column')
  await expect(table.locator('.selectedCell')).toHaveCount(4)
  await command(title, 'Agrupar visualmente')
  await note.getByText('Antes').click()
  await expect.poll(() => centerDelta(title, false)).toBeLessThan(3)
  await save('data-visual-group="v-')
  await expect(table.locator('[data-cell-rotation="270"]')).toHaveText('Prova')
  await expect.poll(() => centerDelta(title, false)).toBeLessThan(3)
})

test('combina os dois alinhamentos, personaliza bordas e colore uma coluna pela paleta rápida', async ({ page }) => {
  const { cells, table, save } = await open(page)
  const cell = cells.nth(4)
  await command(cell, 'Alinhar à direita')
  await command(cell, 'Alinhar à base')
  await expect(cell).toHaveCSS('vertical-align', 'bottom')
  await expect(cell.locator('p')).toHaveCSS('text-align', 'right')
  const dialog = await command(cell, 'Bordas e orientação…')
  await dialog.getByLabel('Bordas', { exact: false }).selectOption('custom')
  await dialog.getByLabel('Superior').uncheck()
  await dialog.getByRole('button', { name: 'Aplicar' }).click()
  await expect(cell).toHaveCSS('border-top-style', 'hidden')
  await expect(cell).toHaveCSS('border-bottom-style', 'solid')
  await command(cell, 'Fundo da tabela…')
  await dialog.getByLabel('Aplicar em').selectOption('columns')
  await dialog.getByRole('button', { name: 'Aplicar fundo menta' }).click()
  await expect(table.locator('[data-cell-ink]')).toHaveCount(4)
  await save('#c2e2d2')
  await expect(cell).toHaveCSS('vertical-align', 'bottom')
  await expect(cell.locator('p')).toHaveCSS('text-align', 'right')
  await expect(cell).toHaveCSS('border-top-style', 'hidden')
  await cell.click()
  const toolbar = page.getByRole('toolbar', { name: 'Formatação' })
  await toolbar.getByRole('button', { name: 'Alinhamento da célula' }).click()
  await item(page, 'Centralizar verticalmente').click()
  await expect(cell).toHaveCSS('vertical-align', 'middle')
  await page.keyboard.press('Control+z')
  await expect(cell).toHaveCSS('vertical-align', 'bottom')
  await command(cell, 'Alinhar ao topo')
  await expect(cell).toHaveCSS('vertical-align', 'top')
})

test('cola uma planilha dentro de uma célula sem apagar o texto nem alterar a grade externa', async ({ page, app }) => {
  const { cells, note } = await open(page)
  const source = '<table><tr><td valign="bottom" colspan="2">Janeiro</td></tr>' +
    '<tr><td><strong>Feira</strong></td><td>12</td></tr></table>'
  await app.evaluate(({ clipboard, ClipboardItem }, html) => clipboard.write([new ClipboardItem({
    'text/html': html, 'text/plain': 'Janeiro\t\nFeira\t12',
  })]), source)
  const insert = async () => {
    await command(cells.nth(4), 'Colar tabela')
    await item(page, 'Colar como tabela interna').click()
  }
  const inner = note.locator('table table')
  await insert()
  await expect(inner.locator('td')).toHaveText(['Janeiro', 'Feira', '12'])
  await expect(cells.nth(4).locator(':scope > p')).toHaveText('Civil')
  await expect(inner.locator('td').first()).toHaveCSS('vertical-align', 'bottom')
  await expect(inner.locator('strong')).toHaveText('Feira')
  await page.keyboard.press('Control+z')
  await expect(inner).toHaveCount(0)
  await expect(cells).toHaveCount(16)
  await insert()
  await expect(inner).toHaveCount(1)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Janeiro')
  await page.reload()
  await expect(inner.locator('td')).toHaveText(['Janeiro', 'Feira', '12'])
  await expect(cells.nth(4).locator(':scope > p')).toHaveText('Civil')
  await expect(inner.locator('[colspan="2"]')).toHaveText('Janeiro')
  await command(inner.locator('td').last(), 'Centralizar verticalmente')
  await expect(inner.locator('td').last()).toHaveCSS('vertical-align', 'middle')
  await expect(cells.nth(4)).toHaveCSS('vertical-align', 'top')
})

test('a colagem nativa preserva tabelas que já vieram aninhadas', async ({ page, app }) => {
  const { note } = await open(page)
  await app.evaluate(({ clipboard, ClipboardItem }) => clipboard.write([new ClipboardItem({
    'text/html': '<table><tr><td>Externa</td><td><table><tr><td>Interna</td></tr></table></td></tr></table>',
  })]))
  await note.getByText('Depois').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+v')
  await expect(note.locator('table table')).toHaveText('Interna')
  await expect(note.locator('table')).toHaveCount(3)
  await page.keyboard.press('Control+z')
  await expect(note.locator('table')).toHaveCount(1)
})
