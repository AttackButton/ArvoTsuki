import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const sampleTable = '<table>' +
  '<tr><th data-colwidth="160">Matéria</th><th data-colwidth="92">Página</th></tr>' +
  '<tr data-row-height="61"><td data-colwidth="160"><strong>Arte</strong></td><td data-colwidth="92">10</td></tr>' +
  '<tr><td data-colwidth="160">Música</td><td data-colwidth="92">8</td></tr>' +
  '<tr data-row-height="52"><td data-colwidth="160">Arte</td><td data-colwidth="92">2</td></tr>' +
  '</table>'

async function seedTable(page: Page, html = sampleTable) {
  await page.evaluate(async html => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const markdown = 'Antes\n\n' + html + '\n\nDepois'
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, html)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const tables = editor.locator('table')
  const table = tables.first()
  const rows = table.locator('tr')
  const first = table.locator('td').first()
  await first.click()
  return { editor, tables, table, rows, first }
}

async function command(cell: Locator, name: string, more = false) {
  const menu = cell.page().locator('.popup')
  await cell.click({ button: 'right' })
  if (more) await menu.getByRole('button', { name: 'Mais ações da tabela' }).click()
  await menu.getByRole('button', { name, exact: true }).click()
  return cell.page().getByRole('dialog')
}

async function alternateRows(cell: Locator) {
  const dialog = await command(cell, 'Selecionar linhas ou colunas…')
  await dialog.getByLabel('Padrão').selectOption('odd')
  await expect(dialog.getByRole('status')).toContainText('2 linhas')
  await dialog.getByRole('button', { name: 'Selecionar', exact: true }).click()
}

test('sem seleção, o menu da célula agrupa as cópias e a colagem e permite copiar a tabela inteira', async ({ page, app }) => {
  const { first, table } = await seedTable(page)
  const menu = page.getByRole('group', { name: 'Opções da nota' })
  await first.click({ button: 'right' })
  const labels = ['Inserir parágrafo acima da tabela', 'Inserir parágrafo abaixo da tabela',
    'Copiar conteúdo da célula', 'Copiar conteúdo sem marcadores', 'Copiar tabela inteira', 'Colar', 'Opções de colagem']
  for (const [index, label] of labels.entries())
    await expect(menu.getByRole('button').nth(index)).toHaveAccessibleName(label)
  const content = menu.getByRole('button', { name: 'Copiar conteúdo da célula', exact: true })
  await expect(content).toBeEnabled()
  await expect(content.locator('kbd')).toHaveText('Ctrl+C')
  await expect(menu.getByRole('button', { name: 'Copiar', exact: true })).toHaveCount(0)
  await expect(menu.getByRole('button', { name: 'Criar tabela a partir da seleção…' })).toBeDisabled()
  await menu.getByRole('button', { name: 'Copiar tabela inteira', exact: true }).click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Matéria\tPágina\nArte\t10\nMúsica\t8\nArte\t2')
  await expect(table.locator('.selectedCell')).toHaveCount(0)
})

test('Ctrl+C e o menu copiam os parágrafos e a quebra da célula com formatação, sem a tabela', async ({ page, app }) => {
  const { first, table } = await seedTable(page, '<table><tr>' +
    '<td><p><strong>Primeira</strong><br>continua</p><p><em>Segunda</em></p></td>' +
    '<td>Vizinha</td><td></td></tr></table>')
  await expect(first.locator('p')).toHaveCount(2)
  const clipboard = () => app.evaluate(({ clipboard }) => clipboard.readText())
  for (const method of ['Ctrl+C', 'Editar', 'menu']) {
    await app.evaluate(({ clipboard }) => clipboard.clear())
    if (method === 'Ctrl+C') {
      await first.locator('strong').click()
      await page.keyboard.press('Control+c')
    } else if (method === 'Editar') {
      await page.getByRole('button', { name: 'Editar', exact: true }).click()
      const edit = page.getByRole('group', { name: 'Editar', exact: true })
      await edit.getByRole('button', { name: 'Copiar', exact: true }).click()
    } else await command(first.locator('em'), 'Copiar conteúdo da célula')
    await expect.poll(clipboard).toBe('Primeira\ncontinua\nSegunda')
    const html = await app.evaluate(async ({ clipboard }) => (await (await clipboard.read())[0].getType('text/html')).text())
    expect(html.match(/<p\b/g)).toHaveLength(2)
    expect(html).toMatch(/<strong\b[^>]*>Primeira<\/strong>/)
    expect(html).toMatch(/<br\b[^>]*>continua/)
    expect(html).toMatch(/<em\b[^>]*>Segunda<\/em>/)
    expect(html).not.toMatch(/<(table|tr|td|th)\b|Vizinha/i)
  }

  const empty = table.locator('td').last()
  await empty.click()
  await app.evaluate(({ clipboard }) => clipboard.writeText('Anterior'))
  await page.keyboard.press('Control+c')
  expect(await clipboard()).toBe('Anterior')
  await empty.click({ button: 'right' })
  const menu = page.locator('.popup')
  await expect(menu.getByRole('button', { name: 'Copiar conteúdo da célula' })).toBeDisabled()
  await expect(menu.getByRole('button', { name: 'Copiar tabela inteira' })).toBeEnabled()
})

