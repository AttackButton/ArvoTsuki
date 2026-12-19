import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const content = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

function tableRoom(table: Locator) {
  return table.evaluate(element => {
    const wrapper = element.parentElement!
    const style = getComputedStyle(wrapper)
    return wrapper.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  })
}

async function openText(page: Page, markdown: string, pageZoom = 100) {
  await page.evaluate(async ({ markdown, pageZoom }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    await api.setPreferences({ pageZoom })
  }, { markdown, pageZoom })
  await page.reload()
  await expect(content(page)).toBeEditable()
}

async function insert(page: Page, rows: number, cols: number, header: boolean) {
  const dialog = page.getByRole('dialog', { name: 'Inserir tabela' })
  await dialog.getByLabel('Linhas', { exact: true }).fill(String(rows))
  await dialog.getByLabel('Colunas', { exact: true }).fill(String(cols))
  await dialog.getByLabel('Usar a primeira linha como cabeçalho').setChecked(header)
  await dialog.getByRole('button', { name: 'Inserir', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

async function dragEdge(page: Page, cell: Locator, amount: number, axis: 'width' | 'height') {
  await cell.scrollIntoViewIfNeeded()
  const rect = (await cell.boundingBox())!
  const x = rect.x + (axis === 'width' ? rect.width - 2 : rect.width / 2)
  const y = rect.y + (axis === 'height' ? rect.height - 2 : rect.height / 2)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + (axis === 'width' ? amount : 0), y + (axis === 'height' ? amount : 0), { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => Math.round((await cell.boundingBox())![axis] - rect[axis]))
    .toBeGreaterThan(amount - 6)
  expect((await cell.boundingBox())![axis] - rect[axis]).toBeLessThan(amount + 6)
}

async function paste(app: ElectronApplication, page: Page, text: string, html?: string) {
  await app.evaluate(({ clipboard, ClipboardItem }, { text, html }) => {
    const formats: Record<string, Blob> = { 'text/plain': new Blob([text], { type: 'text/plain' }) }
    if (html) formats['text/html'] = new Blob([html], { type: 'text/html' })
    return clipboard.write([new ClipboardItem(formats)])
  }, { text, html })
  await content(page).press('Control+v')
}

test('recuar uma tabela com medidas explícitas adapta as proporções e permite arrastar a divisória', async ({ page }) => {
  await openText(page, '<table><tr><td data-colwidth="160">Nome</td><td data-colwidth="480">Valor</td></tr></table>')
  const table = content(page).locator('table')
  const cells = table.locator('td')
  const setPageWidth = (width: number) => page.locator('.paper').evaluate((el, n) => { el.style.width = n + 'px' }, width)
  const visibleWidth = () => table.evaluate(el => el.getBoundingClientRect().width)
  const selectAllCells = async () => {
    await cells.first().click({ button: 'right' })
    await page.getByRole('button', { name: 'Selecionar tabela', exact: true }).click()
  }
  await setPageWidth(500)
  await expect.poll(visibleWidth).toBeGreaterThan(630)
  await selectAllCells()
  await page.keyboard.press('Tab')
  await expect(table).toHaveAttribute('data-table-indent', '1')
  await expect.poll(visibleWidth).toBeLessThan(500)
  const first = (await cells.first().boundingBox())!
  const second = (await cells.last().boundingBox())!
  expect(Math.abs(second.width / first.width - 3)).toBeLessThan(.03)
  await setPageWidth(360)
  await expect.poll(visibleWidth).toBeLessThan(360)
  await expect(cells.first()).toHaveAttribute('data-colwidth', '160')
  await cells.first().click()
  await dragEdge(page, cells.first(), 18, 'width')
  const savedWidth = Number(await cells.first().getAttribute('data-colwidth'))
  expect(savedWidth).toBeGreaterThan(160)
  await expect(cells.last()).toHaveAttribute('data-colwidth', '480')
  await selectAllCells()
  await page.keyboard.press('Shift+Tab')
  await expect(table).not.toHaveAttribute('data-table-indent')
  expect(Math.abs((await cells.first().boundingBox())!.width - savedWidth)).toBeLessThan(2)
})

test('cria uma única célula pela barra, arrasta as duas bordas com zoom e conserva o tamanho ao reabrir', async ({ page }) => {
  await openText(page, 'Introdução', 150)
  const body = content(page)
  await body.press('Control+End')
  await body.press('Enter')
  await page.getByRole('button', { name: 'Inserir tabela', exact: true }).click()
  await insert(page, 1, 1, false)
  const cell = body.locator('td')
  await expect(cell).toHaveCount(1)
  await page.keyboard.type('Uma ideia')
  await expect(cell).toHaveText('Uma ideia')
  await dragEdge(page, cell, 75, 'width')
  await dragEdge(page, cell, 45, 'height')
  const resized = (await cell.boundingBox())!
  await cell.click()
  await page.keyboard.press('Alt+Enter')
  await page.keyboard.type('Depois da tabela')
  await expect(body.locator(':scope > p').last()).toHaveText('Depois da tabela')
  await body.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Depois da tabela')
  await page.reload()
  await expect(cell).toHaveText('Uma ideia')
  const restored = (await cell.boundingBox())!
  expect(Math.abs(resized.width - restored.width)).toBeLessThan(2)
  expect(Math.abs(resized.height - restored.height)).toBeLessThan(2)
})

test('o menu contextual insere onde se clicou e edita a linha ou coluna da célula correta', async ({ page }) => {
  await openText(page, 'Antes\n\n\n\nDepois')
  const body = content(page)
  await body.press('Control+End')
  await body.locator('p').first().click({ button: 'right', position: { x: 1, y: 9 } })
  await page.getByRole('button', { name: 'Inserir tabela…', exact: true }).click()
  await insert(page, 2, 2, true)
  const table = body.locator('table')
  await expect(table.locator('th')).toHaveCount(2)
  await expect(body.locator(':scope > p').last()).toHaveText('Depois')
  await table.locator('td').first().click()
  await page.keyboard.type('Original')
  await table.locator('td').last().click({ button: 'right' })
  await page.getByRole('button', { name: 'Inserir coluna à direita', exact: true }).click()
  await expect(table.locator('td')).toHaveCount(3)
  await table.locator('td').first().click()
  await page.getByRole('button', { name: 'Opções da tabela' }).click()
  await page.getByRole('button', { name: 'Inserir linha abaixo', exact: true }).click()
  await expect(table.locator('tr')).toHaveCount(3)
  await expect(table.locator('tr').nth(1)).toContainText('Original')
  await body.press('Control+z')
  await expect(table.locator('tr')).toHaveCount(2)
})

test('colore a linha clicada, aplica um xadrez pela barra e reabre a tabela com a paleta escolhida', async ({ app, page }) => {
  await openText(page, '| A | B |\n| --- | --- |\n| C | D |\n| E | F |')
  const body = content(page)
  const rows = body.locator('tr')
  const cells = (row: number) => rows.nth(row).locator('th, td')
  const colors = page.getByRole('dialog', { name: 'Fundo da tabela' })
  const toolbarButton = page.getByRole('button', { name: 'Fundo da tabela', exact: true })
  const primary = 'rgb(49, 84, 109)'
  const secondary = 'rgb(194, 226, 210)'

  await cells(0).first().click()
  await cells(2).last().click({ button: 'right' })
  await page.getByRole('button', { name: 'Fundo da tabela…', exact: true }).click()
  await colors.getByLabel('Aplicar em').selectOption('rows')
  await colors.getByLabel('Cor principal', { exact: true }).fill('#31546d')
  await colors.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(cells(2).first()).toHaveCSS('background-color', primary)
  await expect(cells(2).last()).toHaveCSS('background-color', primary)
  await expect(cells(1).first()).not.toHaveCSS('background-color', primary)
  await body.press('Control+z')
  await expect(cells(2).first()).not.toHaveCSS('background-color', primary)

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(640, 480))
  await toolbarButton.click()
  await colors.getByLabel('Aplicar em').selectOption('checkerboard')
  await expect(colors.getByRole('button', { name: 'Aplicar', exact: true })).toBeInViewport()
  expect(await colors.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(colors.getByLabel('Cor principal', { exact: true })).toHaveValue('#31546d')
  await colors.getByLabel('Cor alternada', { exact: true }).fill('#c2e2d2')
  await colors.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(cells(0).first()).toHaveCSS('background-color', primary)
  await expect(cells(0).last()).toHaveCSS('background-color', secondary)
  await expect(cells(1).first()).toHaveCSS('background-color', secondary)
  await expect(cells(1).last()).toHaveCSS('background-color', primary)
  await body.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('#c2e2d2')
  await page.reload()
  await expect(cells(0).last()).toHaveCSS('background-color', secondary)

  await cells(0).first().click()
  await toolbarButton.click()
  await colors.getByLabel('Aplicar em').selectOption('alternateColumns')
  await expect(colors.getByLabel('Cor alternada', { exact: true })).toHaveValue('#c2e2d2')
  await colors.getByLabel('Aplicar em').selectOption('header')
  await colors.getByRole('button', { name: 'Remover cor' }).click()
  await expect(cells(0).last()).not.toHaveCSS('background-color', secondary)
  await expect(cells(1).first()).toHaveCSS('background-color', secondary)

  await cells(1).last().click()
  await cells(2).last().click({ modifiers: ['Shift'] })
  await expect(body.locator('.selectedCell')).toHaveCount(2)
  await toolbarButton.click()
  await colors.getByLabel('Cor principal', { exact: true }).fill('#fff099')
  await colors.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(body.locator('.selectedCell')).toHaveCount(2)
  await expect(cells(1).last()).toHaveCSS('background-color', 'rgb(255, 240, 153)')
  await expect(cells(2).last()).toHaveCSS('background-color', 'rgb(255, 240, 153)')
  await expect(cells(2).first()).toHaveCSS('background-color', primary)
})

test('converte texto alinhado de PDF pelo menu da nota, permite cancelar e desfazer', async ({ app, page }) => {
  await openText(page, 'Antes\n\nDepois')
  const body = content(page)
  const dialog = page.getByRole('dialog', { name: 'Colar como tabela' })
  const input = dialog.getByRole('textbox', { name: 'Cole o texto da tabela' })
  const convert = async () => {
    await page.getByRole('button', { name: 'Colar tabela', exact: true }).click()
    await page.getByRole('button', { name: 'Converter texto em tabela…', exact: true }).click()
  }
  const insertButton = dialog.getByRole('button', { name: 'Inserir', exact: true })
  await body.locator('p').first().click()
  await body.press('End')
  await body.press('Enter')
  await body.press('Shift+F10')
  await convert()
  await expect(input).toBeFocused()
  await input.fill('Um parágrafo de texto.')
  await expect(insertButton).toBeDisabled()
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(body.locator('table')).toHaveCount(0)

  await body.press('Shift+F10')
  await convert()
  const pdfText = 'Produto    Quantidade\nCaneta     12\nCaderno    5'
  await app.evaluate(({ clipboard }, value) => clipboard.writeText(value), pdfText)
  await page.keyboard.press('Control+v')
  await expect(input).toHaveValue(pdfText)
  await expect(dialog.getByRole('status')).toHaveText('3 linhas × 2 colunas')
  await insertButton.click()
  const table = body.locator('table')
  await expect(table.locator('tr').nth(1).locator('th, td')).toHaveText(['Caneta', '12'])
  await expect(body.locator(':scope > p').first()).toHaveText('Antes')
  await expect(body.locator(':scope > p').last()).toHaveText('Depois')
  await table.locator('tr').nth(1).locator('td,th').first().click({ button: 'right' })
  await convert()
  await input.fill('X\tY\n1\t2')
  await expect(dialog.getByRole('status')).toHaveText('2 linhas × 2 colunas')
  await insertButton.click()
  await expect(table).toHaveCount(1)
  await expect(table.locator('tr').last().locator('th, td')).toHaveText(['1', '2'])
  await body.press('Control+z')
  await expect(table.locator('tr')).toHaveCount(3)
  await expect(table.locator('tr').last().locator('th, td')).toHaveText(['Caderno', '5'])
  await body.press('Control+z')
  await expect(table).toHaveCount(0)
  await expect(body.locator(':scope > p').last()).toHaveText('Depois')
})

test('a colagem nativa recebe HTML de página e Markdown com cabeçalho, mantendo o texto e a formatação das células', async ({ app, page }) => {
  await openText(page, 'Anotações')
  const body = content(page)
  await body.press('Control+End')
  await body.press('Enter')
  await paste(app, page, 'Unidade\tValor\nTeste\t8', '<p>Medidas coletadas</p><table><thead><tr><th>Unidade</th><th>Valor</th></tr></thead><tbody><tr><td><strong>Teste</strong></td><td>8</td></tr></tbody></table><p>Rodapé</p>')
  await expect(body.locator('table strong')).toHaveText('Teste')
  await expect(body).toContainText('Medidas coletadas')
  await expect(body.locator(':scope > p').last()).toHaveText('Rodapé')
  await body.press('Control+End')
  await body.press('Enter')
  await paste(app, page, '| Caderno |\n| --- |\n| Direito |')
  await expect(body.locator('table')).toHaveCount(2)
  await expect(body.locator('table').last().locator('td')).toHaveText('Direito')
  await body.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Direito')
  await page.reload()
  await expect(body.locator('table')).toHaveCount(2)
  await expect(body.locator('table').first().locator('strong')).toHaveText('Teste')
})

test('a tabela HTML na fonte copiada do Joplin mantém percentuais e alturas ao colar com zoom', async ({ app, page }) => {
  await openText(page, 'Antes', 150)
  const editor = content(page)
  await editor.press('Control+End')
  await editor.press('Enter')
  const tableSource = '<div class="joplin-table-wrapper"><table style="width:100.048%; height:400px"><tbody>' +
    '<tr style="height:77.23px"><td style="width:12.5%">A</td><td style="width:37.5%">B</td><td style="width:25%">C</td></tr>' +
    '<tr style="height:101.23px"><td>D</td><td>E</td><td>F</td></tr></tbody></table></div>'
  await paste(app, page, tableSource)
  const table = editor.locator('table')
  await expect(table.locator('td')).toHaveText(['A', 'B', 'C', 'D', 'E', 'F'])
  const rows = table.locator('tr')
  await expect(rows.first()).toHaveAttribute('data-row-height', '77')
  await expect(rows.last()).toHaveAttribute('data-row-height', '101')
  const widths = () => rows.first().locator('td').evaluateAll(cells => cells.map(cell => Number(cell.getAttribute('data-colwidth'))))
  const original = await widths()
  const room = await tableRoom(table)
  expect(Math.abs(original.reduce((a, b) => a + b) - room)).toBeLessThan(10)
  expect(Math.abs(original[1] - 3 * original[0])).toBeLessThan(4)
  expect(Math.abs(original[2] - 2 * original[0])).toBeLessThan(3)
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('data-row-height="101"')
  await page.reload()
  await expect(table.locator('tr').last()).toHaveAttribute('data-row-height', '101')
  expect(await widths()).toEqual(original)
})

test('a cópia nativa de uma tabela estilizada no navegador preserva a razão das colunas e cabe na nota', async ({ page }) => {
  await openText(page, 'Pesquisa')
  const editor = content(page)
  // A rendered web selection can carry computed widths even when the source
  // uses an external class and its table has no inline dimensions.
  await page.evaluate(() => {
    const sample = document.createElement('section')
    sample.id = 'origem-html'
    sample.tabIndex = 0
    sample.innerHTML = '<style>#origem-html table{width:1600px;table-layout:fixed;border-collapse:collapse}' +
      '#origem-html td:first-child{width:25%} #origem-html td:last-child{width:75%} #origem-html tr{height:68px}</style>' +
      '<table><tbody><tr><td>Item</td><td><strong>Explicação</strong></td></tr></tbody></table>'
    document.body.append(sample)
    sample.focus()
    const range = document.createRange()
    range.selectNode(sample.querySelector('table')!)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
  })
  await page.keyboard.press('Control+c')
  await page.evaluate(() => document.getElementById('origem-html')!.remove())
  await editor.press('Control+End')
  await editor.press('Enter')
  await editor.press('Control+v')
  const table = editor.locator('table')
  await expect(table.locator('td strong')).toHaveText('Explicação')
  const sizes = await table.locator('td').evaluateAll(cells => cells.map(cell => cell.getBoundingClientRect().width))
  expect(Math.abs(sizes[1] / sizes[0] - 3)).toBeLessThan(0.08)
  const available = await tableRoom(table)
  expect(sizes[0] + sizes[1]).toBeLessThanOrEqual(available + 1)
  expect(sizes[0] + sizes[1]).toBeGreaterThan(available - 10)
  await expect(table.locator('tr')).toHaveAttribute('data-row-height', '68')
})

test('se o HTML fornece apenas a largura total, as colunas ainda acompanham o conteúdo', async ({ page, app }) => {
  await openText(page, 'Tabela')
  const editor = content(page)
  await editor.press('Control+End')
  await editor.press('Enter')
  await paste(app, page, 'ID e descrição', '<table width="420"><tr><th>ID</th><th>Descrição</th></tr>' +
    '<tr><td>1</td><td>Observações sobre a execução e os responsáveis por cada atividade.</td></tr></table>')
  const table = editor.locator('table')
  const columns = table.locator('th')
  await expect(columns).toHaveCount(2)
  const checkWidth = async () => {
    expect(Math.abs((await table.boundingBox())!.width - 420)).toBeLessThan(2)
    expect((await columns.last().boundingBox())!.width).toBeGreaterThan(2 * (await columns.first().boundingBox())!.width)
  }
  await checkWidth()
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('420')
  await page.reload()
  await expect(columns).toHaveCount(2)
  await checkWidth()
  await dragEdge(page, columns.first(), 35, 'width')
  await editor.press('Control+z')
  await checkWidth()
})

test('tabela de chat copiada em Markdown distribui a largura pelo conteúdo e continua em GFM', async ({ app, page }) => {
  await openText(page, 'Resposta')
  const editor = content(page)
  await editor.press('Control+End')
  await editor.press('Enter')
  await paste(app, page, '| ID | Descrição |\n| --- | --- |\n| 4 | Uma explicação longa sobre a organização de todas as anotações desta semana. |')
  const columns = editor.locator('table th')
  await expect(columns).toHaveCount(2)
  const widths = () => columns.evaluateAll(cells => cells.map(cell => cell.getBoundingClientRect().width))
  const original = await widths()
  expect(original[1]).toBeGreaterThan(2 * original[0])
  await editor.press('Control+s')
  const saved = () => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })
  await expect.poll(saved).toMatch(/^\|[^\n]*Descrição/m)
  expect(await saved()).not.toContain('data-colwidth')
  await page.reload()
  await expect(columns).toHaveCount(2)
  expect(await widths()).toEqual(original)
  await dragEdge(page, columns.first(), 48, 'width')
  expect(Math.abs((await widths())[1] - original[1])).toBeLessThan(2)
  await editor.press('Control+z')
  expect(await widths()).toEqual(original)
})

test('colar linhas inteiras sobre uma tabela existente traz as alturas e permite desfazer', async ({ page, app }) => {
  await openText(page, '| A | B |\n| --- | --- |\n| Um | Dois |')
  const editor = content(page)
  const rows = editor.locator('tr')
  await rows.first().locator('th').first().click()
  await paste(app, page, 'Primeira\tSegunda\nTerceira\tQuarta', '<table>' +
    '<tr style="height:70px"><td>Primeira</td><td>Segunda</td></tr>' +
    '<tr style="height:90px"><td>Terceira</td><td>Quarta</td></tr></table>')
  await expect(editor.locator('table')).toHaveCount(1)
  await expect(rows.first()).toContainText('Primeira')
  await expect(rows.first()).toHaveAttribute('data-row-height', '70')
  await expect(rows.last()).toHaveAttribute('data-row-height', '90')
  await editor.press('Control+z')
  await expect(rows.first().locator('th')).toHaveText(['A', 'B'])
  await expect(rows.first()).not.toHaveAttribute('data-row-height')
  await expect(rows.last().locator('td')).toHaveText(['Um', 'Dois'])
})

test('arrastar as divisórias internas ajusta a coluna inteira e apenas a linha escolhida', async ({ page }) => {
  await openText(page, '| Letra | Número |\n| --- | --- |\n| A | 1 |\n| B | 2 |')
  const table = content(page).locator('table')
  const row = table.locator('tr').nth(1)
  const target = row.locator('td').first()
  const neighbor = row.locator('td').nth(1)
  const lastRow = table.locator('tr').last()
  const neighborBox = (await neighbor.boundingBox())!
  const lastBox = (await lastRow.boundingBox())!
  await dragEdge(page, target, 55, 'width')
  const columnWidth = (await target.boundingBox())!.width
  expect(Math.abs((await table.locator('th').first().boundingBox())!.width - columnWidth)).toBeLessThan(2)
  expect(Math.abs((await neighbor.boundingBox())!.width - neighborBox.width)).toBeLessThan(2)
  await dragEdge(page, target, 35, 'height')
  expect(Math.abs((await lastRow.boundingBox())!.height - lastBox.height)).toBeLessThan(2)
})

test('centraliza e alinha à direita dentro das células ao mover um item de lista pela tabela GFM', async ({ page }) => {
  await openText(page, '- Antes\n\n| Centro | Valor |\n| :---: | ---: |\n| XX | 31 |\n\nDepois')
  const body = content(page)
  const cells = body.locator('td')
  await expect(cells).toHaveCount(2)
  const margins = await cells.evaluateAll(cells => cells.map(cell => {
    const range = document.createRange()
    range.selectNodeContents(cell.querySelector('p')!)
    const text = range.getBoundingClientRect(), bounds = cell.getBoundingClientRect()
    return { left: text.left - bounds.left, right: bounds.right - text.right }
  }))
  expect(Math.abs(margins[0].left - margins[0].right)).toBeLessThan(2)
  expect(margins[1].right).toBeGreaterThan(0)
  expect(margins[1].right).toBeLessThan(margins[1].left)
  await body.getByText('Antes', { exact: true }).click()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(body.locator(':scope > :first-child')).toContainText('Centro')
  await expect(body.locator(':scope > :nth-child(2) li')).toHaveText('Antes')
  await body.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toMatch(/^\|[^\n]*Centro/)
  await page.reload()
  await expect(cells).toHaveText(['XX', '31'])
  await expect(cells.last()).toHaveAttribute('align', 'right')
})
