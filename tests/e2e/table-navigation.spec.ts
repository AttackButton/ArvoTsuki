import type { Page } from '@playwright/test'
import { test, expect } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function open(page: Page, markdown: string, pageZoom = 100) {
  await page.evaluate(async ({ markdown, pageZoom }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    await api.setPreferences({ pageZoom })
  }, { markdown, pageZoom })
  await page.reload()
  const table = editor(page).locator('table')
  await expect(table).toBeVisible()
  return table
}

function caret(page: Page) {
  return page.evaluate(() => {
    const selection = getSelection()!
    if (!selection.rangeCount || !selection.isCollapsed) return
    const range = selection.getRangeAt(0)
    const node = range.startContainer
    const parent = node instanceof Element ? node : node.parentElement
    const cell = parent?.closest('td, th') as HTMLTableCellElement | null
    if (!cell) return
    const before = document.createRange()
    before.selectNodeContents(cell)
    before.setEnd(node, range.startOffset)
    const rect = range.getBoundingClientRect()
    return { row: (cell.parentElement as HTMLTableRowElement).rowIndex, column: cell.cellIndex,
      offset: before.toString().length, x: rect.left, y: rect.top }
  })
}

async function expectCell(page: Page, row: number, column: number, offset?: number) {
  const expected = offset === undefined ? { row, column } : { row, column, offset }
  await expect.poll(() => caret(page)).toMatchObject(expected)
}

test('edita uma hierarquia com Shift+Enter e Alt+setas, navega pela grade e conserva os recuos ao reabrir', async ({ page }) => {
  const table = await open(page, 'Antes\n\n| Matéria | Tema |\n| --- | --- |\n| Direito Constitucional | Vizinha |\n| Fim | Outra |\n\nDepois')
  const lines = table.locator('td').first().locator('p')
  const key = (combo: string) => page.keyboard.press(combo)
  await lines.click()
  await key('End')
  for (const [value, indent] of [
    ['Direitos fundamentais', 'Alt+ArrowRight'],
    ['Direitos individuais', 'Alt+ArrowRight'],
    ['Direitos coletivos', ''],
    ['Organização do Estado', 'Alt+ArrowLeft'],
  ]) {
    await key('Shift+Enter')
    if (indent) await key(indent)
    await page.keyboard.insertText(value)
  }
  const expected = ['Direito Constitucional', 'Direitos fundamentais', 'Direitos individuaisDireitos coletivos', 'Organização do Estado']
  const verify = async () => {
    await expect(lines).toHaveText(expected)
    expect(await lines.evaluateAll(nodes => nodes.map(p => Number(p.getAttribute('data-indent'))))).toEqual([0, 1, 2, 1])
    await expect(lines.nth(2).locator('br')).toHaveCount(1)
    await expect(table.locator('td').nth(1)).toHaveText('Vizinha')
    await expect(editor(page).locator(':scope > p')).toHaveText(['Antes', 'Depois'])
  }
  await verify()
  await key('Tab')
  await expectCell(page, 1, 1, 0)
  await key('Shift+Tab')
  await expectCell(page, 1, 0, 0)
  await key('Enter')
  await expectCell(page, 2, 0, 0)
  await key('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Organização do Estado')
  await page.reload()
  await verify()
})

test('Shift+Enter sugere o próximo bullet da célula e Alt+setas ajustam o nível antes de digitar', async ({ page, app }) => {
  const table = await open(page, '| Tópicos | Cor |\n| --- | --- |\n| Pai | Azul |\n| Fim | Outra |')
  const cell = table.locator('td').first()
  const preview = cell.locator('[data-pending-marker]')
  const key = (combo: string) => page.keyboard.press(combo)
  await cell.click()
  await key('End')
  await key('Control+.')
  await key('Shift+Enter')
  await expect(preview).toHaveAttribute('data-pending-marker', '•')
  await expect(cell.locator('li')).toHaveCount(1)
  await key('Alt+ArrowRight')
  await expect(preview).toHaveAttribute('data-pending-marker', '◦')
  await page.keyboard.type('Filho')
  await expect(cell.locator('li ul li')).toHaveText('Filho')
  await key('Shift+Enter')
  await expect(preview).toHaveAttribute('data-pending-marker', '◦')
  await key('Alt+ArrowLeft')
  await expect(preview).toHaveAttribute('data-pending-marker', '•')
  await app.evaluate(({ clipboard }) => clipboard.writeText('Irmão'))
  await key('Control+v')
  await expect(cell.locator(':scope > ul > li > p')).toHaveText(['Pai', 'Irmão'])
  await expect(preview).toHaveCount(0)
  await key('Tab')
  await expectCell(page, 1, 1, 0)
  await key('Enter')
  await expectCell(page, 2, 1, 0)
  await key('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Irmão')
  await page.reload()
  await expect(cell.locator('li ul li')).toHaveText('Filho')
  await expect(cell.locator(':scope > ul > li > p')).toHaveText(['Pai', 'Irmão'])
  await expect(table.locator('td').nth(1)).toHaveText('Azul')
})