test('Copiar seleção em uma célula respeita o trecho de texto marcado', async ({ page, app }) => {
  const { table } = await seedTable(page)
  await table.getByText('Música', { exact: true }).click()
  await page.keyboard.press('Home')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Mús')
  const point = await page.evaluate(() => {
    const box = getSelection()!.getRangeAt(0).getBoundingClientRect()
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
  })
  await page.mouse.click(point.x, point.y, { button: 'right' })
  const copy = page.locator('.popup').getByRole('button', { name: 'Copiar seleção', exact: true })
  await expect(copy).toBeEnabled()
  await copy.click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Mús')
})

test('cria cópia compacta das linhas alternadas com cabeçalho, dimensões opcionais e espaço extra', async ({ page, app }) => {
  const { editor, first, table, tables } = await seedTable(page)
  await alternateRows(first)
  await expect(table.locator('.selectedCell')).toHaveCount(4)
  const clipboard = () => app.evaluate(({ clipboard }) => clipboard.readText())
  await page.keyboard.press('Control+c')
  await expect.poll(clipboard).toBe('Arte\n10\nArte\n2')
  await first.click({ button: 'right' })
  await page.locator('.popup').getByRole('button', { name: 'Copiar tabela inteira', exact: true }).click()
  await expect.poll(clipboard).toBe('Matéria\tPágina\nArte\t10\nMúsica\t8\nArte\t2')
  await expect(table.locator('.selectedCell')).toHaveCount(4)
  await first.click({ button: 'right' })
  await page.locator('.popup').getByRole('button', { name: 'Copiar seleção como tabela', exact: true }).click()
  await expect.poll(clipboard).toBe('Arte\t10\nArte\t2')
  await expect(table.locator('.selectedCell')).toHaveCount(4)
  const copy = tables.last()
  for (const keep of [true, false]) {
    const dialog = await command(table.locator('td').last(), 'Criar tabela a partir da seleção…')
    await expect(dialog.getByLabel('Preservar larguras e alturas')).toBeChecked()
    await expect(dialog.getByLabel('Repetir cabeçalho')).not.toBeChecked()
    await dialog.getByLabel('Repetir cabeçalho').check()
    await expect(dialog.getByLabel('Linhas', { exact: true })).toHaveValue('3')
    await dialog.getByLabel('Preservar larguras e alturas').setChecked(keep)
    await dialog.getByLabel('Linhas', { exact: true }).fill('4')
    await dialog.getByRole('button', { name: 'Criar tabela' }).click()
    await expect(tables).toHaveCount(2)
    await expect(copy.locator('td')).toHaveText(['Arte', '10', 'Arte', '2', '', ''])
    await expect(copy.locator('strong')).toHaveText('Arte')
    expect(await copy.locator('tr').nth(1).getAttribute('data-row-height')).toBe(keep ? '61' : null)
    expect(await copy.locator('th').first().getAttribute('data-colwidth')).toBe(keep ? '160' : null)
    await editor.press('Control+z')
    await expect(tables).toHaveCount(1)
    await expect(table.locator('td')).toHaveText(['Arte', '10', 'Música', '8', 'Arte', '2'])
    if (keep) await alternateRows(first)
  }
})

