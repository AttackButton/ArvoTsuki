import type { Editor } from '@tiptap/core'
import type { Locator, Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function open(page: Page, markdown: string) {
  await page.evaluate(async source => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ showListFoldControls: true })
    await api.savePage(id, source, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  const note = editor(page)
  await expect(note).toBeEditable()
  return note
}

function selection(note: Locator) {
  return note.evaluate(el => {
    const { doc, selection: { from, to, $anchor, $head } } = (el as HTMLElement & { editor: Editor }).editor.state
    return [doc.textBetween(from, to, '\n'), $anchor.parentOffset, $head.parentOffset]
  })
}

test('Alt+↓ desloca o único título numerado fechado e preserva as dobras internas ao reabrir', async ({ page, app, dataDir }) => {
  const note = await open(page, '7. # Plano\n\nTexto\n\n## Etapa\n\n- Pai\n  - Filho')
  for (const label of ['item: Pai', 'seção: Etapa', 'seção: Plano'])
    await note.getByRole('button', { name: 'Recolher ' + label, exact: true }).click()
  async function check(current: Locator, count: number) {
    const blanks = Array<string>(count).fill('')
    await expect(current.locator(':scope > :visible')).toHaveText([...blanks, 'Plano'])
    await expect(current.locator(':scope > *')).toHaveText([...blanks, 'Plano', 'Texto', 'Etapa', 'PaiFilho'])
    await expect(current.locator('ol > li')).toHaveAttribute('data-list-marker', '7.')
    await expect(current.locator('h1 .heading-fold-toggle')).toHaveAttribute('aria-expanded', 'false')
  }
  await note.locator('h1').click()
  await page.keyboard.press('Control+t')
  await expect.poll(() => selection(note)).toEqual(['Plano', 0, 5])
  await page.keyboard.press('Alt+ArrowUp')
  await check(note, 0)
  await page.keyboard.press('Alt+ArrowDown')
  await check(note, 1)
  expect(await selection(note)).toEqual(['Plano', 0, 5])
  await page.keyboard.press('Control+z')
  await check(note, 0)
  await page.keyboard.press('Control+y')
  await check(note, 1)
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const loaded = editor(await reopened.firstWindow())
    await check(loaded, 1)
    await loaded.getByRole('button', { name: 'Expandir seção: Plano' }).click()
    await expect(loaded.locator(':scope > :visible')).toHaveText(['', 'Plano', 'Texto', 'Etapa'])
    await loaded.getByRole('button', { name: 'Expandir seção: Etapa' }).click()
    await expect(loaded.locator('ul li:visible > p')).toHaveText(['Pai'])
    await loaded.getByRole('button', { name: 'Expandir item: Pai' }).click()
    await expect(loaded.locator('ul li:visible > p')).toHaveText(['Pai', 'Filho'])
  } finally { await closeTestApp(reopened) }
})

test('Alt+↓ atravessa linhas existentes antes de criar uma linha por passo no fim da nota', async ({ page }) => {
  const note = await open(page, 'Texto\n\nDepois\n\n<p></p>\n\n<p></p>')
  const rows = note.locator(':scope > p')
  await rows.first().click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  for (const expected of [
    ['Depois', 'Texto', '', ''],
    ['Depois', '', 'Texto', ''],
    ['Depois', '', '', 'Texto'],
    ['Depois', '', '', '', 'Texto'],
    ['Depois', '', '', '', '', 'Texto'],
  ]) {
    await page.keyboard.press('Alt+ArrowDown')
    await expect(rows).toHaveText(expected)
    expect(await selection(note)).toEqual(['', 1, 1])
  }
  await page.keyboard.press('Alt+ArrowUp')
  await expect(rows).toHaveText(['Depois', '', '', '', 'Texto', ''])
  await page.keyboard.press('Alt+ArrowDown')
  await expect(rows).toHaveText(['Depois', '', '', '', '', 'Texto'])
})

test('Alt+↓ acrescenta uma linha antes do grupo no fim e conserva a seleção invertida', async ({ page }) => {
  const note = await open(page, 'Antes\n\nParte\n\nFinal')
  const rows = note.locator(':scope > p')
  await rows.last().click()
  for (const key of ['End', 'Shift+ArrowUp', 'Shift+Home']) await page.keyboard.press(key)
  const picked = ['Parte\nFinal', 5, 0]
  await expect.poll(() => selection(note)).toEqual(picked)
  await page.keyboard.press('Alt+ArrowDown')
  await expect(rows).toHaveText(['Antes', '', 'Parte', 'Final'])
  expect(await selection(note)).toEqual(picked)
  await page.keyboard.press('Control+z')
  await expect(rows).toHaveText(['Antes', 'Parte', 'Final'])
  expect(await selection(note)).toEqual(picked)
})