test('a sugestão no cabeçalho aceita clique, Esc dispensa e Ctrl+Enter insere linha', async ({ page }) => {
  const table = await open(page, '<table><tr><th><ol start="7"><li><p>Pai</p></li><li><p>Depois</p></li></ol></th>' +
    '<th>Vizinha</th></tr></table>', 130)
  const cell = table.locator('th').first()
  const preview = cell.locator('[data-pending-marker]')
  await cell.locator('p').first().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Enter')
  await expect(preview).toHaveAttribute('data-pending-marker', '8.')
  await expect(cell.locator('li')).toHaveCount(2)
  const point = await preview.evaluate(el => {
    const box = el.getBoundingClientRect()
    const marker = getComputedStyle(el, '::before')
    const center = parseFloat(marker.left) + parseFloat(marker.width) / 2
    return { x: box.left + center * el.currentCSSZoom, y: box.top + box.height / 2 }
  })
  await page.mouse.click(point.x, point.y)
  await expect(preview).toHaveCount(0)
  await page.keyboard.type('Novo')
  await expect(cell.locator('li[data-list-marker="8."]')).toHaveText('Novo')
  await expect(cell.locator('li[data-list-marker="9."]')).toHaveText('Depois')
  await page.keyboard.press('Shift+Enter')
  await expect(preview).toHaveAttribute('data-pending-marker', '9.')
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await page.keyboard.type('Detalhe')
  await expect(cell.locator('li')).toHaveCount(3)
  await expect(cell.locator('p')).toHaveText(['Pai', 'Novo', 'Detalhe', 'Depois'])
  await page.keyboard.press('Control+Enter')
  await expect(table.locator('tr')).toHaveCount(2)
  await expectCell(page, 1, 0, 0)
})

test('Ctrl+Shift+Enter mantém o item na célula e Ctrl+Z restaura a continuação após recuar', async ({ page }) => {
  const table = await open(page, '<table><tr><td><ol><li><p>Pai</p></li><li><p>Irmão</p></li></ol></td><td>Vizinha</td></tr></table>')
  const cell = table.locator('td').first()
  const head = cell.locator('p').first()
  await head.click()
  await page.keyboard.press('End')
  await page.keyboard.press('Control+Shift+Enter')
  await expect(cell.locator('[data-pending-marker]')).toHaveCount(0)
  await page.keyboard.type('Filho')
  await page.keyboard.press('Alt+ArrowRight')
  await expect(head).toHaveText('Pai')
  await expect(cell.locator('li ol > li')).toHaveText('Filho')
  await page.keyboard.press('Control+z')
  await expect(head).toHaveText('PaiFilho')
  await expect(head.locator('br')).toHaveCount(1)
  await expect(cell.locator('li ol')).toHaveCount(0)
  await page.keyboard.press('Control+y')
  await expect(cell.locator('li ol > li')).toHaveText('Filho')
  await page.keyboard.type('!')
  await expect(cell.locator('li ol > li')).toHaveText('Filho!')
  await expect(cell.locator('ol > li').last()).toHaveText('Irmão')
})

test('o menu e a edição da tabela usam as mesmas combinações personalizadas', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({
    shortcuts: { tableInsertRow: 'Alt+r', tableInsertColumnLeft: '', tableExpandColumn: 'Alt+j' },
  }))
  const table = await open(page, 'Antes\n\n| A | B |\n| --- | --- |\n| Ana | Azul |\n\nDepois')
  const cell = table.locator('td').first()
  await cell.click({ button: 'right' })
  const rowAction = page.getByRole('button', { name: 'Inserir linha abaixo', exact: true })
  const columnAction = page.getByRole('button', { name: 'Inserir coluna à esquerda', exact: true })
  await expect(rowAction.locator('kbd')).toHaveText('Alt+R')
  await expect(columnAction).toBeVisible()
  await expect(columnAction.locator('kbd')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await cell.click()
  await page.keyboard.press('Control+Enter')
  await page.keyboard.press('Alt+Shift+ArrowLeft')
  await expect(table.locator('tr')).toHaveCount(2)
  await expect(table.locator('td')).toHaveText(['Ana', 'Azul'])
  await page.keyboard.press('Alt+r')
  await expect(table.locator('tr')).toHaveCount(3)
  await expectCell(page, 2, 0, 0)
  await page.keyboard.press('Alt+j')
  await page.keyboard.press('Alt+j')
  await expect(table.locator('.selectedCell')).toHaveText(['A', 'Ana', ''])
})