test('confirma uma exclusão de linhas apenas se houver conteúdo, permite cancelar, desfazer e desativar a pergunta', async ({ page }) => {
  const { first, rows, table, editor } = await seedTable(page)
  await alternateRows(first)
  let dialog = await command(first, 'Excluir 2 linhas')
  await expect(dialog).toContainText('4 células')
  await page.keyboard.press('Escape')
  await expect(rows).toHaveCount(4)
  dialog = await command(first, 'Excluir 2 linhas')
  await dialog.getByRole('button', { name: 'Excluir 2 linhas' }).click()
  await expect(table.locator('td')).toHaveText(['Música', '8'])
  await editor.press('Control+z')
  await expect(rows).toHaveCount(4)
  await first.click()
  await page.keyboard.press('Control+Enter')
  await expect(rows).toHaveCount(5)
  await command(rows.nth(2).locator('td').first(), 'Excluir linha')
  await expect(rows).toHaveCount(4)
  await expect(dialog).toHaveCount(0)
  await command(first, 'Selecionar tabela')
  await page.keyboard.press('Delete')
  await expect(dialog).toHaveAccessibleName('Excluir tabela?')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const pref = dialog.getByRole('switch', { name: /Confirmar exclusão de tabelas/ })
  await expect(pref).toBeChecked()
  await pref.uncheck()
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(dialog).toHaveCount(0)
  await command(first, 'Excluir tabela')
  await expect(table).toHaveCount(0)
  await editor.press('Control+z')
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(1)).toHaveAttribute('data-row-height', '61')
})

test('altera medidas e conteúdo em lote e ordena sem perder o cabeçalho nem as marcas', async ({ page }) => {
  const { first, table, rows, editor } = await seedTable(page)
  await alternateRows(first)
  const dialog = await command(first, 'Redimensionar…', true)
  await dialog.getByLabel('Altura mínima em px').fill('85')
  await dialog.getByRole('button', { name: 'Aplicar' }).click()
  for (const i of [1, 3]) await expect(rows.nth(i)).toHaveAttribute('data-row-height', '85')
  await expect(rows.nth(2)).not.toHaveAttribute('data-row-height')
  await command(first, 'Editar células…', true)
  await dialog.getByLabel('Substituir conteúdo por').fill('ver')
  await dialog.getByRole('button', { name: 'Aplicar' }).click()
  await expect(table.locator('td')).toHaveText(['ver', 'ver', 'Música', '8', 'ver', 'ver'])
  await editor.press('Control+z')
  await command(first, 'Ordenar tabela…', true)
  await dialog.getByRole('button', { name: /Adicionar critério/ }).click()
  await dialog.getByLabel('Tipo').last().selectOption('number')
  await dialog.getByRole('button', { name: 'Ordenar', exact: true }).click()
  await expect(table.locator('td')).toHaveText(['Arte', '2', 'Arte', '10', 'Música', '8'])
  await expect(rows.nth(2).locator('strong')).toHaveText('Arte')
  await editor.press('Control+z')
  await expect(rows.nth(1).locator('strong')).toHaveText('Arte')
})

test('copiar pelo menu e recortar pelo teclado usam somente as colunas escolhidas', async ({ app, page }) => {
  const { first, table, editor } = await seedTable(page)
  const dialog = await command(first, 'Selecionar linhas ou colunas…')
  await dialog.getByLabel('Aplicar em').selectOption('column')
  await dialog.getByLabel('Padrão').selectOption('even')
  await dialog.getByRole('button', { name: 'Selecionar', exact: true }).click()
  await table.locator('td').last().click({ button: 'right' })
  await page.locator('.popup').getByRole('button', { name: 'Copiar seleção como tabela', exact: true }).click()
  const clipboard = () => app.evaluate(({ clipboard }) => clipboard.readText())
  await expect.poll(clipboard).toBe('Página\n10\n8\n2')
  await page.keyboard.press('Control+x')
  await expect.poll(clipboard).toBe('Página\n10\n8\n2')
  await expect(table.locator('td')).toHaveText(['Arte', '', 'Música', '', 'Arte', ''])
  await editor.press('Control+z')
  await expect(table.locator('td')).toHaveText(['Arte', '10', 'Música', '8', 'Arte', '2'])
})

