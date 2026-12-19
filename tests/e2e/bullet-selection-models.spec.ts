import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

async function openList(page: Page, markdown: string) {
  const id = await page.evaluate(async source => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, source, (await api.readPage(id)).revision)
    return id
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const line = (name: string) => editor.getByText(name, { exact: true })
  await expect(line('Raiz')).toBeVisible()
  const markers = () => editor.locator('li[data-list-marker]').evaluateAll(items =>
    items.map(item => item.getAttribute('data-list-marker')).join(''))
  const trigger = page.getByRole('button', { name: 'Escolher bullet', exact: true })
  const menu = page.getByRole('group', { name: 'Opções de bullets' })
  const choice = (name: string) => menu.getByRole('button', { name, exact: true })
  const saved = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
  return { editor, line, markers, trigger, menu, choice, saved }
}

test('um marcador e Ctrl+clique em outro nível aplicam o modelo só às linhas escolhidas', async ({ page }) => {
  const { editor, line, markers, trigger, menu, choice, saved } = await openList(page,
    '- Raiz\n  - Filho\n    - Neto\n      - Bisneto\n- Outra raiz')
  const picks = editor.locator('.marker-line-picked')
  async function pick(name: string) {
    const box = (await line(name).locator('xpath=parent::li').boundingBox())!
    await page.mouse.click(box.x - 12, box.y + 9)
  }
  await pick('Filho')
  await expect(picks).toHaveText(['Filho'])
  await trigger.click()
  await expect(menu.getByRole('heading')).toHaveText(['Modelo da seleção', 'Bullet da seleção'])
  await choice('Xadrez 2').click()
  await expect.poll(markers).toBe('•♛▪▫•')
  await expect(picks).toHaveText(['Filho'])
  await trigger.click()
  await choice('♠ Espadas').click()
  await expect.poll(markers).toBe('•♠▪▫•')

  await page.keyboard.down('Control')
  try { await pick('Neto') } finally { await page.keyboard.up('Control') }
  await expect(picks).toHaveText(['Filho', 'Neto'])
  await trigger.press('Enter')
  await expect(choice('Padrão')).toBeFocused()
  await choice('Mais modelos').press('Space')
  await expect(choice('Menos modelos')).toHaveAttribute('aria-expanded', 'true')
  await choice('Xadrez (só cheias)').press('Enter')
  await expect.poll(markers).toBe('•♛♜▫•')
  await expect(picks).toHaveText(['Filho', 'Neto'])
  await page.keyboard.press('Control+z')
  await expect.poll(markers).toBe('•♠▪▫•')
  await page.keyboard.press('Control+y')
  await expect.poll(markers).toBe('•♛♜▫•')
  await page.keyboard.press('Control+s')
  await expect.poll(saved).toContain('chess-rook')
  await page.reload()
  await expect.poll(markers).toBe('•♛♜▫•')
})

test('a seleção de texto da lista inteira grava o modelo para os próximos itens', async ({ page }) => {
  const { editor, line, markers, trigger, menu, choice, saved } = await openList(page,
    '- Raiz\n  - Filho\n- Fim\n\nIntervalo\n\n- Fora')
  await line('Raiz').click()
  await editor.locator(':scope > ul').first().evaluate(async list => {
    const lines = list.querySelectorAll('p')
    const last = lines[lines.length - 1].firstChild!
    getSelection()!.setBaseAndExtent(lines[0].firstChild!, 0, last, last.textContent!.length)
    await new Promise(requestAnimationFrame)
  })
  await trigger.click()
  await expect(menu.getByRole('heading', { name: 'Modelo da seleção' })).toBeVisible()
  await choice('Xadrez').click()
  await expect.poll(markers).toBe('\uE000\uE001\uE000•')
  await page.keyboard.press('Control+s')
  await expect.poll(saved).toMatch(/data-list-format="[^"]*chess-king-2 chess-queen-2/)
  await page.reload()
  await expect.poll(markers).toBe('\uE000\uE001\uE000•')
  await line('Fim').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(editor.locator('[data-pending-marker]')).toHaveAttribute('data-pending-marker', '\uE001')
  await page.keyboard.insertText('Novo filho')
  await expect.poll(markers).toBe('\uE000\uE001\uE000\uE001•')
})
