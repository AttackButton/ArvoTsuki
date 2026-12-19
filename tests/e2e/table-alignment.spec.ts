import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openTable(page: Page, shortcuts: Record<string, string> = {}) {
  const id = await page.evaluate(async shortcuts => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const table = '<table><tr><th>Nome</th><th>Total</th><th>Área</th></tr>' +
      '<tr><td>Ana</td><td>50</td><td>Arte</td></tr>' +
      '<tr><td>Bia</td><td>100</td><td><p>Direito</p><p>Constitucional</p></td></tr></table>'
    await api.savePage(id, 'Antes\n\n' + table + '\n\nDepois', (await api.readPage(id)).revision)
    await api.setPreferences({ shortcuts })
    return id
  }, shortcuts)
  await page.reload()
  const note = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const toolbar = page.getByRole('toolbar', { name: 'Formatação' })
  const cells = note.locator('th, td')
  const tool = (name: string) => toolbar.getByRole('button', { name, exact: true })
  const option = (name: string) => page.locator('.popup').getByRole('button', { name, exact: true })
  const markdown = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
  await expect(cells).toHaveCount(9)
  return { note, cells, tool, option, markdown }
}

test('centraliza um título pelo botão direito e alinha os dados pela barra sem afetar a coluna', async ({ page }) => {
  const { note, cells, tool, option, markdown } = await openTable(page, { alignRight: 'F7' })
  const title = cells.nth(1)
  await title.click({ button: 'right' })
  await expect(option('Padrão')).toHaveAttribute('aria-pressed', 'true')
  await expect(option('Alinhar à direita')).toHaveAttribute('title', 'Alinhar à direita (F7)')
  await option('Centralizar').click()
  await expect(note).toBeFocused()
  await expect(title.locator('p')).toHaveCSS('text-align', 'center')
  await expect(note.locator('[align]')).toHaveText(['Total'])
  await cells.nth(4).click()
  await tool('Alinhamento da célula').click()
  await option('Alinhar à direita').click()
  await cells.nth(7).click()
  await page.keyboard.press('F7')
  await page.keyboard.press('Control+s')
  await expect.poll(markdown).toMatch(/align="right"[\s\S]*align="right"/)
  await page.reload()
  await expect(note.locator('[align="center"]')).toHaveText(['Total'])
  await expect(note.locator('[align="right"]')).toHaveText(['50', '100'])
  await expect(cells.nth(7).locator('p')).toHaveCSS('text-align', 'right')
})

test('a união de linha e coluna aceita alinhamento, restauração e desfazer', async ({ page }) => {
  const { note, cells, tool, option } = await openTable(page)
  await cells.nth(1).click()
  await page.keyboard.press('Control+Shift+e')
  const row = (await cells.nth(3).boundingBox())!
  await page.mouse.click(row.x + 1, row.y + row.height / 2)
  const col = (await cells.nth(1).boundingBox())!
  await page.keyboard.down('Control')
  await page.mouse.click(col.x + col.width / 2, col.y + 1)
  await page.keyboard.up('Control')
  const union = ['Total', 'Ana', '50', 'Arte', '100']
  await expect(note.locator('.selectedCell')).toHaveText(union)
  await expect(tool('Alinhamento das células')).toHaveAttribute('title', /misto/)
  await tool('Opções da tabela').click()
  await expect(page.locator('.table-alignment [aria-pressed=true]')).toHaveCount(0)
  await expect(option('Justificar parágrafo')).toHaveCount(0)
  await option('Alinhar à direita').click()
  await expect(note.locator('[align="right"]')).toHaveText(union)
  await expect(note.locator('.selectedCell')).toHaveText(union)
  await cells.nth(3).click({ button: 'right' })
  await expect(option('Alinhar à direita')).toHaveAttribute('aria-pressed', 'true')
  await option('Padrão').click()
  await expect(note.locator('[align]')).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(note.locator('[align="right"]')).toHaveText(union)
  await page.keyboard.press('Control+z')
  await expect(note.locator('[align]')).toHaveText(['Total'])
})

test('a seleção de texto alinha só o parágrafo e pode voltar a herdar a posição da célula', async ({ page }) => {
  const { cells, tool, option } = await openTable(page)
  const cell = cells.last()
  const lines = cell.locator('p')
  await lines.last().click()
  await page.keyboard.press('Control+Shift+r')
  await page.keyboard.press('Control+t')
  await tool('Alinhamento do texto').click()
  await expect(option('Alinhar à direita')).toHaveAttribute('aria-pressed', 'true')
  await option('Alinhar à esquerda').click()
  await expect(lines.first()).toHaveCSS('text-align', 'right')
  await expect(lines.last()).toHaveCSS('text-align', 'left')
  await tool('Alinhamento do texto').click()
  await option('Padrão').click()
  await expect(lines.last()).toHaveCSS('text-align', 'right')
  await expect(cell).toHaveAttribute('align', 'right')
})
