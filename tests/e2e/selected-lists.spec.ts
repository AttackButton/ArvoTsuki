import type { Locator, Page } from '@playwright/test'
import { expect, launch, test } from './electronFixture'

const editorOf = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const bulletButton = (page: Page) => page.getByRole('button', { name: /^Lista com bullets/ })
const numberButton = (page: Page) => page.getByRole('button', { name: /^Lista numerada/ })

async function openDocument(page: Page, markdown: string, firstLine: string) {
  const id = await page.evaluate(async (source) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const { revision } = await api.readPage(id)
    await api.savePage(id, source, revision)
    return id
  }, markdown)
  await page.reload()
  await expect(editorOf(page).getByText(firstLine, { exact: true })).toBeVisible()
  return id
}

function textPoint(line: Locator, offset: number) {
  return line.evaluate((element, index) => {
    const range = document.createRange()
    range.setStart(element.firstChild!, index)
    range.setEnd(element.firstChild!, index + 1)
    const box = range.getBoundingClientRect()
    return { x: box.left + 1, y: box.top + box.height / 2 }
  }, offset)
}

test('Ctrl+A seguido de Ctrl+; restaura a hierarquia numérica e mantém os reinícios ao salvar', async ({ page }) => {
  const id = await openDocument(page, '7. Tema\n   - Filho\n     1. Neto\n\n<!-- notarium:list-boundary -->\n\n12. Outro', 'Tema')
  const editor = editorOf(page)
  const markers = () => editor.locator('li[data-list-marker]').evaluateAll(items =>
    items.map(item => item.getAttribute('data-list-marker')))
  const expected = ['7.', 'a.', 'i.', '12.']
  await editor.getByText('Neto', { exact: true }).click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+;')
  await expect.poll(markers).toEqual(expected)
  await page.keyboard.press('Control+;')
  await expect.poll(markers).toEqual(expected)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
    .toContain('1. Filho')
  await page.reload()
  await expect.poll(markers).toEqual(expected)
})