test('Delete duas vezes na linha vazia mantém a tabela, o histórico e as demais linhas ao reabrir', async ({ page }) => {
  const table = await open(page, 'Antes\n\n| A | B |\n| --- | --- |\n| Ana | Azul |\n| Rui | Verde |\n\nDepois')
  const rows = table.locator('tr')
  await table.locator('td').first().click()
  await page.keyboard.press('Control+Enter')
  await expectCell(page, 2, 0, 0)
  await page.keyboard.press('Delete')
  await expect(rows).toHaveCount(4)
  await page.keyboard.press('Delete')
  await expect(rows).toHaveCount(3)
  await expectCell(page, 2, 0, 0)
  await page.keyboard.press('Control+z')
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(2).locator('td')).toHaveText(['', ''])
  await page.keyboard.press('Control+Shift+z')
  await expect(rows).toHaveCount(3)
  await page.keyboard.type('Sr. ')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Sr. Rui')
  await page.reload()
  await expect(table.locator('td')).toHaveText(['Ana', 'Azul', 'Sr. Rui', 'Verde'])
})

test('Ctrl+Delete apaga palavras no texto e dois toques no topo removem a coluna vazia', async ({ page }) => {
  const table = await open(page, '| Nome | Cor |\n| --- | --- |\n| Sra Ana | Azul |')
  await table.locator('td').first().click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Control+Delete')
  await expect(table.locator('td')).toHaveText(['Ana', 'Azul'])
  await page.keyboard.press('Alt+Shift+ArrowRight')
  await expectCell(page, 1, 1, 0)
  await page.keyboard.press('Control+Delete')
  await page.keyboard.press('Control+Delete')
  await expect(table.locator('td')).toHaveText(['Ana', '', 'Azul'])
  await page.keyboard.press('ArrowUp')
  await expectCell(page, 0, 1, 0)
  await page.keyboard.press('Control+Delete')
  await expect(table.locator('th')).toHaveText(['Nome', '', 'Cor'])
  await page.keyboard.press('Control+Delete')
  await expect(table.locator('th')).toHaveText(['Nome', 'Cor'])
  await expect(table.locator('td')).toHaveText(['Ana', 'Azul'])
  await expectCell(page, 0, 1, 0)
  await page.keyboard.press('Control+z')
  await expect(table.locator('th')).toHaveText(['Nome', '', 'Cor'])
  await expectCell(page, 0, 1, 0)
})

test('Home e End com Alt percorrem a linha e com Ctrl alcançam a tabela e depois a nota', async ({ page }) => {
  const table = await open(page, 'Antes\n\n| A | B |\n| --- | --- |\n| Ana | Azul |\n| Rui | Verde |\n\nDepois')
  await table.locator('td').first().click()
  await page.keyboard.press('Alt+End')
  await expectCell(page, 1, 1, 4)
  await page.keyboard.press('Alt+Home')
  await expectCell(page, 1, 0, 0)
  await page.keyboard.press('Control+End')
  await expectCell(page, 2, 1, 5)
  await page.keyboard.press('Control+End')
  await page.keyboard.type('!')
  await expect(editor(page).locator(':scope > p').last()).toHaveText('Depois!')
  await table.locator('td').last().click()
  await editor(page).evaluate(el => { el.blur(); el.focus() })
  await page.keyboard.press('Control+Home')
  await expectCell(page, 0, 0, 0)
  await page.keyboard.press('Control+Home')
  await page.keyboard.type('!')
  await expect(editor(page).locator(':scope > p').first()).toHaveText('!Antes')
  await expect(table.locator('td')).toHaveText(['Ana', 'Azul', 'Rui', 'Verde'])
  await page.keyboard.press('Control+z')
  await expect(editor(page).locator(':scope > p')).toHaveText(['Antes', 'Depois!'])
})

