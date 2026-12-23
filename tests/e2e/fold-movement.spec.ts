import type { Editor } from '@tiptap/core'
import type { Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
async function open(page: Page, markdown: string) {
  await page.evaluate(async source => {
    const api = window.desktop
    await api.setPreferences({ showListFoldControls: true })
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, source, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  await expect(editor(page)).toBeEditable()
  return editor(page)
}

test('Alt+↓ leva seção, subtítulo e lista recolhidos juntos e conserva os três ao reabrir', async ({ page, app, dataDir }) => {
  const note = await open(page, '## Plano\n\nTexto\n\n### Etapa\n\n7. Pai\n   - Filho\n\n## Outra\n\nCorpo\n\n## Fim')
  for (const label of ['item: Pai', 'seção: Etapa', 'seção: Plano'])
    await note.getByRole('button', { name: 'Recolher ' + label, exact: true }).click()
  await note.locator('h2').first().click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Alt+ArrowDown')
  const rows = note.locator(':scope > *')
  await expect(rows).toHaveText(['Outra', 'Plano', 'Texto', 'Etapa', 'PaiFilho', 'Corpo', 'Fim'])
  await expect(note.locator(':scope > :visible')).toHaveText(['Outra', 'Plano', 'Corpo', 'Fim'])
  expect(await page.evaluate(() => window.getSelection()?.anchorOffset)).toBe(1)
  await page.keyboard.press('Control+z')
  await expect(note.locator(':scope > :visible')).toHaveText(['Plano', 'Outra', 'Corpo', 'Fim'])
  await page.keyboard.press('Control+y')
  await expect(note.locator(':scope > :visible')).toHaveText(['Outra', 'Plano', 'Corpo', 'Fim'])
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const loaded = editor(await reopened.firstWindow())
    await expect(loaded.locator(':scope > :visible')).toHaveText(['Outra', 'Plano', 'Corpo', 'Fim'])
    for (const label of ['seção: Plano', 'seção: Etapa', 'item: Pai'])
      await loaded.getByRole('button', { name: 'Expandir ' + label, exact: true }).click()
    await expect(loaded.locator('li:visible > p')).toHaveText(['Pai', 'Filho'])
    await expect(loaded.locator('ol > li')).toHaveAttribute('data-list-marker', '7.')
  } finally { await closeTestApp(reopened) }
})

test('a guia de arraste pula o corpo invisível sem separar o trecho recolhido', async ({ page }) => {
  const passage = ['Tema', 'Um', 'Dois'].map(s => '<p data-fold-group="c1a2cd97-2d7a-408b-9f0c-33d7b40f0451">' + s + '</p>')
  const note = await open(page, ['Antes', '<table><tr><td>Grade</td></tr></table>', ...passage, 'Fim'].join('\n\n'))
  await note.getByRole('button', { name: 'Recolher trecho: Tema' }).click()
  const title = (await note.getByText('Tema', { exact: true }).boundingBox())!
  const table = (await note.locator('.tableWrapper').boundingBox())!
  await note.locator('td').hover()
  const grip = page.locator('.note-move-handle:visible')
  await grip.hover()
  const button = (await grip.boundingBox())!
  await page.mouse.down()
  const dy = title.y + title.height - table.y - table.height
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2 + dy, { steps: 6 })
  await expect(page.locator('.note-move-guide')).toBeVisible()
  await expect(note.locator('p:visible')).toHaveText(['Antes', 'Grade', 'Tema', 'Fim'])
  await page.mouse.up()
  await expect(note.locator('p')).toHaveText(['Antes', 'Tema', 'Um', 'Dois', 'Grade', 'Fim'])
  await expect(note.locator('p:visible')).toHaveText(['Antes', 'Tema', 'Grade', 'Fim'])
  await page.keyboard.press('Control+z')
  await expect(note.locator('p:visible')).toHaveText(['Antes', 'Grade', 'Tema', 'Fim'])
})

test('dois títulos iguais levam seus próprios textos ao mudar de ordem e reabrir', async ({ page, app, dataDir }) => {
  const note = await open(page, '## Tema\n\nUm\n\n## Tema\n\nDois\n\n# Fim')
  const rows = note.locator(':scope > *')
  for (let i = 0; i < 2; i++)
    await note.getByRole('button', { name: 'Recolher seção: Tema' }).first().click()
  await note.locator('h2').first().click()
  await page.keyboard.press('Control+t')
  await page.keyboard.press('Alt+ArrowDown')
  await expect(rows).toHaveText(['Tema', 'Dois', 'Tema', 'Um', 'Fim'])
  await expect(note.locator('p:visible')).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(rows).toHaveText(['Tema', 'Um', 'Tema', 'Dois', 'Fim'])
  await expect(note.locator('p:visible')).toHaveCount(0)
  await page.keyboard.press('Control+y')
  await expect(rows).toHaveText(['Tema', 'Dois', 'Tema', 'Um', 'Fim'])
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const loaded = editor(await reopened.firstWindow())
    const toggles = loaded.getByRole('button', { name: 'Expandir seção: Tema' })
    await expect(toggles).toHaveCount(2)
    await toggles.first().click()
    await expect(loaded.locator('p:visible')).toHaveText(['Dois'])
    await toggles.click()
    await expect(loaded.locator('p:visible')).toHaveText(['Dois', 'Um'])
  } finally { await closeTestApp(reopened) }
})