test('Ctrl+clique alterna bullets e numeração apenas nas linhas escolhidas e grava o resultado', async ({
  app, page, dataDir,
}) => {
  const md = 'Alfa\n\nEntre as duas\n\n## Gama\n\nOutro intervalo\n\n**Última**'
  const id = await openDocument(page, md, 'Alfa')
  const editor = editorOf(page)
  const expected = ['Alfa', 'Gama', 'Última']
  const skipped = ['Entre as duas', 'Outro intervalo']
  const atRoot = (tag: 'ul' | 'ol') => editor.locator(`:scope > ${tag} > li > :is(p, h2)`)
  // Pick out of document order. "Gama" owns the DOM caret on the last click.
  await editor.getByText('Última', { exact: true }).click()
  await editor.getByText('Alfa', { exact: true }).click({ modifiers: ['Control'] })
  await editor.getByText('Gama', { exact: true }).click({ modifiers: ['Control'] })

  await bulletButton(page).click()
  await expect(atRoot('ul')).toHaveText(expected)
  await expect(editor.locator(':scope > p')).toHaveText(skipped)
  await expect(bulletButton(page)).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Control+;')
  await expect(atRoot('ol')).toHaveText(expected)
  await expect(editor.locator('ol > li > h2')).toHaveText('Gama')
  await expect(editor.locator('ol > li > p > strong')).toHaveText('Última')
  await expect(numberButton(page)).toHaveAttribute('aria-pressed', 'true')

  await numberButton(page).click()
  await expect(editor.locator('li')).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(atRoot('ol')).toHaveText(expected)
  await page.keyboard.press('Control+y')
  await expect(editor.locator('li')).toHaveCount(0)
  // Redo restores the disjoint selection as well as the document.
  await page.keyboard.press('Control+.')
  await expect(atRoot('ul')).toHaveText(expected)
  await expect(editor.locator(':scope > p')).toHaveText(skipped)
  await page.keyboard.press('Control+z')
  await expect(editor.locator('li')).toHaveCount(0)
  await page.keyboard.press('Control+;')
  await expect(atRoot('ol')).toHaveText(expected)
  await page.keyboard.press('Control+s')
  const stored = () => page.evaluate(async (id) => (await window.desktop.readPage(id)).markdown, id)
  await expect.poll(stored).toMatch(/^1\. Alfa\s+Entre as duas\s+1\. ## Gama\s+Outro intervalo\s+1\. \*\*Última\*\*\s*$/)

  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed
  const reopened = await launch(dataDir)
  try {
    const doc = editorOf(await reopened.firstWindow())
    await expect(doc.locator(':scope > ol > li > :is(p, h2)')).toHaveText(expected)
    await expect(doc.locator(':scope > p')).toHaveText(skipped)
    await expect(doc.locator('ol > li > h2')).toHaveText('Gama')
    await expect(doc.locator('ol > li > p > strong')).toHaveText('Última')
  } finally {
    await reopened.close()
  }
})

test('arraste invertido sobre parágrafos e itens aplica um marcador uniforme e preserva as extremidades', async ({
  page,
}) => {
  const md = '9. Anterior\n\nSeparador\n\nPrimeira\n\n- Segunda\n- Terceira\n\nQuarta\n\nLimite\n\n5. Independente'
  await openDocument(page, md, 'Anterior')
  const editor = editorOf(page)
  const anchor = await textPoint(editor.getByText('Quarta', { exact: true }), 4)
  const head = await textPoint(editor.getByText('Primeira', { exact: true }), 2)
  await page.mouse.move(anchor.x, anchor.y)
  await page.mouse.down()
  await page.mouse.move(head.x, head.y, { steps: 6 })
  await page.mouse.up()
  const ends = () => page.evaluate(() => {
    const selection = window.getSelection()!
    return [selection.anchorNode?.textContent, selection.anchorOffset, selection.focusNode?.textContent, selection.focusOffset]
  })
  const initial = ['Quarta', 4, 'Primeira', 2]
  expect(await ends()).toEqual(initial)
  const names = ['Primeira', 'Segunda', 'Terceira', 'Quarta']
  await bulletButton(page).click()
  await expect(editor.locator(':scope > ul > li > p')).toHaveText(names)
  expect(await ends()).toEqual(initial)
  await numberButton(page).click()
  const ordered = editor.locator(':scope > ol')
  await expect(ordered).toHaveCount(3)
  await expect(ordered.nth(1).locator(':scope > li > p')).toHaveText(names)
  await expect(ordered.first()).toHaveAttribute('start', '9')
  await expect(ordered.last()).toHaveAttribute('start', '5')
  expect(await ends()).toEqual(initial)
  await page.keyboard.press('Control+;')
  await expect(editor.locator(':scope > p')).toHaveText(['Separador', ...names, 'Limite'])
  expect(await ends()).toEqual(initial)
})

test('troca marcadores em filhos não contíguos preservando a numeração do pai e as outras sublistas', async ({
  page,
}) => {
  const md = '7. Raiz\n   - Um\n   - Dois\n   - Três\n   - Quatro\n8. Irmã\n\nFora\n\n19. Reinício'
  await openDocument(page, md, 'Raiz')
  const editor = editorOf(page)
  const list = editor.locator(':scope > ol').first()
  await editor.getByText('Dois', { exact: true }).click()
  await editor.getByText('Quatro', { exact: true }).click({ modifiers: ['Control'] })
  await numberButton(page).click()
  await expect(list.locator(':scope > li > ol > li > p')).toHaveText(['Dois', 'Quatro'])
  await expect(list.locator(':scope > li > ul > li > p')).toHaveText(['Um', 'Três'])
  await expect(list.locator(':scope > li > p')).toHaveText(['Raiz', 'Irmã'])
  await expect(list).toHaveAttribute('start', '7')
  await expect(editor.locator(':scope > ol').last()).toHaveAttribute('start', '19')
  await page.keyboard.press('Control+.')
  await expect(list.locator(':scope > li > ul > li > p')).toHaveText(['Um', 'Dois', 'Três', 'Quatro'])
})

for (const gesture of ['texto', 'marcador'] as const) {
  test(`Ctrl+; continua a contagem no mesmo recuo visual pela seleção de ${gesture}`, async ({ page }) => {
    // The third peer is structurally nested under the second, with a compensating indent.
    const branches = [
      '<ul><li><p>Alfa</p></li><li data-item-indent="1"><p>Detalhe A</p></li></ul>',
      '<ul><li data-item-indent="4" data-line-indent="-4"><p>Beta</p>'
        + '<ul><li data-line-indent="-4"><p>Detalhe B</p></li></ul>'
        + '<ul><li data-line-indent="-5"><p>Gama</p></li></ul></li></ul>',
    ]
    const nested = gesture === 'marcador'
    const markdown = nested ? '<ul><li><p>Raiz</p>' + branches.join('') + '</li></ul>' : branches.join('\n\n')
    const id = await openDocument(page, markdown, 'Alfa')
    const editor = editorOf(page)
    const line = (name: string) => editor.getByText(name, { exact: true })
    const peers = ['Alfa', 'Beta', 'Gama']
    if (nested) {
      const box = (await line('Alfa').locator('xpath=parent::li').boundingBox())!
      await page.mouse.click(box.x - 12, box.y + 9)
      await expect(editor.locator('.marker-line-picked')).toHaveText(peers)
    } else {
      await line('Alfa').click()
      for (const name of peers.slice(1)) await line(name).click({ modifiers: ['Control'] })
    }
    const numbers = () => editor.locator('ol > li[data-list-marker]').evaluateAll(items =>
      items.map(item => [item.firstElementChild?.textContent, item.getAttribute('data-list-marker')]))
    const expected = peers.map((name, i) => [name, (nested ? ['a', 'b', 'c'][i] : i + 1) + '.'])
    await page.keyboard.press('Control+;')
    await expect.poll(numbers).toEqual(expected)
    await page.keyboard.press('Control+z')
    await expect(editor.locator('ol')).toHaveCount(0)
    await page.keyboard.press('Control+y')
    await expect.poll(numbers).toEqual(expected)
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
      .toMatch(/<ol\b|^\s*\d+\. /m)
    await page.reload()
    await expect.poll(numbers).toEqual(expected)
  })
}

test('Ctrl+clique exclui uma intercalada de uma faixa selecionada com Shift antes de numerar', async ({
  page,
}) => {
  await openDocument(page, 'Primeiro\n\nExceção\n\nTerceiro\n\nQuarto', 'Primeiro')
  const editor = editorOf(page)
  const line = (name: string) => editor.getByText(name, { exact: true })
  const a = await textPoint(line('Primeiro'), 1)
  const b = await textPoint(line('Quarto'), 2)
  await page.mouse.click(a.x, a.y)
  await page.keyboard.down('Shift')
  await page.mouse.click(b.x, b.y)
  await page.keyboard.up('Shift')
  expect(await page.evaluate(() => window.getSelection()!.toString())).toContain('Terceiro')
  await line('Exceção').click({ modifiers: ['Control'] })
  await numberButton(page).click()
  const lists = editor.locator(':scope > ol')
  await expect(lists).toHaveCount(2)
  await expect(lists.first().locator(':scope > li > p')).toHaveText(['Primeiro'])
  await expect(lists.last().locator(':scope > li > p')).toHaveText(['Terceiro', 'Quarto'])
  await expect(editor.locator(':scope > p')).toHaveText('Exceção')
})
