import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openNote(page: Page, shortcuts: Record<string, string>) {
  await page.evaluate(async shortcuts => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, '7. Origem\n\nRecorte\n\nFim', (await api.readPage(id)).revision)
    await api.setPreferences({ shortcuts })
  }, shortcuts)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor.locator('p')).toHaveText(['Origem', 'Recorte', 'Fim'])
  return editor
}

async function writeClipboard(app: ElectronApplication) {
  await app.evaluate(({ clipboard, ClipboardItem }) => clipboard.write([new ClipboardItem({
    'text/html': '<strong>Negrito</strong>',
    'text/plain': 'Texto simples',
  })]))
}

test('Editar mostra os novos atalhos e a nota deixa de responder às combinações antigas', async ({ page, app }) => {
  const editor = await openNote(page, { copy: 'Alt+c', cut: 'Alt+x', paste: 'Alt+v', pastePlain: 'Alt+p' })
  await page.getByRole('button', { name: 'Editar', exact: true }).click()
  const menu = page.getByRole('group', { name: 'Editar', exact: true })
  for (const [label, keys] of [['Copiar', 'Alt+C'], ['Colar', 'Alt+V'], ['Recortar', 'Alt+X']])
    await expect(menu.getByRole('button', { name: label, exact: true }).locator('kbd')).toHaveText(keys)
  await page.keyboard.press('Escape')

  const read = () => app.evaluate(({ clipboard }) => clipboard.readText())
  await app.evaluate(({ clipboard }) => clipboard.writeText('Anterior'))
  await editor.getByText('Origem', { exact: true }).click()
  await page.keyboard.press('Control+c')
  expect(await read()).toBe('Anterior')
  await page.keyboard.press('Alt+c')
  await expect.poll(read).toBe('7. Origem')

  await editor.getByText('Recorte', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  await page.keyboard.press('Control+x')
  await expect(editor).toContainText('Recorte')
  await page.keyboard.press('Alt+x')
  await expect.poll(read).toBe('Recorte')
  await expect(editor).not.toContainText('Recorte')

  await writeClipboard(app)
  await editor.getByText('Fim', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Control+v')
  await page.keyboard.press('Control+Shift+v')
  await page.keyboard.press('Alt+v')
  const end = editor.locator('p').last()
  await expect(end).toHaveText('FimNegrito')
  await expect(end.locator('strong')).toHaveText('Negrito')
  await page.keyboard.press('Home')
  await page.keyboard.press('Alt+p')
  await expect(end).toHaveText('Texto simplesFimNegrito')
  await expect(end.locator('strong')).toHaveText('Negrito')
})

test('inverter Ctrl+V e Ctrl+Shift+V conserva a formatação da colagem normal mesmo com Shift pressionado', async ({ page, app }) => {
  const editor = await openNote(page, { paste: 'Ctrl+Shift+v', pastePlain: 'Ctrl+v' })
  await writeClipboard(app)
  await editor.press('Control+End')
  await page.keyboard.down('Shift')
  try {
    await page.keyboard.press('Control+v')
    await expect(editor.locator('strong')).toHaveText('Negrito')
  } finally {
    await page.keyboard.up('Shift')
  }
  await page.keyboard.press('Home')
  await page.keyboard.press('Control+v')
  await expect(editor.locator('p').last()).toHaveText('Texto simplesFimNegrito')
})

test('o comando escolhido determina se um endereço é colado como texto ou como link', async ({ page, app }) => {
  const editor = await openNote(page, { paste: 'Ctrl+Shift+v', pastePlain: 'Alt+p' })
  const address = 'https://example.org/guia'
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), address)
  await editor.getByText('Recorte', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  await page.keyboard.press('Alt+p')
  await expect(editor.locator('a[data-plain-web-link]')).toHaveText(address)
  await editor.press('Control+End')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.down('Shift')
  try {
    await page.keyboard.press('Control+v')
    const link = editor.locator('p').last().locator('a')
    await expect(link).toHaveText('Fim')
    await expect(link).toHaveAttribute('href', address)
  } finally {
    await page.keyboard.up('Shift')
  }
})
