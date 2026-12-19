import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openNote(page: Page, markdown: string) {
  await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ taskMarkerReplacement: 'none' })
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toBeEditable()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  return editor
}

// Decorations can split the paragraph into several text nodes after each click.
async function clickText(line: Locator, text: string, clickCount: number, ctrl = false) {
  const position = await line.evaluate((el, text) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.textContent!.indexOf(text)
      if (start < 0) continue
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, start + text.length)
      const rect = range.getBoundingClientRect(), block = el.getBoundingClientRect()
      return { x: rect.left + rect.width / 2 - block.left, y: rect.top + rect.height / 2 - block.top }
    }
    throw Error('Trecho ausente na linha selecionada.')
  }, text)
  await line.click({ position, clickCount, modifiers: ctrl ? ['Control'] : [] })
}

async function expectCopy(page: Page, app: ElectronApplication, expected: string, menuTarget?: Locator) {
  await app.evaluate(({ clipboard }) => clipboard.clear())
  if (menuTarget) {
    await menuTarget.click({ button: 'right' })
    await page.getByRole('group', { name: 'Opções da nota' }).getByRole('button', { name: 'Copiar', exact: true }).click()
  } else await page.keyboard.press('Control+c')
  await expect.poll(async () => (await app.evaluate(({ clipboard }) => clipboard.readText())).replaceAll('\r\n', '\n'))
    .toBe(expected)
}

test('duplo clique copia uma palavra e triplo clique copia o texto sem número, caixa ou recuo', async ({ page, app }) => {
  const editor = await openNote(page, '7. [x] Revisar o texto\n8. [ ] Depois\n\n<p data-indent="2">Linha recuada</p>')
  const lines = editor.locator('p')
  await clickText(lines.nth(1), 'Depois', 2)
  await expectCopy(page, app, 'Depois')
  await clickText(lines.first(), 'Revisar', 2)
  await expectCopy(page, app, 'Revisar')
  await clickText(lines.first(), 'texto', 3)
  await expectCopy(page, app, 'Revisar o texto')
  await expect(editor.locator('.text-marker-selected, .text-task-selected')).toHaveCount(0)
  await page.keyboard.press('Shift+ArrowLeft')
  await expectCopy(page, app, 'Revisar o text')
  await clickText(lines.last(), 'recuada', 3)
  await expectCopy(page, app, 'Linha recuada', lines.last())
  await expect(editor.locator('.text-indent-selected')).toHaveCount(0)
})

test('Ctrl alterna palavras e linhas sem perder os demais trechos e só Esc sozinho limpa a seleção', async ({ page, app }) => {
  const editor = await openNote(page, '1. Antes da aula\n2. [x] Rever o conteúdo\n3. Depois da aula')
  const lines = editor.locator('li p')
  await expect(lines).toHaveCount(3)
  const [first, middle, last] = await lines.all()
  await clickText(first, 'Antes', 2)
  await clickText(last, 'Depois', 1, true)
  await clickText(middle, 'conteúdo', 1, true)
  await expectCopy(page, app, 'Antes\nconteúdo\nDepois')
  await clickText(middle, 'conteúdo', 1, true)
  await expectCopy(page, app, 'Antes\nDepois')
  await clickText(middle, ' ', 2, true)
  await expectCopy(page, app, 'Antes\nRever o conteúdo\nDepois')
  await clickText(middle, 'Rever', 1, true)
  await expectCopy(page, app, 'Antes\nRever\nDepois')
  await clickText(middle, 'Rever', 2, true)
  await expectCopy(page, app, 'Antes\nRever o conteúdo\nDepois')
  await clickText(middle, 'conteúdo', 2, true)
  await expectCopy(page, app, 'Antes\nDepois')
  await page.keyboard.press('Control+Escape')
  await expectCopy(page, app, 'Antes\nDepois')
  await page.keyboard.press('Escape')
  await expect(editor.locator('.text-range-picked')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => getSelection()?.isCollapsed)).toBe(true)
})

