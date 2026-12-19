import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function open(page: Page, table: string, pageZoom = 100) {
  await page.evaluate(async ({ table, pageZoom }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Antes\n\n' + table + '\n\nDepois', (await api.readPage(id)).revision)
    await api.setPreferences({ pageZoom })
  }, { table, pageZoom })
  await page.reload()
  const note = editor(page)
  await expect(note).toBeEditable()
  const wrapper = note.locator('.tableWrapper')
  const tableEl = wrapper.locator('table')
  await expect(tableEl.first()).toBeVisible()
  return {
    wrapper, table: tableEl, rows: tableEl.locator('tr'),
    addColumn: wrapper.getByRole('button', { name: 'Adicionar coluna ao final da tabela' }),
    addRow: wrapper.getByRole('button', { name: 'Adicionar linha ao final da tabela' }),
  }
}

const data = '<table>' + [44, 54, 64].map((height, r) =>
  '<tr data-row-height="' + height + '">' + [90, 140, 170].map((width, c) =>
    '<td data-colwidth="' + width + '">' + r + '-' + c + '</td>').join('') + '</tr>').join('') + '</table>'

test('os botões de expansão aparecem e somem gradualmente, salvo com movimento reduzido', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const { wrapper, table } = await open(page, data)
  const before = editor(page).getByText('Antes', { exact: true })
  const buttons = wrapper.locator('.table-expand')
  await before.click()
  await expect(buttons).toHaveCount(2)
  await expect(buttons.first()).toBeHidden()
  await buttons.evaluateAll(nodes => nodes.forEach(button => {
    button.addEventListener('transitionend', event => {
      if ((event as TransitionEvent).propertyName === 'opacity') {
        button.setAttribute('data-fade-to', getComputedStyle(button).opacity)
      }
    })
  }))
  await table.hover()
  for (const button of await buttons.all()) await expect(button).toHaveAttribute('data-fade-to', '1')
  await before.hover()
  for (const button of await buttons.all()) await expect(button).toHaveAttribute('data-fade-to', '0')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await table.hover()
  for (const button of await buttons.all()) await expect(button).toHaveCSS('transition-duration', '0s')
})

test('sem cursor, só o hover na grade e o trajeto até os botões mantêm a expansão visível', async ({ page }) => {
  const { table, wrapper, addRow, addColumn } = await open(page, data)
  await editor(page).getByText('Antes', { exact: true }).click()
  const grid = (await table.boundingBox())!
  const blank = { x: grid.x + grid.width + 48, y: grid.y + grid.height / 2 }
  const area = (await wrapper.boundingBox())!
  expect(blank.x).toBeLessThan(area.x + area.width)
  await page.mouse.move(blank.x, blank.y)
  await expect(wrapper.locator('.table-expand-row')).toBeHidden()
  await table.hover()
  await expect(addColumn).toBeVisible()
  await page.mouse.move(grid.x + grid.width + 2, blank.y)
  await expect(addColumn).toHaveCSS('opacity', '1')
  await addColumn.hover()
  await expect(addRow).toBeVisible()
  await page.mouse.move(blank.x, blank.y)
  await expect(wrapper.locator('.table-expand-column')).toBeHidden()
  await table.hover()
  await page.mouse.move(grid.x + grid.width / 2, grid.y + grid.height + 2)
  await expect(addRow).toHaveCSS('opacity', '1')
  await addRow.hover()
  await expect(addColumn).toBeVisible()
})

test('a preferência dos botões de tabela funciona ao salvar e reabrir sem desativar os comandos de edição', async ({ page }) => {
  const { table, wrapper, rows } = await open(page, data)
  const buttons = wrapper.locator('.table-expand')
  async function toggle(show: boolean) {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Preferências' })
    await dialog.getByRole('searchbox').fill('tabelas')
    const option = dialog.getByRole('checkbox', { name: 'Mostrar botões para adicionar linhas e colunas' })
    await expect(option).toBeChecked({ checked: !show })
    await option.setChecked(show)
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(dialog).toBeHidden()
  }
  await toggle(false)
  await table.hover()
  await expect(buttons.first()).toBeHidden()
  await page.reload()
  await rows.nth(1).locator('td').nth(1).click()
  await expect(buttons.first()).toBeHidden()
  await expect(buttons.last()).toBeHidden()
  await page.keyboard.press('Control+Enter')
  await expect(rows).toHaveCount(4)
  await toggle(true)
  await table.hover()
  await expect(buttons.first()).toBeVisible()
  await expect(buttons.last()).toBeVisible()
})

