import { expect, test } from './electronFixture'

test('colar uma tabela da web combina classes e fundos HTML e encaixa as colunas na nota', async ({ app, page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, '<p data-indent="3">Linha recuada</p>', (await api.readPage(id)).revision)
    await api.setPreferences({ pageZoom: 120 })
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.press('Control+End')
  const html = '<style>.dados {width:2400px} .codigo {width:25%} .dados thead {background:#263b50}' +
    '.dados tbody > tr:nth-child(even) {background:#e0efff}</style>' +
    '<table class="dados"><colgroup><col class="codigo"><col></colgroup>' +
    '<thead><tr><th>Código</th><th>Descrição</th></tr></thead><tbody><tr><td bgcolor="#ffdca0">A</td><td>Primeira linha</td></tr>' +
    '<tr><td>B</td><td>' + 'palavralonga'.repeat(65) + '</td></tr></tbody></table>'
  await app.evaluate(({ clipboard, ClipboardItem }, source) => clipboard.write([new ClipboardItem({
    'text/html': new Blob([source], { type: 'text/html' }),
    'text/plain': new Blob(['Código\tDescrição'], { type: 'text/plain' }),
  })]), html)
  await editor.press('Control+v')
  const table = editor.locator('table').last()
  await expect(table).toHaveAttribute('data-table-indent', '3')
  await expect(table.getByRole('columnheader').first()).toHaveCSS('background-color', 'rgb(38, 59, 80)')
  await expect(table.getByRole('cell').first()).toHaveCSS('background-color', 'rgb(255, 220, 160)')
  await expect(table.getByRole('cell').last()).toHaveCSS('background-color', 'rgb(224, 239, 255)')
  const layout = await table.evaluate(table => {
    const wrapper = table.parentElement!
    const note = table.closest('[contenteditable]')!
    const cols = table.querySelectorAll('col')
    return {
      tableWidth: table.getBoundingClientRect().width,
      noteWidth: note.getBoundingClientRect().width,
      offset: table.getBoundingClientRect().left - note.getBoundingClientRect().left,
      overflow: wrapper.scrollWidth - wrapper.clientWidth,
      ratio: cols[0].getBoundingClientRect().width / cols[1].getBoundingClientRect().width,
    }
  })
  expect(layout.offset).toBeGreaterThan(50)
  expect(layout.tableWidth + layout.offset).toBeLessThanOrEqual(layout.noteWidth + 1)
  expect(layout.overflow).toBeLessThanOrEqual(1)
  expect(layout.ratio).toBeCloseTo(1 / 3, 2)
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('#e0efff')
  await page.reload()
  await expect(table.getByRole('cell').first()).toHaveCSS('background-color', 'rgb(255, 220, 160)')
})

test('copiar entre notas conserva a geometria da tabela e Ctrl+Shift+V mantém a sintaxe literal', async ({ app, page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const markup = 'Antes\n\n<table><tr data-row-height="60"><th data-colwidth="132"><p>Índice</p></th></tr>' +
      '<tr><td data-colwidth="132"><p><strong>Registro</strong></p></td></tr></table>\n\nDepois'
    const first = await api.create('page', null, 'Origem de tabela', markup)
    const next = await api.create('page', null, 'Destino de tabela', 'Destino')
    await api.setPreferences({ openPageIds: [first.id, next.id], lastPageId: first.id })
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor.locator('table')).toBeVisible()
  await editor.press('Control+End')
  await editor.press('Control+a')
  await editor.press('Control+c')
  await page.getByRole('tab', { name: 'Destino de tabela' }).click()
  await editor.press('Control+End')
  await editor.press('Enter')
  await editor.press('Control+v')
  await expect(editor.locator('table th')).toHaveText('Índice')
  await expect(editor.locator('table td strong')).toHaveText('Registro')
  await editor.press('Control+s')
  const markdown = () => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })
  await expect.poll(markdown).toContain('data-row-height="60"')
  await expect.poll(markdown).toContain('data-colwidth="132"')
  await app.evaluate(async ({ clipboard, ClipboardItem }) => {
    const text = '| Literal |\n| --- |\n| Dois |'
    await clipboard.write([new ClipboardItem({
      'text/plain': new Blob([text], { type: 'text/plain' }),
      'text/html': new Blob(['<table><tr><td>Dois</td></tr></table>'], { type: 'text/html' }),
    })])
  })
  await editor.press('Control+End')
  await editor.press('Enter')
  await editor.press('Control+Shift+v')
  await expect(editor).toContainText('| Literal |')
  await expect(editor.locator('table')).toHaveCount(1)
})