test('Enter e Tab acrescentam linhas à grade e Alt+Enter cria um parágrafo fora dela', async ({ page }) => {
  const table = await open(page, 'Antes\n\n| A | B |\n| --- | --- |\n| Primeiro | Segundo |\n\nDepois')
  const rows = table.locator('tr')
  await table.locator('th').first().click()
  await page.keyboard.press('Tab')
  await expectCell(page, 0, 1, 0)
  await page.keyboard.press('Enter')
  await expectCell(page, 1, 1, 0)
  await page.keyboard.type('Novo ')
  await expect(table.locator('td').last()).toHaveText('Novo Segundo')
  await page.keyboard.press('Enter')
  await expect(rows).toHaveCount(3)
  await expectCell(page, 2, 1, 0)
  await page.keyboard.press('Tab')
  await expect(rows).toHaveCount(4)
  await expectCell(page, 3, 0, 0)
  await page.keyboard.press('Shift+Tab')
  await expectCell(page, 2, 1, 0)
  await page.keyboard.press('Alt+Enter')
  await page.keyboard.type('Logo')
  await expect(editor(page).locator(':scope > p')).toHaveText(['Antes', 'Logo', 'Depois'])
  await expect(rows).toHaveCount(4)
  await table.locator('th').first().click()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.type('!')
  await expect(editor(page).locator(':scope > p').first()).toHaveText('Antes!')
})

test('Ctrl+Enter e Alt+Shift+setas inserem no ponto de edição, com histórico e persistência', async ({ page }) => {
  const table = await open(page, '<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>')
  const rows = table.locator('tr')
  await table.locator('td').nth(1).click()
  await page.keyboard.press('Control+Enter')
  await expectCell(page, 1, 1, 0)
  await expect(rows).toHaveCount(3)
  await page.keyboard.type('X')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('Y')
  await expect(rows.nth(1).locator('br')).toHaveCount(2)
  await page.keyboard.press('Alt+Shift+ArrowLeft')
  await expectCell(page, 1, 1, 0)
  await expect(rows.nth(1).locator('td')).toHaveText(['', '', 'XY'])
  await page.keyboard.press('Control+z')
  await expect(rows.nth(1).locator('td')).toHaveText(['', 'XY'])
  await page.keyboard.press('Alt+Shift+ArrowRight')
  await expectCell(page, 1, 2, 0)
  await page.keyboard.type('Z')
  await editor(page).press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Z')
  await page.reload()
  await expect(table.locator('td')).toHaveText(['A', 'B', '', '', 'XY', 'Z', 'C', 'D', ''])
  await expect(rows.nth(1).locator('td').nth(1).locator('br')).toHaveCount(1)
})

test('setas percorrem linhas visuais, quebras explícitas e parágrafos antes da célula vizinha, preservando X com zoom', async ({ page }) => {
  const line = 'abcdefghijk'
  const table = await open(page, '<table><tr><td data-colwidth="140">' + line + '</td></tr>' +
    '<tr><td data-colwidth="140"><p>x<br>' + line + '</p><p>' + 'm'.repeat(32) + '</p></td></tr>' +
    '<tr><td data-colwidth="140">' + line + '</td></tr></table>', 150)
  const cells = table.locator('td')
  const point = await cells.first().locator('p').evaluate(async p => {
    await document.fonts.ready
    const range = document.createRange()
    range.setStart(p.firstChild!, 6)
    range.collapse(true)
    const box = range.getBoundingClientRect()
    return { left: box.left, top: (box.top + box.bottom) / 2 }
  })
  await page.mouse.click(point.left, point.top)
  await expectCell(page, 0, 0, 6)
  const origin = (await caret(page))!
  await page.keyboard.press('ArrowUp')
  await expect(editor(page).locator('.ProseMirror-gapcursor')).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expectCell(page, 0, 0, 6)
  await page.keyboard.press('ArrowDown')
  await expectCell(page, 1, 0, 1)
  await page.keyboard.press('ArrowDown')
  await expectCell(page, 1, 0, 7)
  const second = (await caret(page))!
  expect(Math.abs(second.x - origin.x)).toBeLessThan(2)
  const lines = await cells.nth(1).locator('p').last().evaluate(p => {
    const range = document.createRange()
    range.selectNodeContents(p)
    return range.getClientRects().length
  })
  expect(lines).toBeGreaterThan(1)
  let y = second.y
  for (let i = 0; i < lines; i++) {
    await page.keyboard.press('ArrowDown')
    await expectCell(page, 1, 0)
    const next = (await caret(page))!
    expect(next.y).toBeGreaterThan(y)
    y = next.y
  }
  await page.keyboard.press('ArrowDown')
  await expectCell(page, 2, 0, 6)
  await page.keyboard.press('ArrowDown')
  await expect(editor(page).locator('.ProseMirror-gapcursor')).toBeVisible()
  await page.keyboard.press('ArrowUp')
  await expectCell(page, 2, 0, 6)
  await page.keyboard.press('ArrowUp')
  await expectCell(page, 1, 0)
  expect(Math.abs((await caret(page))!.y - y)).toBeLessThan(2)
  for (let i = 0; i < lines + 2; i++) await page.keyboard.press('ArrowUp')
  await expectCell(page, 0, 0, 6)
  await expect(cells).toHaveCount(3)
})