test('subdivide uma célula e separa a grade na linha clicada com repetição opcional do cabeçalho', async ({ page }) => {
  const { editor, tables, table, first, rows } = await seedTable(page)
  const dialog = await command(first, 'Subdividir…', true)
  await expect(dialog.getByRole('status')).toContainText('5 linhas × 3 colunas')
  await dialog.getByRole('button', { name: 'Subdividir', exact: true }).click()
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(1).locator('td')).toHaveText(['Arte', '', '10'])
  await expect(rows.nth(2).locator('td')).toHaveText(['', '', ''])
  await expect(rows.first().locator('th')).toHaveText(['Matéria', '', 'Página'])
  await expect(table.locator('[rowspan], [colspan]')).toHaveCount(0)
  await expect(table.locator('td,th')).toHaveCount(15)
  await editor.press('Control+z')
  await expect(rows).toHaveCount(4)
  await command(rows.nth(2).locator('td').first(), 'Dividir tabela aqui…', true)
  await expect(dialog.getByLabel('Repetir cabeçalho')).toBeChecked()
  await dialog.getByRole('button', { name: 'Dividir', exact: true }).click()
  await expect(tables).toHaveCount(2)
  await expect(table.locator('td')).toHaveText(['Arte', '10'])
  await expect(tables.last().locator('th')).toHaveText(['Matéria', 'Página'])
  await expect(tables.last().locator('td')).toHaveText(['Música', '8', 'Arte', '2'])
  await editor.press('Control+z')
  await expect(tables).toHaveCount(1)
  await expect(rows).toHaveCount(4)
})

test('converte só após revisar as mesclas, permite desfazer e mantém a grade regular ao reabrir', async ({ page }) => {
  const { first, table, editor } = await seedTable(page, '<table>' +
    '<tr><th colspan="2"><strong>Título</strong></th><th>C</th></tr>' +
    '<tr><td rowspan="2" style="background-color:#315b78">D</td><td>E</td><td>F</td></tr>' +
    '<tr><td>G</td><td>H</td></tr></table>')
  const merged = table.locator('[colspan], [rowspan]')
  const dialog = await command(first, 'Converter em grade regular…', true)
  await expect(dialog).toHaveAccessibleName('Converter em grade regular')
  await expect(dialog.getByRole('status')).toHaveText('3 × 3 · 2 células mescladas')
  const values = ['Título', '', 'C', 'D', 'E', 'F', '', 'G', 'H']
  await expect(dialog.locator('td')).toHaveText(values)
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(merged).toHaveCount(2)
  await command(first, 'Converter em grade regular…', true)
  await dialog.getByRole('button', { name: 'Converter', exact: true }).click()
  await expect(merged).toHaveCount(0)
  await expect(table.locator('th,td')).toHaveText(values)
  await editor.press('Control+z')
  await expect(merged).toHaveCount(2)
  await editor.press('Control+y')
  await expect(merged).toHaveCount(0)
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    const { markdown } = await api.readPage((await api.preferences()).lastPageId!)
    return /\b(?:rowspan|colspan)=/.test(markdown)
  })).toBe(false)
  await page.reload()
  await expect(table.locator('th,td')).toHaveText(values)
  await expect(table.locator('strong')).toHaveText('Título')
  await expect(table.locator('td').nth(3)).toHaveCSS('background-color', 'rgb(49, 91, 120)')
})

const square = '<table><tr><td>A</td><td>B</td><td>C</td></tr>' +
  '<tr><td>D</td><td>E</td><td>F</td></tr><tr><td>G</td><td>H</td><td>I</td></tr></table>'