test('os dois botões acompanham o foco sem saltos, herdam medidas e mantêm a célula ativa no outro eixo', async ({ page }) => {
  const { wrapper, table, rows, addColumn, addRow } = await open(page, data, 120)
  const before = editor(page).getByText('Antes', { exact: true })
  await before.click()
  await expect(wrapper.locator('.table-expand')).toHaveCount(2)
  await expect(wrapper.locator('.table-expand-column')).toBeHidden()
  const initial = await wrapper.boundingBox()
  await rows.nth(1).locator('td').nth(1).hover()
  await expect(addColumn).toBeVisible()
  await expect(addRow).toBeVisible()
  expect(await wrapper.boundingBox()).toEqual(initial)
  const grid = (await table.boundingBox())!
  const right = (await addColumn.boundingBox())!
  const bottom = (await addRow.boundingBox())!
  expect(Math.abs(grid.height - right.height)).toBeLessThan(2)
  expect(Math.abs(grid.width - bottom.width)).toBeLessThan(2)
  expect(right.x).toBeGreaterThan(grid.x + grid.width)
  expect(bottom.y).toBeGreaterThan(grid.y + grid.height)

  await rows.nth(1).locator('td').nth(1).click()
  await before.hover()
  await expect(addColumn).toBeVisible()
  await addColumn.click({ position: { x: 6, y: 6 } })
  await expect(rows.nth(1).locator('td')).toHaveCount(4)
  const lastColumn = rows.nth(1).locator('td').last()
  await expect(lastColumn).toHaveAttribute('data-colwidth', '170')
  await page.keyboard.type('Nova coluna')
  await expect(lastColumn).toHaveText('Nova coluna')
  await rows.first().locator('td').nth(1).click()
  await addRow.click({ position: { x: 6, y: 6 } })
  await expect(rows).toHaveCount(4)
  await expect(rows.last()).toHaveAttribute('data-row-height', '64')
  await expect(rows.last().locator('td')).toHaveText(['', '', '', ''])
  await page.keyboard.press('Control+z')
  await expect(rows).toHaveCount(3)
  await expect(lastColumn).toHaveText('Nova coluna')
  await page.keyboard.press('Control+Shift+z')
  await expect(rows).toHaveCount(4)
  await page.keyboard.type('Nova linha')
  await expect(rows.last().locator('td').nth(1)).toHaveText('Nova linha')
})

test('a expansão segue a extremidade real na rolagem e começa na primeira célula se o cursor está fora', async ({ page }) => {
  const wide = data.replaceAll('data-colwidth="140"', 'data-colwidth="1600"')
  const { wrapper, table, rows, addColumn, addRow } = await open(page, wide)
  const before = editor(page).getByText('Antes', { exact: true })
  await before.click()
  await wrapper.hover()
  await expect(addColumn).not.toBeInViewport()
  await wrapper.evaluate(node => { node.scrollLeft = node.scrollWidth })
  await expect(addColumn).toBeInViewport()
  const right = (await addColumn.boundingBox())!
  const grid = (await table.boundingBox())!
  expect(right.x - grid.x - grid.width).toBeCloseTo(4, 0)
  await addColumn.click()
  await expect(rows.first().locator('td')).toHaveCount(4)
  await page.keyboard.type('No topo')
  await expect(rows.first().locator('td').last()).toHaveText('No topo')
  await expect(rows.first().locator('td').last()).toBeInViewport()
  await before.click()
  await wrapper.evaluate(node => { node.scrollLeft = 0 })
  await wrapper.hover()
  await addRow.click({ position: { x: 8, y: 6 } })
  await page.keyboard.type('No início')
  await expect(rows.last().locator('td').first()).toHaveText('No início')
  await expect(rows.last().locator('td')).toHaveCount(4)
})

for (const axis of ['linha', 'coluna']) {
  test('Shift e Alt no botão de ' + axis + ' inserem depois e antes da célula ativa, inclusive pelo menu', async ({ page }) => {
    const { rows, addRow, addColumn } = await open(page, data)
    const row = axis === 'linha'
    const button = row ? addRow : addColumn
    const cells = row ? rows.locator('td:nth-child(2)') : rows.nth(1).locator('td')
    const original = row ? ['0-1', '1-1', '2-1'] : ['1-0', '1-1', '1-2']
    const action = (name: string) => page.locator('.popup').getByRole('button', { name: new RegExp('^' + name) })
    const end = action('Adicionar ' + axis + ' ao final da tabela')
    const after = action(row ? 'Inserir linha abaixo' : 'Inserir coluna à direita')
    const before = action(row ? 'Inserir linha acima' : 'Inserir coluna à esquerda')
    for (const modifier of ['Shift', 'Alt'] as const) {
      const index = modifier === 'Shift' ? 2 : 1
      const expected = [...original]
      expected.splice(index, 0, '')
      for (const viaMenu of [false, true]) {
        await cells.nth(1).click()
        if (viaMenu) {
          await button.click({ button: 'right' })
          await expect(end.locator('kbd')).toHaveText('Clique')
          await expect(after.locator('kbd')).toHaveText('Shift+Clique')
          await expect(before.locator('kbd')).toHaveText('Alt+Clique')
          await (modifier === 'Shift' ? after : before).click()
        } else await button.click({ modifiers: [modifier], position: { x: 6, y: 6 } })
        await expect(cells).toHaveText(expected)
        await expect.poll(() => cells.nth(index).evaluate(cell => cell.contains(getSelection()?.focusNode ?? null))).toBe(true)
        await page.keyboard.press('Control+z')
        await expect(cells).toHaveText(original)
      }
    }

    await editor(page).getByText('Antes', { exact: true }).click()
    await rows.first().hover()
    await button.click({ button: 'right' })
    await expect(after).toBeDisabled()
    await expect(before).toBeDisabled()
    await end.click()
    await expect(cells).toHaveText([...original, ''])
  })
}