test('← e → percorrem as células vazias e permitem escrever acima e abaixo da tabela', async ({ page }) => {
  const table = await open(page, 'Antes\n\n<table><tr><td></td><td></td></tr><tr><td></td><td></td></tr></table>\n\nDepois')
  const cells = table.locator('td')
  await cells.nth(1).click()
  await page.keyboard.press('ArrowRight')
  await expectCell(page, 1, 0, 0)
  await page.keyboard.press('ArrowLeft')
  await expectCell(page, 0, 1, 0)
  await page.keyboard.press('ArrowLeft')
  await expectCell(page, 0, 0, 0)
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.type('!')
  await expect(editor(page).locator(':scope > p').first()).toHaveText('Antes!')
  await cells.nth(2).click()
  await page.keyboard.press('ArrowRight')
  await expectCell(page, 1, 1, 0)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type('Logo ')
  await expect(editor(page).locator(':scope > p')).toHaveText(['Antes!', 'Logo Depois'])
  await expect(cells).toHaveText(['', '', '', ''])
})

test('esquerda e direita ficam na célula com texto e Shift+Tab antes da nota não altera a grade', async ({ page }) => {
  const table = await open(page, '<table><tr><td>abc</td><td>def</td></tr></table>')
  await table.locator('td').first().click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowRight')
  await expectCell(page, 0, 0, 3)
  await page.keyboard.press('Tab')
  await page.keyboard.press('ArrowLeft')
  await expectCell(page, 0, 1, 0)
  await page.keyboard.press('Shift+ArrowRight')
  expect(await page.evaluate(() => getSelection()!.toString())).toBe('d')
  await page.keyboard.press('Shift+Tab')
  await expectCell(page, 0, 0, 0)
  await page.keyboard.press('Shift+Tab')
  await expect(editor(page)).not.toBeFocused()
  await expect(table.locator('td')).toHaveText(['abc', 'def'])
  await expect(editor(page).locator(':scope > p')).toHaveCount(0)
})

const grid = '| Nome | Cor |\n| --- | --- |\n| Ana | Azul |'

async function savedPage(page: Page) {
  return page.evaluate(async () => {
    const api = window.desktop
    return api.readPage((await api.preferences()).lastPageId!)
  })
}

test('o cursor provisório permite voltar, clicar ou salvar sem editar e só a digitação cria o parágrafo', async ({ page }) => {
  const table = await open(page, grid)
  const before = await savedPage(page)
  const note = editor(page)
  const gap = note.locator('.ProseMirror-gapcursor')
  const lines = note.locator(':scope > p')
  await table.locator('th').last().click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowUp')
  await expect(gap).toBeVisible()
  expect(await gap.evaluate(el => getComputedStyle(el, '::after').borderLeftWidth)).toBe('1px')
  await expect(lines).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expectCell(page, 0, 1, 0)
  await page.keyboard.press('ArrowUp')
  await table.locator('th').first().click()
  await expect(gap).toHaveCount(0)
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowLeft')
  await expect(gap).toBeVisible()
  await page.keyboard.press('Control+s')
  expect((await savedPage(page)).revision).toEqual(before.revision)
  await page.keyboard.type('Titulo')
  await expect(lines).toHaveText(['Titulo'])
  await page.keyboard.press('Control+z')
  await expect(lines).toHaveCount(0)
  await expectCell(page, 0, 0, 0)
  await page.keyboard.press('Control+Shift+z')
  await expect(lines).toHaveText(['Titulo'])
  await table.locator('td').last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowRight')
  await expect(gap).toBeVisible()
  await page.keyboard.insertText('Observação')
  await expect(lines).toHaveText(['Titulo', 'Observação'])
  await page.keyboard.press('Control+s')
  await expect.poll(async () => (await savedPage(page)).markdown).toContain('Observação')
  await page.reload()
  await expect(lines).toHaveText(['Titulo', 'Observação'])
  await expect(table.locator('th,td')).toHaveText(['Nome', 'Cor', 'Ana', 'Azul'])
})

