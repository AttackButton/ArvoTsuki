import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function open(page: Page, shortcuts: Record<string, string> = {}) {
  await page.evaluate(async shortcuts => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Antes\n\n| A | B |\n| --- | --- |\n| Ana | Azul |\n\nDepois',
      (await api.readPage(id)).revision)
    await api.setPreferences({ shortcuts })
  }, shortcuts)
  await page.reload()
  const note = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const toolbar = page.getByRole('toolbar', { name: 'Formatação' })
  const menu = page.locator('.popup')
  const cell = note.locator('td').first()
  await cell.click()
  return {
    note, cell, lines: cell.locator('p'),
    increase: toolbar.getByRole('button', { name: /^Aumentar recuo/ }),
    decrease: toolbar.getByRole('button', { name: /^Diminuir recuo/ }),
    options: toolbar.getByRole('button', { name: 'Opções da tabela', exact: true }),
    indent: menu.getByRole('button', { name: 'Aumentar recuo', exact: true }),
    outdent: menu.getByRole('button', { name: 'Diminuir recuo', exact: true }),
  }
}

test('o menu da célula, as opções da tabela e a barra usam o recuo da linha após Shift+Enter', async ({ page }) => {
  const { note, lines, increase, decrease, options, indent, outdent } = await open(page)
  await expect(increase).toHaveAttribute('title', 'Aumentar recuo (Alt+→)')
  await expect(decrease).toHaveAttribute('title', 'Diminuir recuo (Alt+←)')
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Enter')
  await options.click()
  await expect(indent.locator('kbd')).toHaveText('Alt+→')
  await expect(outdent.locator('kbd')).toHaveText('Alt+←')
  await indent.click()
  await expect(note).toBeFocused()
  await page.keyboard.type('Filha')
  await expect(lines).toHaveText(['Ana', 'Filha'])
  await expect(lines.first()).not.toHaveAttribute('data-indent')
  await expect(lines.last()).toHaveAttribute('data-indent', '1')
  await lines.last().click({ button: 'right' })
  await expect(outdent).toHaveAttribute('aria-keyshortcuts', 'Alt+ArrowLeft')
  await outdent.click()
  await expect(note).toBeFocused()
  await expect(lines.last()).not.toHaveAttribute('data-indent')
  await increase.click()
  await expect(lines.last()).toHaveAttribute('data-indent', '1')
  await expect(note.locator('td').last()).toHaveText('Azul')
  await note.locator(':scope > p').first().click()
  await expect(increase).toHaveAttribute('title', 'Aumentar recuo (Tab)')
  await expect(decrease).toHaveAttribute('title', 'Diminuir recuo (Shift+Tab)')
})

test('a célula respeita o atalho alternativo personalizado e o removido, sem sugerir Tab', async ({ page }) => {
  const { cell, lines, increase, decrease, indent, outdent } =
    await open(page, { indentAlt: 'Alt+j', outdentAlt: '' })
  await expect(increase).toHaveAttribute('title', 'Aumentar recuo (Alt+J)')
  await expect(decrease).toHaveAttribute('title', 'Diminuir recuo')
  await page.keyboard.press('Alt+j')
  await expect(lines).toHaveAttribute('data-indent', '1')
  await cell.click({ button: 'right' })
  await expect(indent.locator('kbd')).toHaveText('Alt+J')
  await expect(outdent.locator('kbd')).toHaveCount(0)
  await outdent.click()
  await expect(lines).not.toHaveAttribute('data-indent')
})

test('seleções da grade não oferecem recuo de texto e a tabela inteira mantém Tab', async ({ page }) => {
  const { note, increase, decrease, options, indent, outdent } = await open(page)
  await page.keyboard.press('Control+Shift+t')
  await expect(note.locator('.selectedCell')).toHaveCount(1)
  await expect(increase).toBeDisabled()
  await expect(decrease).toBeDisabled()
  await options.click()
  await expect(page.locator('.popup')).toBeVisible()
  await expect(indent).toHaveCount(0)
  await expect(outdent).toHaveCount(0)
  await page.locator('.popup').getByRole('button', { name: 'Selecionar tabela', exact: true }).click()
  await expect(increase).toHaveAttribute('title', 'Aumentar recuo da tabela (Tab)')
  await increase.click()
  await expect(note.locator('table')).toHaveAttribute('data-table-indent', '1')
})
