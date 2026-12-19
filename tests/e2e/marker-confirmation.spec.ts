import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function suggestFourth(page: Page) {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const { revision } = await api.readPage(id)
    const item = (text: string) => `<li data-marker-style="lower-alpha"><p>${text}</p></li>`
    await api.savePage(id, [
      '<ol>' + ['Alfa', 'Beta', 'Gama'].map(item).join('') + '</ol>',
      'xxxx',
      '<ol start="4">' + item('Depois') + '</ol>',
    ].join('\n\n'), revision)
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const preview = editor.locator('[data-pending-marker]')
  await editor.getByText('xxxx', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Tab')
  await expect(preview).toHaveAttribute('data-pending-marker', 'd.')
  await expect(editor.locator('li[data-list-marker="d."] > p')).toHaveText('Depois')
  return { editor, preview }
}

async function expectConfirmed(editor: Locator, text: string) {
  await expect(editor.locator('[data-pending-marker]')).toHaveCount(0)
  await expect(editor.locator('p')).toHaveText(['Alfa', 'Beta', 'Gama', text, 'Depois'])
  await expect(editor.locator('li[data-list-marker="d."] > p')).toHaveText(text)
  await expect(editor.locator('li[data-list-marker="e."] > p')).toHaveText('Depois')
}

async function saveAndReload(page: Page) {
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
}

for (const [position, key, edited] of [
  ['início', 'Home', 'Axxxx'],
  ['meio', 'ArrowRight', 'xAxxx'],
  ['fim', 'End', 'xxxxA'],
]) {
  test(`Ctrl+Enter no ${position} confirma a sugestão e mantém o cursor e a numeração`, async ({ page }) => {
    const { editor } = await suggestFourth(page)
    await page.keyboard.press(key)
    await page.keyboard.press('Control+Enter')
    await expectConfirmed(editor, 'xxxx')
    await page.keyboard.type('A')
    await expectConfirmed(editor, edited)
    await saveAndReload(page)
    await expectConfirmed(editor, edited)
  })

  test(`Esc no ${position} descarta a sugestão e digitar conserva o parágrafo recuado`, async ({ page }) => {
    const { editor, preview } = await suggestFourth(page)
    await page.keyboard.press(key)
    await page.keyboard.press('Escape')
    await expect(preview).toHaveCount(0)
    await page.keyboard.type('A')
    await editor.getByText('Depois', { exact: true }).click()
    await expect(editor.locator(':scope > p[data-indent="1"]')).toHaveText(edited)
    await expect(editor.locator('li[data-list-marker="d."] > p')).toHaveText('Depois')
  })
}

test('digitar no meio do texto confirma a sugestão já no primeiro caractere', async ({ page }) => {
  const { editor } = await suggestFourth(page)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type('A')
  await expectConfirmed(editor, 'xAxxx')
  await page.keyboard.type('B')
  await expectConfirmed(editor, 'xABxxx')
})

test('Delete no início apaga o primeiro caractere e confirma a sugestão', async ({ page }) => {
  const { editor } = await suggestFourth(page)
  await page.keyboard.press('Delete')
  await expectConfirmed(editor, 'xxx')
  await page.keyboard.type('A')
  await expectConfirmed(editor, 'Axxx')
})

test('digitar outro marcador na posição da sugestão preserva as letras das linhas seguintes', async ({ page }) => {
  const { editor } = await suggestFourth(page)
  await page.keyboard.type('7')
  await expectConfirmed(editor, '7xxxx')
  await page.keyboard.type('. ')
  await expect(editor.locator('li[data-list-marker="7."] > p')).toHaveText('xxxx')
  await expect(editor.locator('li[data-list-marker="d."] > p')).toHaveText('Depois')
  await saveAndReload(page)
  await expect(editor.locator('li[data-list-marker="7."] > p')).toHaveText('xxxx')
  await expect(editor.locator('li[data-list-marker="d."] > p')).toHaveText('Depois')
})

test('colar d. na posição sugerida mantém um único marcador com texto, histórico e numeração', async ({ page }) => {
  const { editor } = await suggestFourth(page)
  await editor.evaluate(el => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'd. Novo ')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await expectConfirmed(editor, 'Novo xxxx')
  await page.keyboard.press('Control+z')
  await expect(editor.locator(':scope > p[data-indent="1"]')).toHaveText('xxxx')
  await expect(editor.locator('li[data-list-marker="d."] > p')).toHaveText('Depois')
  await page.keyboard.press('Control+y')
  await expectConfirmed(editor, 'Novo xxxx')
})

test('Enter no meio ainda descarta a sugestão e o próximo reduz o recuo', async ({ page }) => {
  const { editor, preview } = await suggestFourth(page)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(preview).toHaveCount(0)
  await expect(editor.locator(':scope > p[data-indent="1"]')).toHaveText('xxxx')
  await page.keyboard.press('Enter')
  await page.keyboard.type('A')
  await expect(editor.locator(':scope > p:not([data-indent])')).toHaveText('xAxxx')
  await expect(editor.locator('li[data-list-marker="d."] > p')).toHaveText('Depois')
})

test('Enter no fim permite escrever a linha seguinte sem confirmar nem sugerir marcador', async ({ page }) => {
  const { editor, preview } = await suggestFourth(page)
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(preview).toHaveCount(0)
  await page.keyboard.type('Texto livre')
  const plain = editor.locator(':scope > p[data-indent="1"]')
  await expect(plain).toHaveText(['xxxx', 'Texto livre'])
  await page.keyboard.press('Enter')
  await expect(preview).toHaveCount(0)
  await page.keyboard.type('Outra linha')
  await saveAndReload(page)
  await expect(plain).toHaveText(['xxxx', 'Texto livre', 'Outra linha'])
  await expect(editor.locator('li[data-list-marker="d."] > p')).toHaveText('Depois')
})

test('clicar no marcador sugerido confirma o item sem selecionar a lista', async ({ page }) => {
  const { editor, preview } = await suggestFourth(page)
  await preview.click()
  await expect(preview).toHaveAttribute('data-pending-marker', 'd.')
  const point = await preview.evaluate(el => {
    const box = el.getBoundingClientRect()
    const label = getComputedStyle(el, '::before')
    const center = parseFloat(label.left) + parseFloat(label.width) / 2
    return { x: box.left + center * el.currentCSSZoom, y: box.top + box.height / 2 }
  })
  await page.mouse.click(point.x, point.y)
  await expectConfirmed(editor, 'xxxx')
  await expect(editor.locator('.marker-line-picked')).toHaveCount(0)
})