test('Ctrl+. e Ctrl+; começam listas no cursor provisório sem alterar a tabela', async ({ page }) => {
  const table = await open(page, grid)
  const note = editor(page)
  await table.locator('th').last().click()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Control+.')
  await expect(note.locator(':scope > ul > li')).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expectCell(page, 0, 1)
  await expect(note.locator(':scope > ul, :scope > p')).toHaveCount(0)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Control+;')
  await page.keyboard.type('Entrada')
  await table.locator('td').first().click()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Control+.')
  await page.keyboard.type('Saida')
  await page.keyboard.press('Control+s')
  await expect.poll(async () => (await savedPage(page)).markdown).toContain('Saida')
  await page.reload()
  await expect(note.locator(':scope > ol > li')).toHaveText(['Entrada'])
  await expect(note.locator(':scope > ul > li')).toHaveText(['Saida'])
  await expect(table.locator('th,td')).toHaveText(['Nome', 'Cor', 'Ana', 'Azul'])
  await expect(note.locator(':scope > p')).toHaveCount(0)
})

test('colar e pressionar Enter nas pontas não deixa linhas extras nem modifica as células', async ({ page, app }) => {
  const table = await open(page, grid)
  const lines = editor(page).locator(':scope > p')
  await table.locator('th').last().click()
  await page.keyboard.press('ArrowUp')
  await app.evaluate(({ clipboard }) => clipboard.writeText('Começo'))
  await page.keyboard.press('Control+v')
  await expect(lines).toHaveText(['Começo'])
  await page.keyboard.press('Control+z')
  await expect(lines).toHaveCount(0)
  await table.locator('td').first().click()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(lines).toHaveText([''])
  await page.keyboard.type('Fim')
  await expect(lines).toHaveText(['Fim'])
  await expect(table.locator('th,td')).toHaveText(['Nome', 'Cor', 'Ana', 'Azul'])
})

test('↑ e ↓ mantêm a posição horizontal na linha de texto mais próxima da tabela', async ({ page }) => {
  const line = 'm'.repeat(36)
  const table = await open(page, '<p>Antes<br>' + line + '</p>\n\n' + grid + '\n\n<p>' + line + '<br>Depois</p>', 120)
  for (const [tag, key] of [['th', 'ArrowUp'], ['td', 'ArrowDown']]) {
    await table.locator(tag).last().click()
    const origin = (await caret(page))!
    await page.keyboard.press(key)
    const outside = await page.evaluate(() => {
      const range = getSelection()!.getRangeAt(0)
      return { text: range.startContainer.textContent, x: range.getBoundingClientRect().left }
    })
    expect(outside.text).toBe(line)
    expect(Math.abs(outside.x - origin.x)).toBeLessThan(12)
  }
})

test('o cursor à esquerda de um objeto mantém a mídia intacta e aceita texto antes dela', async ({ page }) => {
  const card = '<figure data-notarium="website"><a href="https://example.com/">Site</a></figure>'
  const table = await open(page, ['Antes', card, grid, card, 'Depois'].join('\n\n'))
  const note = editor(page)
  await table.locator('th').last().click()
  await page.keyboard.press('ArrowUp')
  await expect(note).toHaveAttribute('data-table-gap', 'object')
  await expect(note.locator('.ProseMirror-selectednode')).toHaveCount(0)
  await expect(note.locator('.ProseMirror-gapcursor + .website-card')).toHaveCount(1)
  await page.keyboard.press('Delete')
  await page.keyboard.press('ArrowDown')
  await expectCell(page, 0, 1)
  await table.locator('td').first().click()
  await page.keyboard.press('ArrowDown')
  await expect(note).toHaveAttribute('data-table-gap', 'object')
  await page.keyboard.type('Visite')
  await expect(note.locator(':scope > p')).toHaveText(['Antes', 'Visite', 'Depois'])
  await expect(note.locator('p + .website-card')).toHaveCount(2)
  await page.keyboard.press('Control+z')
  await expectCell(page, 1, 0)
  await expect(note.locator('.website-card')).toHaveCount(2)
})
