import { expect, test } from './electronFixture'

test('o menu mostra o nível apenas no título clicado, sem tirar o foco do primeiro comando', async ({ page }) => {
  const markdown = [
    '# Plano', '- ### Entrega', '#### **Etapas**', '##### Anexos', '###### Notas',
    'Texto comum', '- Item', '1. Outro item', '> Citação', '```\n# Código\n```',
    '1. ## Prazo', 'Detalhes',
  ].join('\n\n')
  await page.evaluate(async text => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, text, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const menu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  const label = menu.getByRole('heading', { name: /^Título [1-6]$/ })
  const title = editor.locator('ol h2')
  await title.locator('.heading-fold-toggle').click()
  for (let level = 1; level <= 6; level++) {
    await editor.locator(level === 4 ? 'h4 strong' : 'h' + level).click({ button: 'right' })
    await expect(label).toHaveText('Título ' + level)
    await expect(label).toBeVisible()
    await expect(label).toHaveJSProperty('tabIndex', -1)
    await expect(menu.locator('button:enabled').first()).toBeFocused()
    await page.keyboard.press('Escape')
  }
  await expect(title.locator('.heading-fold-toggle')).toHaveAttribute('aria-expanded', 'false')
  for (const text of ['Texto comum', 'Item', 'Outro item', 'Citação', '# Código']) {
    await editor.getByText(text, { exact: true }).click({ button: 'right' })
    await expect(menu).toBeVisible()
    await expect(label).toHaveCount(0)
    await page.keyboard.press('Escape')
  }
  await page.getByRole('button', { name: 'Modo somente leitura', exact: true }).click()
  await expect(editor).toHaveAttribute('aria-readonly', 'true')
  const item = title.locator('..')
  await item.scrollIntoViewIfNeeded()
  const point = await item.evaluate(el => {
    const marker = getComputedStyle(el, '::before')
    const box = el.getBoundingClientRect()
    return { x: box.right - parseFloat(marker.right) - parseFloat(marker.width) / 2, y: box.top + box.height / 2 }
  })
  await page.mouse.click(point.x, point.y, { button: 'right' })
  await expect(label).toHaveText('Título 2')
})

test('o clique direito após digitar dispensa o contorno inicial e as setas voltam a mostrá-lo', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.fill('Uma linha')
  await editor.press('End')
  await page.keyboard.type(' da nota')
  const line = editor.getByText('Uma linha da nota', { exact: true })
  const menu = page.getByRole('group', { name: 'Opções da nota' })
  const insert = menu.getByRole('button', { name: 'Inserir tabela…', exact: true })
  for (const keyboard of [false, true, false]) {
    if (keyboard) await editor.press('Shift+F10')
    else await line.click({ button: 'right' })
    await expect(insert).toBeFocused()
    await expect(insert).toHaveCSS('outline-style', keyboard ? 'solid' : 'none')
    await page.keyboard.press('ArrowDown')
    await expect(insert).not.toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(insert).toBeFocused()
    await expect(insert).toHaveCSS('outline-style', 'solid')
    await page.keyboard.press('Escape')
    await expect(editor).toBeFocused()
  }
})
