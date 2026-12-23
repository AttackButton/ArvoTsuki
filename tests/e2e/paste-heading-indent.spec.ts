import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

// Reading the saved level alone misses a heading that measures indentation
// using the size of its own font. Measure the first glyph in editor columns.
async function column(line: Locator) {
  return line.evaluate(async element => {
    await document.fonts.ready
    const root = element.closest<HTMLElement>('.tiptap')!
    const step = parseFloat(getComputedStyle(root).getPropertyValue('--folio-line-step'))
    const text = document.createRange()
    text.selectNodeContents(element.firstChild!)
    const left = (text.getBoundingClientRect().left - root.getBoundingClientRect().left) / root.currentCSSZoom
    return (left + root.scrollLeft) / step
  })
}

async function selectSection(page: Page, reverse: boolean, extra: boolean, action: 'copy' | 'move') {
  await page.evaluate(async move => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const before = move ? ['<p></p>', '<p></p>'] : ['Antes']
    const source = [...before, '<h1 data-indent="2">Plano</h1>', '<p data-indent="2">Corpo</p>',
      '<h6 data-indent="3">Subtítulo</h6>', '<p data-indent="3">Detalhe</p>',
      '<p></p>', '<p></p>', '# Depois', 'Destino'].join('\n\n')
    await api.savePage(id, source, (await api.readPage(id)).revision)
  }, action === 'move')
  await page.reload()
  const note = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const title = note.getByText('Plano', { exact: true })
  await note.getByRole('button', { name: 'Recolher seção: Plano' }).click()
  if (action === 'move') await note.getByRole('button', { name: 'Recolher seção: Depois' }).click()
  const paragraphs = note.locator(':scope > p:visible')
  const first = (await (extra ? paragraphs.first() : title).boundingBox())!
  const last = (await (extra ? paragraphs.nth(action === 'move' ? 3 : 2) : title).boundingBox())!
  const start = { x: first.x + 1, y: first.y + first.height / 2 }
  const end = { x: last.x + last.width - 12, y: last.y + last.height / 2 }
  const [from, to] = reverse ? [end, start] : [start, end]
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 16 })
  await page.mouse.up()
  return { note, title }
}

async function expectColumns(note: Locator, shift: number, copies: number) {
  for (const [name, level] of [['Plano', 2], ['Corpo', 2], ['Subtítulo', 3], ['Detalhe', 3]] as const) {
    const line = note.getByText(name, { exact: true })
    await expect(line).toHaveCount(copies)
    await expect(line.last()).toHaveAttribute('data-indent', String(level + shift))
    expect(await column(line.last())).toBeCloseTo(level + shift, 1)
  }
}

for (const reverse of [false, true]) for (const extra of [false, true]) {
  const selection = (reverse ? ' na seleção invertida' : ' na seleção direta') +
    (extra ? ' com linhas dos dois lados' : '')

  test('Ctrl+V alinha o título recolhido e o corpo' + selection, async ({ page }) => {
    const { note, title } = await selectSection(page, reverse, extra, 'copy')
    await page.keyboard.press('Control+c')
    await expect(note.getByText('Corpo', { exact: true })).toBeHidden()
    await note.getByText('Destino', { exact: true }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
    await page.keyboard.press('Control+v')
    await expect(title).toHaveCount(2)
    await expect(note.getByText('Corpo', { exact: true }).last()).toBeHidden()
    await note.getByRole('button', { name: 'Expandir seção: Plano' }).last().click()
    await expect(note.getByText('Corpo', { exact: true }).first()).toBeHidden()
    await expectColumns(note, 4, 2)
    await expect(note.getByText('Antes', { exact: true })).toHaveCount(extra ? 2 : 1)
    await page.keyboard.press('Control+z')
    await expect(title).toHaveCount(1)
    await expect(note.locator(':scope > p').last()).toHaveAttribute('data-indent', '4')
  })

  test('A alça move o título recolhido e o corpo duas colunas' + selection, async ({ page }) => {
    const { note, title } = await selectSection(page, reverse, extra, 'move')
    const step = await note.evaluate(root => parseFloat(getComputedStyle(root).getPropertyValue('--folio-line-step')))
    const current = (await title.boundingBox())!
    const peer = (await note.getByText('Depois', { exact: true }).boundingBox())!
    await title.hover({ position: { x: 110, y: 20 } })
    const grip = page.locator('.note-move-handle:visible')
    await grip.hover()
    const box = (await grip.boundingBox())!
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 2 * step, box.y + box.height / 2 + peer.y - current.y, { steps: 22 })
    await expect(page.locator('.note-move-guide')).toBeVisible()
    await page.mouse.up()
    await expect(note.locator('h1')).toHaveText(['Depois', 'Plano'])
    await expect(note.getByText('Corpo', { exact: true })).toBeHidden()
    await expect(note.locator(':scope > p[data-indent="2"]')).toHaveCount(extra ? 4 : 0)
    expect(await column(title)).toBeCloseTo(4, 1)
    await note.getByRole('button', { name: 'Expandir seção: Plano' }).click()
    await expectColumns(note, 2, 1)
  })
}