test('ao copiar e colar, palavras da mesma linha ficam juntas na ordem da nota e mantêm a formatação', async ({ page, app }) => {
  const editor = await openNote(page, '7. [x] Primeiro de **março**\n8. Ignorar\n\n' +
    '<p data-indent="2">Último de abril</p>\n\n<p></p>')
  const lines = editor.locator('p')
  await clickText(lines.nth(2), 'abril', 2)
  await clickText(lines.first(), 'março', 1, true)
  await clickText(lines.nth(2), 'Último', 1, true)
  await clickText(lines.first(), 'Primeiro', 1, true)
  const expected = 'Primeiro março\nÚltimo abril'
  await expectCopy(page, app, expected)
  await expectCopy(page, app, expected, lines.first().locator('strong'))
  await lines.last().click()
  await expect(editor.locator('.text-range-picked')).toHaveCount(0)
  await page.keyboard.press('Control+v')
  await expect(lines).toHaveText(['Primeiro de março', 'Ignorar', 'Último de abril', 'Primeiro março', 'Último abril'])
  await expect(editor.locator('li')).toHaveCount(2)
  await expect(lines.nth(3).locator('strong')).toHaveText('março')
  for (const i of [3, 4]) await expect(lines.nth(i)).not.toHaveAttribute('data-indent')
})

test('a quebra manual separa as linhas selecionadas dentro do mesmo item', async ({ page, app }) => {
  const editor = await openNote(page, '<ol><li><p>Primeira parte<br>Segunda parte</p></li></ol>\n\n<p></p>')
  const line = editor.locator('li p')
  await clickText(line, 'Segunda', 3)
  await expectCopy(page, app, 'Segunda parte')
  await clickText(line, 'Primeira', 2, true)
  await expectCopy(page, app, 'Primeira parte\nSegunda parte')
  await clickText(line, 'Segunda', 1, true)
  await expectCopy(page, app, 'Primeira parte\nSegunda')
  const destination = editor.locator('p').last()
  await destination.click()
  await destination.click({ button: 'right' })
  await page.getByRole('group', { name: 'Opções da nota' }).getByRole('button', { name: 'Colar', exact: true }).click()
  await expect(editor.locator(':scope > p')).toHaveText(['Primeira parte', 'Segunda'])
})

test('Ctrl+duplo usa a seleção anterior ao primeiro clique mesmo com um único trecho', async ({ page, app }) => {
  const editor = await openNote(page, '7. Revisar o texto\n8. Depois')
  const [first, last] = await editor.locator('li p').all()
  await clickText(first, 'Revisar', 2)
  await clickText(first, 'Revisar', 2, true)
  await expectCopy(page, app, 'Revisar o texto')
  await clickText(first, 'texto', 2, true)
  await expect.poll(() => page.evaluate(() => getSelection()?.isCollapsed)).toBe(true)
  await expect(editor.locator('.heading-line-picked, .text-range-picked')).toHaveCount(0)
  await clickText(last, 'Depois', 3)
  await page.keyboard.press('Control+Escape')
  await expectCopy(page, app, 'Depois')
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => getSelection()?.isCollapsed)).toBe(true)
  await page.keyboard.insertText('!')
  await expect(last).toHaveText('Depois!')
})

test('recortar uma linha pelo triplo clique mantém a numeração e a caixa de tarefa após desfazer e salvar', async ({ page, app }) => {
  const editor = await openNote(page, '7. [x] Revisar o texto\n8. Depois')
  const first = editor.locator('li').first()
  await clickText(first.locator('p'), 'texto', 3)
  await page.keyboard.press('Control+x')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Revisar o texto')
  await expect(first.locator('p')).toHaveText('')
  await expect(first).toHaveAttribute('data-list-marker', '7.')
  await expect(first.locator('input')).toBeChecked()
  await page.keyboard.press('Control+z')
  await expect(first.locator('p')).toHaveText('Revisar o texto')
  await expectCopy(page, app, 'Revisar o texto')
  await page.keyboard.insertText('Concluído')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Concluído')
  await page.reload()
  await expect(first.locator('p')).toHaveText('Concluído')
  await expect(first).toHaveAttribute('data-list-marker', '7.')
  await expect(first.locator('input')).toBeChecked()
})
