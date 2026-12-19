import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function openTable(page: Page) {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const markdown = 'Antes\n\n<table>' +
      '<tr><th data-colwidth="130">Tema</th><th data-colwidth="165">Nível</th></tr>' +
      '<tr data-row-height="56"><td data-colwidth="130"><strong>Arte</strong></td><td data-colwidth="165">Médio</td></tr>' +
      '<tr data-row-height="74"><td data-colwidth="130">História</td><td data-colwidth="165">Alto</td></tr>' +
      '</table>\n\nDepois'
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  })
  await page.reload()
  const rows = editor(page).locator('table tr')
  await expect(rows).toHaveCount(3)
  await rows.first().locator('th').first().click()
  return rows
}

async function action(cell: Locator, name: string) {
  await cell.click({ button: 'right' })
  await cell.page().getByRole('button', { name, exact: true }).click()
}

async function expectCaret(cell: Locator) {
  await expect(editor(cell.page())).toBeFocused()
  await expect.poll(() => cell.evaluate(el => el.contains(getSelection()?.focusNode ?? null))).toBe(true)
}

test('insere várias linhas no clique direito, desfaz o lote de uma vez e reabre com as medidas', async ({ page }) => {
  const rows = await openTable(page)
  await action(rows.nth(1).locator('td').last(), 'Inserir linhas…')
  const dialog = page.getByRole('dialog', { name: 'Inserir linhas' })
  const amount = dialog.getByLabel('Quantidade de linhas')
  await expect(dialog.getByLabel('Manter altura da linha de referência')).toBeChecked()
  await amount.fill('0')
  await expect(dialog.getByRole('button', { name: 'Inserir', exact: true })).toBeDisabled()
  await amount.fill('3')
  await dialog.getByLabel('Posição').selectOption('before')
  await dialog.getByRole('button', { name: 'Inserir 3 linhas' }).click()
  await expect(rows).toHaveCount(6)
  const target = rows.nth(1).locator('td').last()
  await expectCaret(target)
  await expect(rows.locator('td')).toHaveText(['', '', '', '', '', '', 'Arte', 'Médio', 'História', 'Alto'])
  await page.keyboard.press('Control+z')
  await expect(rows).toHaveCount(3)
  await page.keyboard.press('Control+Shift+z')
  await expect(rows).toHaveCount(6)
  await expectCaret(target)
  await page.keyboard.type('Revisar')
  await editor(page).press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Revisar')
  await page.reload()
  await expect(target).toHaveText('Revisar')
  await expect(target).toHaveAttribute('data-colwidth', '165')
  await expect(rows.nth(4).locator('strong')).toHaveText('Arte')
  for (let i = 1; i <= 4; i++) await expect(rows.nth(i)).toHaveAttribute('data-row-height', '56')
  await expect(rows.last()).toHaveAttribute('data-row-height', '74')
})

test('herda a última coluna no fim e permite escolher o tamanho padrão nas inserções vizinhas', async ({ page }) => {
  const rows = await openTable(page)
  const cells = rows.last().locator('td')
  const dialog = page.getByRole('dialog', { name: 'Inserir colunas' })
  const keep = dialog.getByLabel('Manter largura da coluna de referência')
  await action(cells.first(), 'Inserir colunas…')
  await expect(keep).toBeChecked()
  await dialog.getByLabel('Quantidade de colunas').fill('2')
  await dialog.getByLabel('Posição').selectOption('end')
  await dialog.getByRole('button', { name: 'Inserir 2 colunas' }).click()
  await expectCaret(cells.nth(2))
  await expect(rows.first().locator('th')).toHaveText(['Tema', 'Nível', '', ''])
  await expect(cells.first()).toHaveAttribute('data-colwidth', '130')
  for (let i = 1; i < 4; i++) await expect(cells.nth(i)).toHaveAttribute('data-colwidth', '165')
  await action(cells.first(), 'Inserir colunas…')
  await keep.uncheck()
  await dialog.getByLabel('Posição').selectOption('after')
  await dialog.getByRole('button', { name: 'Inserir 1 coluna' }).click()
  await expectCaret(cells.nth(1))
  await expect(cells).toHaveText(['História', '', 'Alto', '', ''])
  await expect(cells.nth(1)).not.toHaveAttribute('data-colwidth')
  await expect(cells.nth(2)).toHaveAttribute('data-colwidth', '165')
})

test('duplica a linha e a coluna apontadas, inclusive a formatação e as dimensões', async ({ page }) => {
  const rows = await openTable(page)
  await action(rows.nth(1).locator('td').last(), 'Duplicar linha')
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(2)).toHaveAttribute('data-row-height', '56')
  await expectCaret(rows.nth(2).locator('td').last())
  await action(rows.last().locator('td').first(), 'Duplicar coluna')
  await expectCaret(rows.last().locator('td').nth(1))
  await expect(rows.first().locator('th')).toHaveText(['Tema', 'Tema', 'Nível'])
  await expect(rows.last().locator('td')).toHaveText(['História', 'História', 'Alto'])
  await expect(rows.nth(2).locator('td').nth(1)).toHaveAttribute('data-colwidth', '130')
  await expect(rows.locator('strong')).toHaveCount(4)
  await page.keyboard.press('Control+z')
  await expect(rows.locator('strong')).toHaveCount(2)
  await page.keyboard.press('Control+z')
  await expect(rows.locator('strong')).toHaveCount(1)
})
