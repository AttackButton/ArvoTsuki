import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

async function selectFirstWord(page: Page) {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.locator('h1').dblclick({ position: { x: 12, y: 14 } })
  const selection = () => page.evaluate(() => getSelection()?.toString())
  await expect.poll(selection).toBe('Direitos')
  const panel = page.getByRole('group', { name: 'Cor do texto', exact: true })
  return {
    editor, selection, panel,
    colored: editor.locator('h1 span[style*="color"]'),
    open: page.getByRole('button', { name: 'Cor do texto', exact: true }),
    repeat: page.getByRole('button', { name: 'Aplicar cor do texto', exact: true }),
    swatches: panel.locator('.text-color-swatches button'),
    more: panel.getByRole('button', { name: 'Mais cores…' }),
    picker: panel.getByLabel('Escolher cor', { exact: true }),
    hex: panel.getByRole('textbox', { name: 'Cor hexadecimal' }),
    recent: () => page.evaluate(async () => (await window.desktop.preferences()).recentTextColors),
  }
}

test('a paleta guarda apenas as cores aplicadas e o botão principal repete a última ao digitar após reabrir', async ({ page }) => {
  const { editor, selection, panel, colored, open, repeat, swatches, more, picker, recent } = await selectFirstWord(page)
  await open.click()
  await expect(swatches).toHaveCount(6)
  await expect(swatches.first()).toHaveAttribute('data-color', '#708af4')
  await swatches.first().click()
  await expect(colored).toHaveText('Direitos')
  await expect(colored).toHaveCSS('color', 'rgb(112, 138, 244)')
  await expect.poll(selection).toBe('Direitos')
  await open.click()
  await more.click()
  await picker.fill('#163d51')
  await panel.getByRole('button', { name: 'Cancelar' }).click()
  await expect(panel).toBeHidden()
  await expect.poll(recent).toEqual(['#708af4'])
  await expect(colored).toHaveCSS('color', 'rgb(112, 138, 244)')

  await open.click()
  await more.click()
  await picker.fill('#163d51')
  await panel.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(colored).toHaveCSS('color', 'rgb(22, 61, 81)')
  await expect.poll(recent).toEqual(['#163d51', '#708af4'])
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('color:#163d51')
  await page.reload()
  await expect(colored).toHaveText('Direitos')
  await expect(colored).toHaveCSS('color', 'rgb(22, 61, 81)')
  await editor.press('Control+Home')
  await editor.press('End')
  await repeat.click()
  await page.keyboard.type('!')
  await expect(colored).toHaveText(['Direitos', '!'])
  await expect(colored.last()).toHaveCSS('color', 'rgb(22, 61, 81)')
  await open.click()
  await expect(swatches).toHaveCount(6)
  await expect(swatches.nth(0)).toHaveAttribute('data-color', '#163d51')
  await expect(swatches.nth(1)).toHaveAttribute('data-color', '#708af4')
})

test('o hexadecimal pelo teclado só altera a seleção ao confirmar e permite desfazer e refazer', async ({ page }) => {
  const { editor, selection, open, panel, swatches, more, picker, hex, colored, recent } = await selectFirstWord(page)
  await open.press('Enter')
  await expect(swatches.first()).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(swatches.nth(1)).toBeFocused()
  await more.press('Enter')
  await panel.getByRole('button', { name: 'Voltar à paleta' }).press('Enter')
  await expect(more).toBeFocused()
  await more.press('Enter')
  await hex.fill('#12')
  await expect(panel.getByRole('button', { name: 'Aplicar', exact: true })).toBeDisabled()
  await hex.fill('#F1207A')
  await expect(picker).toHaveValue('#f1207a')
  await expect(colored).toHaveCount(0)
  expect(await recent()).toEqual([])
  await hex.press('Enter')
  await expect(panel).toBeHidden()
  await expect.poll(selection).toBe('Direitos')
  await expect(colored).toHaveText('Direitos')
  await expect(colored).toHaveCSS('color', 'rgb(241, 32, 122)')
  await expect.poll(recent).toEqual(['#f1207a'])
  await editor.press('Control+z')
  await expect(colored).toHaveCount(0)
  await editor.press('Control+y')
  await expect(colored).toHaveText('Direitos')
  await expect(colored).toHaveCSS('color', 'rgb(241, 32, 122)')
})

test('Cor do tema acompanha o tema da nota e preserva a fonte, o sublinhado e as cores recentes', async ({ page }) => {
  const { editor, panel, colored, open, swatches, recent } = await selectFirstWord(page)
  await page.getByLabel('Família tipográfica').selectOption('Georgia')
  await page.getByRole('button', { name: 'Sublinhado (Ctrl+U)' }).click()
  await open.click()
  await swatches.first().click()
  await expect(colored).toHaveText('Direitos')
  await open.click()
  const theme = panel.getByRole('button', { name: 'Cor do tema', exact: true })
  await expect(theme).toHaveAttribute('title', /tema/i)
  await expect(theme).toHaveAttribute('aria-description', /tema/i)
  await theme.click()
  await expect(colored).toHaveCount(0)
  const heading = editor.locator('h1')
  const word = heading.locator('u')
  await expect(word).toHaveText('Direitos')
  await expect(word).toHaveCSS('font-family', 'Georgia')
  const dark = await heading.evaluate(el => getComputedStyle(el).color)
  await expect(word).toHaveCSS('color', dark)
  await page.getByRole('button', { name: 'Usar tema claro' }).click()
  await expect(heading).not.toHaveCSS('color', dark)
  await expect(word).toHaveCSS('color', await heading.evaluate(el => getComputedStyle(el).color))
  await expect.poll(recent).toEqual(['#708af4'])
})