test('após inverter a seleção, a prévia mantém o alinhamento ou agrupa as células à esquerda', async ({ page }) => {
  const { editor, table, tables } = await seedTable(page, square)
  const middle = table.locator('td').nth(4)
  const selected = table.locator('.selectedCell')
  for (const [invert, size, expected] of [
    [false, 'full', ['', '', '', '', 'E', '', '', '', '']],
    [false, 'compact', ['E']],
    [true, 'full', ['A', 'B', 'C', 'D', '', 'F', 'G', 'H', 'I']],
    [true, 'compact', ['A', 'B', 'C', 'D', '', 'F', 'G', 'H', 'I']],
    [true, 'packed', ['A', 'B', 'C', 'D', 'F', '', 'G', 'H', 'I']],
  ] as const) {
    await middle.click()
    await page.keyboard.press('Control+Shift+t')
    await expect(selected).toHaveText(['E'])
    if (invert) {
      await page.keyboard.press('Control+i')
      await expect(selected).toHaveText([...'ABCDFGHI'])
    }
    const dialog = await command(selected.first(), 'Criar tabela a partir da seleção…')
    await expect(dialog.getByLabel('Copiar conteúdo de')).toHaveCount(0)
    await dialog.getByLabel('Tamanho da grade').selectOption(size)
    await expect(dialog.locator('td')).toHaveText([...expected])
    await dialog.getByRole('button', { name: 'Criar tabela' }).click()
    await expect(tables).toHaveCount(2)
    await expect(table.locator('td')).toHaveText([...'ABCDEFGHI'])
    await expect(tables.last().locator('td')).toHaveText([...expected])
    if (size === 'packed') {
      await editor.press('Control+s')
      await expect.poll(() => page.evaluate(async () => {
        const api = window.desktop
        const { markdown } = await api.readPage((await api.preferences()).lastPageId!)
        return markdown.match(/F/g)?.length
      })).toBe(2)
      await page.reload()
      await expect(tables.last().locator('td')).toHaveText([...expected])
    } else {
      await editor.press('Control+z')
      await expect(tables).toHaveCount(1)
    }
  }
})

test('Delete e Apagar conteúdo mantêm a grade, a área de transferência e o desfazer', async ({ page, app }) => {
  const { editor, table, first, tables } = await seedTable(page, square)
  await app.evaluate(({ clipboard }) => clipboard.writeText('Anterior'))
  for (const menu of [false, true]) {
    await first.click()
    if (menu) await alternateRows(first)
    else await table.locator('td').nth(4).click({ modifiers: ['Shift'] })
    if (menu) await command(first, 'Apagar conteúdo das células')
    else await page.keyboard.press('Delete')
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Anterior')
    await expect(tables).toHaveCount(1)
    await expect(table.locator('td')).toHaveText(menu ? ['', '', '', 'D', 'E', 'F', '', '', ''] : ['', '', 'C', '', '', 'F', 'G', 'H', 'I'])
    await page.keyboard.press('Control+c')
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Anterior')
    await editor.press('Control+z')
    await expect(table.locator('td')).toHaveText([...'ABCDEFGHI'])
  }
})

test('cola o conteúdo de várias células com a hierarquia original ou apenas com recuos', async ({ page, app }) => {
  const { editor, table, first } = await seedTable(page, '<table><tr>' +
    '<td><ol start="7"><li data-task-checked="true"><p><strong>Pai</strong></p>' +
    '<ul><li data-marker-style="square"><p>Filho</p></li></ul></li></ol></td>' +
    '<td><p data-indent="2"><em>Detalhe</em></p></td><td>Fora</td></tr></table>')
  for (const markers of [true, false]) {
    await first.locator('strong').click()
    await table.locator('em').click({ modifiers: ['Shift'] })
    await expect(table.locator('.selectedCell')).toHaveCount(2)
    if (markers) await page.keyboard.press('Control+c')
    else await command(table.locator('em'), 'Copiar conteúdo sem marcadores')
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText()))
      .toBe(markers ? '7. [x] Pai\n  ▪ Filho\n    Detalhe' : 'Pai\n  Filho\n    Detalhe')
    await editor.getByText('Depois', { exact: true }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Control+v')
    await expect(table).toHaveCount(1)
    await expect(editor.locator(':scope > p[data-indent="2"] em')).toHaveText('Detalhe')
    if (markers) {
      await expect(editor.locator(':scope > ol li[data-task-checked="true"] ul li')).toHaveText('Filho')
      await expect(editor.locator(':scope > ol > li')).toHaveAttribute('data-list-marker', '7.')
      await editor.press('Control+z')
    } else {
      await expect(editor.locator(':scope > ol, :scope > ul')).toHaveCount(0)
      await expect(editor.locator(':scope > p strong')).toHaveText('Pai')
      await expect(editor.locator(':scope > p[data-indent="1"]')).toHaveText('Filho')
    }
  }
})