test('arrastar um título percorre as linhas entre as seções e conta o próximo título uma vez', async ({ page }) => {
  const note = await open(page, '## Alfa\n\nUm\n\n<p></p>\n\n<p></p>\n\n## Beta\n\nDois')
  for (const label of ['Alfa', 'Beta'])
    await note.getByRole('button', { name: 'Recolher seção: ' + label, exact: true }).click()
  const rows = note.locator(':scope > :visible')
  await expect(rows).toHaveText(['Alfa', '', '', 'Beta'])
  await rows.nth(1).click()
  await page.keyboard.type('Livre')
  await expect(rows).toHaveText(['Alfa', 'Livre', '', 'Beta'])
  const first = (await rows.first().boundingBox())!
  const next = (await rows.last().boundingBox())!
  await rows.first().click()
  await page.keyboard.press('Control+t')
  const grip = page.locator('.note-move-handle:visible')
  await grip.hover()
  const box = (await grip.boundingBox())!
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.down()
  await page.mouse.move(x, y + next.y - first.y - first.height, { steps: 6 })
  await expect(page.locator('.note-move-layer')).toBeVisible()
  await expect(page.locator('.note-move-guide')).toBeVisible()
  await expect(page.locator('.note-move-badge')).toContainText('↓ 2')
  await page.mouse.move(x, y + next.y - first.y, { steps: 6 })
  await expect(page.locator('.note-move-badge')).toContainText('↓ 3')
  await page.mouse.up()
  await expect(rows).toHaveText(['Livre', '', 'Beta', 'Alfa'])
  await expect(note.locator(':scope > *')).toHaveText(['Livre', '', 'Beta', 'Dois', 'Alfa', 'Um'])
  await page.keyboard.press('Alt+ArrowUp')
  await expect(rows).toHaveText(['Livre', '', 'Alfa', 'Beta'])
  await page.keyboard.press('Control+z')
  await expect(rows).toHaveText(['Livre', '', 'Beta', 'Alfa'])
})

for (const whole of [false, true]) {
  test('arrasta o título recolhido após selecionar ' + (whole ? 'a seção' : 'a linha') + ' com Ctrl+T', async ({ page }) => {
    const note = await open(page, 'Antes\n\n## Plano\n\n### Sub\n\nDetalhe\n\n## Outra\n\nCorpo\n\n## Fim')
    const title = note.locator('h2').filter({ hasText: 'Plano' })
    await title.click()
    for (const label of ['Sub', 'Plano', 'Outra'])
      await note.getByRole('button', { name: 'Recolher seção: ' + label, exact: true }).click()
    await page.keyboard.press('Control+t')
    if (whole) await page.keyboard.press('Control+t')
    const selected = () => note.evaluate(el => {
      const { doc, selection } = (el as HTMLElement & { editor: Editor }).editor.state
      return doc.textBetween(selection.from, selection.to, '\n')
    })
    const text = whole ? 'Plano\nSub\nDetalhe' : 'Plano'
    await expect.poll(selected).toBe(text)
    await page.keyboard.press('Alt+ArrowUp')
    await expect(note.locator(':scope > :visible')).toHaveText(['Plano', 'Antes', 'Outra', 'Fim'])
    await expect.poll(selected).toBe(text)
    await page.keyboard.press('Alt+ArrowDown')
    await expect(note.locator(':scope > :visible')).toHaveText(['Antes', 'Plano', 'Outra', 'Fim'])
    const first = (await title.boundingBox())!
    const other = (await note.locator('h2').filter({ hasText: 'Outra' }).boundingBox())!
    await title.hover({ position: { x: 12, y: 12 } })
    const grip = page.locator('.note-move-handle:visible')
    await expect(grip).toBeVisible()
    await grip.hover()
    const box = (await grip.boundingBox())!
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + other.y - first.y, { steps: 8 })
    await expect(page.locator('.note-move-guide')).toBeVisible()
    await page.mouse.up()
    await expect(note.locator(':scope > *')).toHaveText(['Antes', 'Outra', 'Corpo', 'Plano', 'Sub', 'Detalhe', 'Fim'])
    await expect(note.locator(':scope > :visible')).toHaveText(['Antes', 'Outra', 'Plano', 'Fim'])
    await expect.poll(selected).toBe(text)
    await page.keyboard.press('Alt+ArrowUp')
    await expect(note.locator(':scope > :visible')).toHaveText(['Antes', 'Plano', 'Outra', 'Fim'])
    await expect.poll(selected).toBe(text)
    await note.getByRole('button', { name: 'Expandir seção: Plano' }).click()
    await expect(note.locator(':scope > :visible')).toHaveText(['Antes', 'Plano', 'Sub', 'Outra', 'Fim'])
  })
}
