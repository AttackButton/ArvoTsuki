import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const upper = 'Todas em maiúsculas'
const sentence = 'Inicial de cada linha em maiúscula'
const words = 'Inicial de cada palavra em maiúscula'
const editorOf = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function openCase(page: Page, label: string) {
  await page.getByRole('button', { name: 'Maiúsculas e minúsculas', exact: true }).click()
  await page.getByRole('button', { name: label, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: label, exact: true })
  await expect(dialog).toBeVisible()
  return dialog
}

async function drag(page: Page, line: Locator, from: number, to: number, control = false) {
  const [start, end] = await line.evaluate((el, offsets) => offsets.map(offset => {
    const r = document.createRange()
    r.setStart(el.firstChild!, offset)
    r.setEnd(el.firstChild!, offset + 1)
    const rect = r.getBoundingClientRect()
    return { x: rect.left + 1, y: rect.top + rect.height / 2 }
  }), [from, to])
  if (control) await page.keyboard.down('Control')
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 6 })
  await page.mouse.up()
  if (control) await page.keyboard.up('Control')
}

test('o menu de caixa usa os caracteres escolhidos com Ctrl e depois pode usar suas linhas', async ({ page }) => {
  const id = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'guia sobre **água**\n\nsem alteração\n\noutra ideia final', (await api.readPage(id)).revision)
    return id
  })
  await page.reload()
  const editor = editorOf(page)
  const paragraphs = editor.locator('p')
  await expect(paragraphs).toHaveText(['guia sobre água', 'sem alteração', 'outra ideia final'])
  await drag(page, paragraphs.nth(0), 0, 4)
  await drag(page, paragraphs.nth(2), 6, 11, true)
  let dialog = await openCase(page, upper)
  await expect(dialog.getByLabel('Aplicar em')).toHaveValue('selection')
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(paragraphs).toHaveText(['GUIA sobre água', 'sem alteração', 'outra IDEIA final'])
  dialog = await openCase(page, sentence)
  await dialog.getByLabel('Aplicar em').selectOption('lines')
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(paragraphs).toHaveText(['Guia sobre água', 'sem alteração', 'Outra ideia final'])
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
    .toContain('Guia sobre **água**')
  await page.reload()
  await expect(paragraphs.nth(2)).toHaveText('Outra ideia final')
})

test('a mudança em lote alcança a pasta e a página escolhidas e permite restaurar o conjunto', async ({ page }) => {
  const ids = await page.evaluate(async () => {
    const api = window.desktop
    const folder = await api.create('notebook', null, 'Letras')
    const inner = await api.create('notebook', folder.id, 'Rascunhos')
    const nested = await api.create('notebook', inner.id, 'Detalhes')
    const a = await api.create('page', inner.id, 'Alfa', 'um **TESTE**')
    const b = await api.create('page', nested.id, 'Beta', 'aÇÃO pÚBLICA')
    const d = await api.create('page', folder.id, 'Untitled', 'mantém TUDO')
    const c = await api.create('page', folder.id, 'Untitled', 'mais PALAVRAS')
    return [a.id, b.id, c.id, d.id]
  })
  await page.reload()
  await expect(editorOf(page)).toBeVisible()
  const read = () => page.evaluate(async ids => Promise.all(ids.map(async id =>
    (await window.desktop.readPage(id)).markdown.trim())), ids)
  const original = await read()
  const dialog = await openCase(page, words)
  await dialog.getByLabel('Aplicar em').selectOption('custom')
  await expect(dialog.getByRole('button', { name: 'Aplicar', exact: true })).toBeDisabled()
  await dialog.getByRole('checkbox', { name: '/Letras/Rascunhos', exact: true }).check()
  await dialog.getByRole('checkbox', { name: '/Letras/Untitled (2/2)', exact: true }).check()
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect.poll(read).toEqual(['Um **Teste**', 'Ação Pública', 'Mais Palavras', original[3]])
  await page.getByRole('button', { name: 'Desfazer alteração em lote' }).click()
  await expect.poll(read).toEqual(original)
})