test('os modificadores só acrescentam no final quando o cursor está fora da tabela escolhida', async ({ page }) => {
  const { wrapper } = await open(page, data + '\n\nEntre tabelas\n\n' + data)
  const first = wrapper.first()
  const second = wrapper.last()
  await expect(wrapper).toHaveCount(2)
  await editor(page).getByText('Antes', { exact: true }).click()
  await first.locator('table').hover()
  await first.locator('.table-expand-row').click({ modifiers: ['Shift'] })
  await expect(first.locator('tr td:first-child')).toHaveText(['0-0', '1-0', '2-0', ''])
  await first.getByText('1-1', { exact: true }).click()
  await second.locator('table').hover()
  await second.locator('.table-expand-column').click({ modifiers: ['Alt'] })
  await expect(second.locator('tr').first().locator('td')).toHaveText(['0-0', '0-1', '0-2', ''])
  await expect(first.locator('td')).toHaveCount(12)
})

async function drag(page: Page, cell: Locator, dx: number, dy: number, cancel = false) {
  const bounds = (await cell.boundingBox())!
  const x = bounds.x + (dx ? bounds.width - 1 : bounds.width / 2)
  const y = bounds.y + (dy ? bounds.height - 1 : bounds.height / 2)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 4 })
  if (cancel) await page.keyboard.press('Escape')
  await page.mouse.up()
}

test('clique no contorno seleciona e arraste aplica a mesma variação a todas as medidas, com Esc e desfazer', async ({ page }) => {
  const { table, rows } = await open(page, data, 150)
  const center = rows.nth(1).locator('td').nth(1)
  const widths = () => rows.first().locator('td').evaluateAll(cells => cells.map(td => Number(td.getAttribute('data-colwidth'))))
  const heights = () => rows.evaluateAll(items => items.map(row => Number(row.getAttribute('data-row-height'))))
  await rows.first().locator('td').first().click({ position: { x: 1, y: 1 } })
  await expect(table.locator('.selectedCell')).toHaveCount(9)
  await drag(page, center, 30, 0)
  await expect.poll(widths).toEqual([110, 160, 190])
  const original = await center.boundingBox()
  await drag(page, center, 0, 30, true)
  expect(await center.boundingBox()).toEqual(original)
  expect(await heights()).toEqual([44, 54, 64])
  await drag(page, center, 0, 30)
  await expect.poll(heights).toEqual([64, 74, 84])
  await page.keyboard.press('Control+z')
  await expect.poll(heights).toEqual([44, 54, 64])
  expect(await widths()).toEqual([110, 160, 190])
  await page.keyboard.press('Control+z')
  await expect.poll(widths).toEqual([90, 140, 170])
})

test('arrastar uma divisória da seleção intercalada respeita os mínimos e conserva as dimensões nos intervalos', async ({ page }) => {
  const { table, rows } = await open(page, data)
  const heights = () => rows.evaluateAll(items => items.map(row => Number(row.getAttribute('data-row-height'))))
  const widths = () => rows.first().locator('td').evaluateAll(cells => cells.map(td => Number(td.getAttribute('data-colwidth'))))
  const first = rows.first().locator('td').first()
  async function select(axis: 'row' | 'column') {
    await first.click({ button: 'right' })
    await page.getByRole('button', { name: 'Selecionar linhas ou colunas…', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Selecionar linhas ou colunas' })
    await dialog.getByLabel('Aplicar em').selectOption(axis)
    await dialog.getByLabel('Padrão').selectOption('odd')
    await dialog.getByRole('button', { name: 'Selecionar', exact: true }).click()
    await expect(table.locator('.selectedCell')).toHaveCount(6)
  }
  await select('row')
  await drag(page, first, 0, 12)
  await expect.poll(heights).toEqual([56, 54, 76])
  await page.keyboard.press('Control+z')
  await expect.poll(heights).toEqual([44, 54, 64])
  await select('column')
  await drag(page, first, -72, 0)
  await expect.poll(widths).toEqual([36, 140, 116])
  await page.keyboard.press('Control+z')
  await expect.poll(widths).toEqual([90, 140, 170])
})
