import type { Editor } from '@tiptap/core'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function open(page: Page, markdown: string, titles: string[]) {
  await page.evaluate(async source => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, source, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  const note = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  for (const title of titles)
    await note.getByRole('button', { name: 'Recolher seção: ' + title, exact: true }).click()
  return note
}

function range(note: Locator) {
  return note.evaluate(el => {
    const { doc, selection } = (el as HTMLElement & { editor: Editor }).editor.state
    return {
      anchor: selection.$anchor.parentOffset,
      head: selection.$head.parentOffset,
      reverse: selection.anchor > selection.head,
      text: doc.textBetween(selection.from, selection.to, '\n'),
    }
  })
}

for (const reverse of [true, false]) {
  const path = reverse ? 'do espaço livre até o último título' : 'do último título até o espaço livre'
  test('arrastar ' + path + ' mantém a seção fechada', async ({ page }) => {
    const note = await open(page, '# Antes\n\nAlgo\n\n# Plano\n\n- Item\n\n## Sub\n\nDetalhe', ['Sub', 'Antes', 'Plano'])
    const title = note.locator('h1').last()
    const visible = note.locator(':scope > :visible')
    await expect(visible).toHaveText(['Antes', 'Plano'])
    const box = (await title.boundingBox())!
    const start = { x: box.x + 1, y: box.y + box.height / 2 }
    const below = { x: box.x + 32, y: box.y + box.height + (reverse ? 5 : 80) }
    const [from, to] = reverse ? [below, start] : [start, below]
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await expect(visible).toHaveText(['Antes', 'Plano'])
    const anchor = reverse ? 5 : 0
    expect(await range(note)).toEqual({ anchor, head: anchor, reverse: false, text: '' })
    await page.mouse.move(to.x, to.y, { steps: 14 })
    await page.mouse.up()
    await expect(visible).toHaveText(['Antes', 'Plano'])
    expect(await range(note)).toEqual({ anchor, head: reverse ? 0 : 5, reverse, text: 'Plano' })
    await title.hover({ position: { x: 15, y: 15 } })
    await expect(page.locator('.note-move-handle:visible')).toBeVisible()
    await page.keyboard.press('Alt+ArrowUp')
    await expect(visible).toHaveText(['Plano', 'Antes'])
    await page.keyboard.press('Control+z')
    await expect(visible).toHaveText(['Antes', 'Plano'])
    await note.getByRole('button', { name: 'Expandir seção: Plano' }).click()
    await expect(visible).toHaveText(['Antes', 'Plano', 'Item', 'Sub'])
  })
}

test('arrastar entre o fim do título e o começo da linha visível seguinte preserva o conteúdo oculto', async ({ page }) => {
  const note = await open(page, '# Plano\n\nTexto\n\n# Outro', ['Plano'])
  const title = (await note.locator('h1').first().boundingBox())!
  const next = (await note.locator('h1').last().boundingBox())!
  await page.mouse.move(next.x + 1, next.y + next.height / 2)
  await page.mouse.down()
  await page.mouse.move(title.x + title.width / 2, title.y + title.height / 2, { steps: 9 })
  await page.mouse.up()
  expect(await range(note)).toEqual({ anchor: 0, head: 0, reverse: true, text: 'Plano\nTexto\n' })
  await expect(note.locator('p')).toBeHidden()
  await page.keyboard.press('Delete')
  await expect(note.locator('p')).toBeVisible()
  await expect(note.locator(':scope > *')).toHaveText(['Plano', 'Texto', 'Outro'])
})

test('seleciona de uma linha vazia até outra nos dois sentidos com três títulos recolhidos', async ({ page }) => {
  const gap = ['<p></p>', '<p></p>', '<p></p>']
  const source = ['# Antes', 'A', ...gap, '# Plano', 'Detalhe', ...gap, '# Depois', 'B']
  const note = await open(page, source.join('\n\n'), ['Antes', 'Plano', 'Depois'])
  const blanks = note.locator('p:visible')
  await expect(blanks).toHaveCount(6)
  const upper = (await blanks.nth(1).boundingBox())!
  const lower = (await blanks.nth(4).boundingBox())!
  for (const reverse of [false, true]) {
    const [from, to] = reverse ? [lower, upper] : [upper, lower]
    await page.mouse.move(from.x + 5, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x + 5, to.y + to.height / 2, { steps: 24 })
    await page.mouse.up()
    expect(await range(note)).toEqual({ anchor: 0, head: 0, reverse, text: '\n\nPlano\nDetalhe\n\n' })
    await expect(blanks).toHaveText(['', '', '', '', '', ''])
    await page.keyboard.press('Escape')
  }
})

test('clique abaixo do último título com marcador deixa Enter criar a primeira linha externa', async ({ page }) => {
  const note = await open(page, 'Antes\n\n1. ## Plano\n\nTexto', ['Plano'])
  const title = (await note.locator('h2').boundingBox())!
  await page.mouse.click(title.x + 20, title.y + title.height + 12)
  await expect(note.getByText('Texto', { exact: true })).toBeHidden()
  expect(await range(note)).toEqual({ anchor: 5, head: 5, reverse: false, text: '' })
  await page.keyboard.press('Enter')
  await page.keyboard.type('Depois')
  await expect(note.locator(':scope > :visible')).toHaveText(['Antes', 'Plano', 'Depois'])
  await expect(note.locator('li h2')).toHaveText('Plano')
})
