import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function cutBranch(page: Page) {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const source = '<ol><li><p>Pai</p><ol><li><p>Ramo</p><ul><li><p>Filho</p></li>' +
      '<li data-marker-style="hollow-spade"><p>Manual</p></li></ul></li></ol></li></ol>\n\nDestino'
    await api.savePage(id, source, (await api.readPage(id)).revision)
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.getByText('Ramo', { exact: true }).click()
  await expectBranch(editor, [2, 3, 3], ['a.', '▪', '♤'])
  await editor.evaluate(async el => {
    const [first, , last] = el.querySelectorAll('ol ol li > p')
    getSelection()!.setBaseAndExtent(first.firstChild!, 0, last.firstChild!, last.textContent!.length)
    await new Promise(requestAnimationFrame)
  })
  await page.keyboard.press('Control+x')
  await expect(editor.locator('p')).toHaveText(['Pai', 'Destino'])
  await editor.getByText('Destino', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
  const blank = editor.locator(':scope > p[data-indent="4"]')
  await expect(blank).toHaveText('')
  return { editor, blank }
}

async function expectBranch(editor: Locator, levels: number[], markers: string[]) {
  const lines = editor.locator('li > p').filter({ hasText: /^(Ramo|Filho|Manual)$/ })
  await expect(lines).toHaveText(['Ramo', 'Filho', 'Manual'])
  const rows = await lines.evaluateAll(async lines => {
    await document.fonts.ready
    const root = lines[0].closest('.tiptap')!
    const step = parseFloat(getComputedStyle(root).getPropertyValue('--folio-line-step'))
    return lines.map(p => {
      const range = document.createRange()
      range.selectNodeContents(p)
      const left = range.getBoundingClientRect().left - root.getBoundingClientRect().left
      return { level: Math.round(left / step), marker: p.parentElement!.getAttribute('data-list-marker') }
    })
  })
  expect(rows.map(row => row.level)).toEqual(levels)
  expect(rows.map(row => row.marker)).toEqual(markers)
}

test('Ctrl+V soma quatro recuos ao ramo recortado e atualiza só seus marcadores automáticos', async ({ page }) => {
  const { editor, blank } = await cutBranch(page)
  const check = () => expectBranch(editor, [6, 7, 7], ['i.', '▶', '♤'])
  await page.keyboard.press('Control+v')
  await check()
  await page.keyboard.press('Control+z')
  await expect(editor.locator('p')).toHaveText(['Pai', 'Destino', ''])
  await expect(blank).toHaveText('')
  await page.keyboard.press('Control+y')
  await check()
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await check()
  await editor.getByText('Ramo', { exact: true }).click()
  await page.keyboard.press('Tab')
  await expectBranch(editor, [7, 8, 8], ['1.', '▷', '♤'])
})

test('Colar como copiado conserva as colunas originais e os marcadores sem indicar Ctrl+V', async ({ page }) => {
  const { editor, blank } = await cutBranch(page)
  await blank.click({ button: 'right' })
  const noteMenu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  await noteMenu.getByRole('button', { name: 'Opções de colagem' }).click()
  const menu = page.getByRole('group', { name: 'Opções de colagem', exact: true })
  const original = menu.getByRole('button', { name: 'Colar como copiado', exact: true })
  await expect(original).toHaveText('Colar como copiado')
  await expect(original).not.toHaveAttribute('aria-keyshortcuts', /Control\+v/i)
  await original.click()
  await expectBranch(editor, [2, 3, 3], ['a.', '▪', '♤'])
})
