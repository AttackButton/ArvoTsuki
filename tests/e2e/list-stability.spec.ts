import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

async function openMarkdown(page: Page, markdown: string, firstText: string) {
  await page.evaluate(async (text) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const { revision } = await api.readPage(id)
    await api.savePage(id, text, revision)
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toContainText(firstText)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  return editor
}

async function lines(editor: Locator) {
  return editor.evaluate((el) => {
    const origin = el.closest('.paper')!.getBoundingClientRect()
    return [...el.querySelectorAll('p, h1, h2, h3, h4, h5, h6')]
      .filter((line) => line.textContent)
      .map((line) => {
        const range = document.createRange()
        range.selectNodeContents(line)
        const text = range.getClientRects()[0]
        return { text: line.textContent!, top: text.top - origin.top, left: text.left - origin.left }
      })
  })
}

type Lines = Awaited<ReturnType<typeof lines>>

function expectSameColumns(before: Lines, after: Lines) {
  expect(after.map(row => row.text)).toEqual(before.map(row => row.text))
  after.forEach((row, i) => expect(Math.abs(row.left - before[i].left), row.text).toBeLessThan(1))
}

async function expectSameHeights(editor: Locator, before: Lines) {
  const after = await lines(editor)
  expect(after.map((line) => line.text)).toEqual(before.map((line) => line.text))
  const shifts = after.map((line, index) => line.top - before[index].top)
  const summary = after.map((line, i) => `${line.text}: ${shifts[i]}px`).join(', ')
  expect(Math.max(...shifts.map(Math.abs)), summary).toBeLessThanOrEqual(0.5)
}

async function caretAt(page: Page, text: string) {
  const line = page.getByRole('textbox', { name: 'Conteúdo da nota' }).getByText(text, { exact: true })
  const point = await line.evaluate((el) => {
    const range = document.createRange()
    range.setStart(el.firstChild!, 0)
    range.setEnd(el.firstChild!, 1)
    const box = range.getBoundingClientRect()
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
  })
  await page.mouse.click(point.x, point.y)
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  expect(await page.evaluate(() => getSelection()?.anchorNode?.textContent)).toBe(text)
}

test('marcadores em qualquer linha mantêm a posição do texto e dos parágrafos vizinhos', async ({ page }) => {
  const editor = await openMarkdown(page, 'Primeira\n\nCentral\n\nÚltima\n', 'Primeira')
  const base = await lines(editor)
  const tasks = page.getByRole('button', { name: 'Lista de tarefas', exact: true })
  for (const { text } of base) {
    await caretAt(page, text)
    await page.keyboard.press('Control+.')
    await expect(editor.locator('ul > li > p')).toHaveText(text)
    await expectSameHeights(editor, base)
    await page.keyboard.press('Control+;')
    await expect(editor.locator('ol > li > p')).toHaveText(text)
    await expectSameHeights(editor, base)
    await tasks.click()
    await expect(editor.locator('ol > li[data-task-checked=false] > p')).toHaveText(text)
    await expectSameHeights(editor, base)
    await tasks.click()
    await expect(editor.locator('ol > li[data-task-checked=true] > p')).toHaveText(text)
    await tasks.click()
    await expect(editor.locator('ol > li:not([data-task-checked]) > p')).toHaveText(text)
    await page.keyboard.press('Control+;')
    await tasks.click()
    await expect(editor.locator('ul[data-type=taskList] li > div > p')).toHaveText(text)
    await expectSameHeights(editor, base)
    await tasks.click()
    await expect(editor.getByRole('checkbox')).toBeChecked()
    await tasks.click()
    await expect(editor.locator('li')).toHaveCount(0)
    await expectSameHeights(editor, base)
  }
})

test('separar listas e desmarcar um item com filhos mantém títulos e linhas nas mesmas alturas', async ({
  page,
}) => {
  const md = '# Abertura\n\nPrimeiro\n\n1. Antes\n2. Pai\n   - Filho\n   - Irmão\n3. Depois\n\nFim\n\n## Seção\n'
  const editor = await openMarkdown(page, md, 'Abertura')
  const base = await lines(editor)
  await caretAt(page, 'Pai')
  await page.keyboard.press('Control+;')
  const group = editor.locator('[data-notarium=unmarked-item]')
  await expect(group.locator('li > p')).toHaveText(['Filho', 'Irmão'])
  await expectSameHeights(editor, base)
  await page.keyboard.press('Control+.')
  await expect(editor.locator(':scope > ol')).toHaveCount(2)
  await expect(editor.locator(':scope > ul > li > p')).toHaveText('Pai')
  await expectSameHeights(editor, base)
  await page.keyboard.press('Control+;')
  await expect(editor.locator(':scope > ol > li > p')).toHaveText(['Antes', 'Pai', 'Depois'])
  await expectSameHeights(editor, base)
  await caretAt(page, 'Filho')
  await page.keyboard.press('Control+.')
  await expect(editor.locator('li > p').filter({ hasText: /^Filho$/ })).toHaveCount(1)
  await expectSameHeights(editor, base)
})

test('marcar títulos conserva o nível, a tipografia e a posição sem criar uma linha vazia', async ({
  page,
}) => {
  const editor = await openMarkdown(page, '# Primeiro título\n\nAntes\n\n## Título interno\n\nDepois\n', 'Primeiro título')
  const base = await lines(editor)
  for (const [text, tag] of [['Primeiro título', 'h1'], ['Título interno', 'h2']]) {
    await caretAt(page, text)
    const typography = () => editor.locator(tag).evaluate((el) => {
      const style = getComputedStyle(el)
      return [style.fontSize, style.lineHeight, style.fontWeight]
    })
    const original = await typography()
    await page.keyboard.press('Control+.')
    await expect(editor.locator('li > ' + tag + ':first-child')).toHaveText(text)
    expect(await typography()).toEqual(original)
    await expectSameHeights(editor, base)
    await page.keyboard.press('Control+;')
    await expect(editor.locator('ol > li > ' + tag + ':first-child')).toHaveText(text)
    await expectSameHeights(editor, base)
    const tasks = page.getByRole('button', { name: 'Lista de tarefas', exact: true })
    await tasks.click()
    await expect(editor.locator('ol > li[data-task-checked=false] > ' + tag)).toHaveText(text)
    await expectSameHeights(editor, base)
    await tasks.click()
    await expect(editor.locator('ol > li[data-task-checked=true] > ' + tag)).toHaveText(text)
    await tasks.click()
    await page.keyboard.press('Control+;')
    await tasks.click()
    await expect(editor.locator('ul[data-type=taskList] > li > div > ' + tag + ':first-child')).toHaveText(text)
    await expectSameHeights(editor, base)
    await tasks.click()
    await expect(editor.getByRole('checkbox')).toBeChecked()
    await tasks.click()
    await expect(editor.locator(':scope > ' + tag)).toHaveText(text)
    await expectSameHeights(editor, base)
  }
})

async function stepSize(editor: Locator) {
  return editor.evaluate((el) => {
    const context = document.createElement('canvas').getContext('2d')!
    const style = getComputedStyle(el)
    context.font = style.fontSize + ' ' + style.fontFamily
    return 4 * context.measureText('0').width
  })
}

function caretColumn(editor: Locator) {
  return editor.evaluate(el => {
    const node = getSelection()!.anchorNode!
    const paragraph = (node instanceof Element ? node : node.parentElement!).closest('p')!
    const left = paragraph.getBoundingClientRect().left + parseFloat(getComputedStyle(paragraph).paddingInlineStart)
    return left - el.closest('.paper')!.getBoundingClientRect().left
  })
}

async function expectIndent(editor: Locator, base: Lines, steps: number[]) {
  const current = await lines(editor)
  const step = await stepSize(editor)
  expect(current.map((line) => line.text)).toEqual(base.map((line) => line.text))
  for (const [i, line] of current.entries()) {
    const actual = line.left - base[i].left
    expect(Math.abs(actual - steps[i] * step), `${line.text}: deslocamento de ${actual}px`).toBeLessThan(1)
  }
  await expectSameHeights(editor, base)
}

test('botão e atalho devolvem o pai à margem e Backspace conserva a coluna na primeira etapa', async ({ page }) => {
  const editor = await openMarkdown(page, '7. Anterior\n8. Pai\n   - Filho\n     1. Neto\n9. Seguinte', 'Pai')
  const parent = editor.getByText('Pai', { exact: true })
  const marked = editor.locator('ol > li > p:first-child').filter({ hasText: /^Pai$/ })
  const button = page.getByRole('button', { name: /^Lista numerada/ })
  const base = await lines(editor)
  const stationary = base.map(() => 0)
  for (const trigger of ['Backspace', 'Control+;', 'botão']) {
    await parent.click()
    await page.keyboard.press('Home')
    if (trigger === 'botão') await button.click()
    else await page.keyboard.press(trigger)
    await expect(marked).toHaveCount(0)
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await expectIndent(editor, base, trigger === 'Backspace' ? stationary : [0, -1, 0, 0, 0])
    expect(await page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset])).toEqual(['Pai', 0])
    await page.keyboard.press('Control+z')
    await expect(marked).toBeVisible()
    await expectIndent(editor, base, stationary)
  }
  await parent.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('unmarked-item')
  await page.reload()
  await expect(parent).toBeVisible()
  await expect(marked).toHaveCount(0)
  await expectIndent(editor, base, stationary)
  await caretAt(page, 'Pai')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Backspace')
  await expect(marked).toHaveCount(0)
  await expectIndent(editor, base, [0, -1, -1, -1, 0])
  expect(await page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset])).toEqual(['Pai', 0])
  await page.keyboard.press('Control+z')
  await expectIndent(editor, base, stationary)
  await button.click()
  await expect(marked).toBeVisible()
  await expectIndent(editor, base, stationary)
})

test('retirar 18888. devolve o título à margem sem deslocar o filho nem o próximo item', async ({ page }) => {
  const editor = await openMarkdown(page, '18888. ## Título\n       - Filho\n18889. Outra linha\n\nMargem', 'Título')
  const title = editor.getByRole('heading', { name: 'Título', level: 2 })
  const base = await lines(editor)
  const stationary = base.map(() => 0)
  await caretAt(page, 'Título')
  await page.keyboard.press('ArrowLeft')
  expect(await page.evaluate(() => getSelection()?.anchorOffset)).toBe(0)
  await page.keyboard.press('Control+;')
  await expect(editor.locator('li > h2')).toHaveCount(0)
  await expect(title).toBeVisible()
  expectSameColumns([{ ...base[0], left: base[3].left }, ...base.slice(1)], await lines(editor))
  await expectSameHeights(editor, base)
  await page.keyboard.press('Control+z')
  await expect(editor.locator('ol > li > h2')).toHaveText('Título')
  await expectIndent(editor, base, stationary)
  const bullet = page.getByRole('button', { name: /^Lista com bullets/ })
  await editor.getByText('Filho', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await expect(bullet).toHaveAttribute('aria-pressed', 'false')
  await expectIndent(editor, base, stationary)
  await page.keyboard.press('Control+.')
  await expect(bullet).toHaveAttribute('aria-pressed', 'true')
  await expectIndent(editor, base, stationary)
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await expect(editor.locator('[data-pending-marker]')).toHaveCount(1)
  await page.keyboard.press('Backspace')
  await expect(editor.locator('[data-pending-marker]')).toHaveCount(0)
  await page.keyboard.press('Backspace')
  const result = await lines(editor)
  expect(result.map(line => line.text)).toEqual(base.map(line => line.text))
  expect(Math.abs(result[1].left - result[3].left)).toBeLessThan(1)
})

test('Backspace na margem une um antigo item numerado à linha anterior e conserva seu filho ao reabrir', async ({ page }) => {
  const editor = await openMarkdown(page, '1. Alfa\n2. Beta\n   - Filho\n3. Gama', 'Alfa')
  await editor.getByText('Beta', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace') // retira o número
  await page.keyboard.press('Backspace') // volta à margem
  const paragraphs = editor.locator('p')
  await expect(paragraphs).toHaveText(['Alfa', 'Beta', 'Filho', 'Gama'])
  await page.keyboard.press('Backspace')
  await expect(paragraphs).toHaveText(['AlfaBeta', 'Filho', 'Gama'])
  expect(await page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset]))
    .toEqual(['AlfaBeta', 4])

  await page.keyboard.press('Control+z')
  await expect(paragraphs).toHaveText(['Alfa', 'Beta', 'Filho', 'Gama'])
  await page.keyboard.press('Control+y')
  await expect(paragraphs).toHaveText(['AlfaBeta', 'Filho', 'Gama'])
  await page.keyboard.press('Control+s')
  await expect(page.getByText('Salvo', { exact: true })).toBeVisible()
  await page.reload()
  await expect(paragraphs).toHaveText(['AlfaBeta', 'Filho', 'Gama'])
  await expect(editor.locator('ol > li > p')).toHaveText(['AlfaBeta', 'Gama'])
  await expect(editor.locator('ul > li > p')).toHaveText('Filho')
})

test('Backspace na margem depois de remover um bullet aninhado volta ao fim do texto anterior', async ({ page }) => {
  const editor = await openMarkdown(page, '1. Alfa\n   - Beta\n\nFim', 'Alfa')
  await editor.getByText('Beta', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await expect(editor.locator('[data-pending-marker]')).toHaveAttribute('data-pending-marker', '2.')
  await page.keyboard.press('Backspace')
  await expect(editor.locator('[data-pending-marker]')).toHaveCount(0)
  await page.keyboard.press('Backspace')
  const before = await lines(editor)
  expect(before.map(line => line.text)).toEqual(['Alfa', 'Beta', 'Fim'])
  expect(Math.abs(before[1].left - before[2].left)).toBeLessThan(1)
  await page.keyboard.press('Backspace')
  await page.keyboard.insertText('|')
  await expect(editor.locator('p')).toHaveText(['Alfa|Beta', 'Fim'])
  await expect(editor.locator('ol > li > p')).toHaveText('Alfa|Beta')
})

test('Backspace na margem atravessa uma linha vazia por vez e conserva o recuo da linha acima', async ({ page }) => {
  const markdown = 'Alfa\n\n<p data-indent="2"></p>\n\n<p></p>\n\nBeta'
  const editor = await openMarkdown(page, markdown, 'Alfa')
  const paragraphs = editor.locator('p')
  await expect(paragraphs).toHaveText(['Alfa', '', '', 'Beta'])
  await editor.getByText('Beta', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await expect(paragraphs).toHaveText(['Alfa', '', 'Beta'])
  await expect(paragraphs.nth(1)).toHaveAttribute('data-indent', '2')
  await page.keyboard.press('Backspace')
  await expect(paragraphs).toHaveText(['Alfa', 'Beta'])
  await expect(paragraphs.nth(1)).toHaveAttribute('data-indent', '2')
  await page.keyboard.insertText('|')
  await expect(paragraphs.nth(1)).toHaveText('|Beta')
})

test('Delete no fim do item apaga uma linha em branco inteira por toque e mantém o cursor no item', async ({ page }) => {
  const markdown = '7. Origem\n\n<p data-indent="4">&nbsp;</p>\n\n'
    + '<div data-notarium="unmarked-item" data-item-indent="2"><p data-indent="1"></p></div>\n\n'
    + '<p></p>\n\n12. Seguinte'
  const editor = await openMarkdown(page, markdown, 'Origem')
  const paragraphs = editor.locator('p')
  const numbers = editor.locator('li[data-list-marker]')
  const blankIndents = () => paragraphs.evaluateAll(nodes => nodes.filter(p => !p.textContent?.trim())
    .map(p => [p.getAttribute('data-indent'), p.parentElement?.getAttribute('data-item-indent')]))
  const original = await blankIndents()
  expect(original).toEqual([['4', null], ['1', '2'], [null, null]])
  await editor.getByText('Origem', { exact: true }).click()
  await page.keyboard.press('End')
  for (let removed = 1; removed <= original.length; removed++) {
    await page.keyboard.press('Delete')
    expect(await blankIndents()).toEqual(original.slice(removed))
    await expect(editor.locator('[data-pending-marker]')).toHaveCount(0)
    expect(await page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset]))
      .toEqual(['Origem', 6])
    await expect(numbers.first()).toHaveAttribute('data-list-marker', '7.')
    await expect(numbers.last()).toHaveAttribute('data-list-marker', '12.')
  }
  await page.keyboard.insertText('!')
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(paragraphs).toHaveText(['Origem!', 'Seguinte'])
  await expect(numbers.first()).toHaveAttribute('data-list-marker', '7.')
  await expect(numbers.last()).toHaveAttribute('data-list-marker', '12.')
})

test('Delete na linha vazia traz o item ao recuo do cursor e continua a numeração desse nível ao reabrir', async ({ page }) => {
  const markdown = '<ol start="6"><li data-item-indent="2" data-marker-style="upper-alpha"><p>Anterior</p></li></ol>\n\n'
    + '<p data-indent="3"></p>\n\n<ol start="10"><li data-marker-style="upper-alpha">'
    + '<p>Alvo</p><ul><li><p>Filho</p></li></ul></li><li><p>Irmão</p></li></ol>'
  const editor = await openMarkdown(page, markdown, 'Alvo')
  const blank = editor.locator(':scope > p[data-indent="3"]')
  const paragraphs = editor.locator('p')
  const target = editor.getByText('Alvo', { exact: true }).locator('..')
  await expect(editor.getByText('Anterior', { exact: true }).locator('..')).toHaveAttribute('data-list-marker', 'F.')
  await expect(target).toHaveAttribute('data-list-marker', 'J.')
  await blank.click()
  const column = await caretColumn(editor)
  await page.keyboard.press('Delete')
  await expect(paragraphs).toHaveText(['Anterior', 'Alvo', 'Filho', 'Irmão'])
  await expect(target).toHaveAttribute('data-list-marker', 'G.')
  expect(Math.abs(await caretColumn(editor) - column)).toBeLessThan(1)
  expect(await page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset]))
    .toEqual(['Alvo', 0])

  await page.keyboard.press('Control+z')
  await expect(blank).toHaveCount(1)
  await expect(paragraphs).toHaveText(['Anterior', '', 'Alvo', 'Filho', 'Irmão'])
  await expect(target).toHaveAttribute('data-list-marker', 'J.')
  await page.keyboard.press('Control+y')
  await expect(paragraphs).toHaveText(['Anterior', 'Alvo', 'Filho', 'Irmão'])
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(paragraphs).toHaveText(['Anterior', 'Alvo', 'Filho', 'Irmão'])
  await expect(target).toHaveAttribute('data-list-marker', 'G.')
  expect(Math.abs((await lines(editor))[1].left - column)).toBeLessThan(1)
})

test('Delete depois de três espaços traz o texto do bullet e conserva todos os espaços ao reabrir', async ({ page }) => {
  const markdown = '<p data-indent="2"></p>\n\n<ul><li data-item-indent="4"><p><strong>Alvo</strong></p></li></ul>'
  const editor = await openMarkdown(page, markdown, 'Alvo')
  const dest = editor.locator(':scope > p[data-indent="2"]')
  await dest.click()
  for (let i = 0; i < 3; i++) await page.keyboard.press('Space')
  expect(await dest.textContent()).toMatch(/^[ \u00a0]{3}$/)
  await page.keyboard.press('Delete')
  await expect(editor.locator('li')).toHaveCount(0)
  await expect(dest.locator('strong')).toHaveText('Alvo')
  await page.keyboard.insertText('|')
  expect(await dest.textContent()).toMatch(/^[ \u00a0]{3}\|Alvo$/)
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(dest.locator('strong')).toHaveText('Alvo')
  expect(await dest.textContent()).toMatch(/^[ \u00a0]{3}\|Alvo$/)
  await expect(editor.locator('li')).toHaveCount(0)
})

for (const [upper, lower] of [['Romano', 'Decimal'], ['Decimal', 'Bullet']]) {
  test(`Delete no fim de ${upper} une ${lower} em um toque e preserva as colunas do restante do ramo`, async ({ page }) => {
    const romanItems = ['Um', 'Dois', 'Três', 'Quatro', 'Cinco', 'Romano']
      .map(text => '<li data-line-indent="-3" data-marker-style="lower-roman"><p>' + text + '</p></li>').join('')
    const source = '<ol><li data-item-indent="4" data-line-indent="-4"><p>Raiz</p>'
      + '<ol>' + romanItems + '</ol>'
      + '<ol><li data-item-indent="2" data-line-indent="-4" data-marker-style="decimal"><p>Decimal</p>'
      + '<ul><li data-line-indent="-7" data-marker-style="circle"><p>Bullet</p></li></ul></li></ol>'
      + '<ol><li data-line-indent="-2" data-marker-style="lower-alpha"><p data-indent="1">Alfabético</p></li></ol></li></ol>'
    const editor = await openMarkdown(page, source, upper)
    const before = await lines(editor)
    const markers = () => editor.locator('li[data-list-marker]').evaluateAll(items =>
      items.map(item => item.getAttribute('data-list-marker')))
    const originalMarkers = await markers()
    expect(originalMarkers.slice(-4)).toEqual(['vi.', '1.', '◦', 'a.'])

    const joined = upper + lower
    const expected = before.filter(row => row.text !== lower)
      .map(row => row.text === upper ? { ...row, text: joined } : row)
    const expectedMarkers = originalMarkers.filter((_, index) => before[index].text !== lower)
    const verifyJoin = async () => {
      expectSameColumns(expected, await lines(editor))
      expect(await markers()).toEqual(expectedMarkers)
    }
    await editor.getByText(upper, { exact: true }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Delete')
    await verifyJoin()
    expect(await page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset]))
      .toEqual([joined, upper.length])

    await page.keyboard.press('Control+z')
    expectSameColumns(before, await lines(editor))
    expect(await markers()).toEqual(originalMarkers)
    await page.keyboard.press('Control+y')
    await verifyJoin()
    await page.keyboard.press('Control+s')
    await expect(page.locator('.save-state')).toHaveClass(/saved/)
    await page.reload()
    await expect(editor.getByText(joined, { exact: true })).toBeVisible()
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await verifyJoin()
  })
}

test('retirar o marcador mais largo conserva a coluna dos irmãos após salvar e reabrir', async ({ page }) => {
  const source = '<ol start="19"><li><p>Antes</p></li><li data-marker-style="ordinal-words"><p>Central</p></li>'
    + '<li><p>Depois</p></li></ol>\n\nIntervalo\n\n1. Independente'
  const editor = await openMarkdown(page, source, 'Central')
  const base = await lines(editor)
  expect(base[0].left).toBeGreaterThan(base[4].left + 1)
  await caretAt(page, 'Central')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Backspace')
  await expect(editor.locator('ol > li > p')).toHaveText(['Antes', 'Depois', 'Independente'])
  await expectIndent(editor, base, base.map(() => 0))
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('data-marker-width')
  await page.reload()
  await expect(editor.getByText('Central', { exact: true })).toBeVisible()
  await expectIndent(editor, base, base.map(() => 0))
})

test('o item único recua por Tab e pela barra, volta pelas setas e mantém seu marcador', async ({ page }) => {
  const editor = await openMarkdown(page, 'Inicio\n\n1. Único\n\nFim\n', 'Único')
  await caretAt(page, 'Único')
  const base = await lines(editor)
  await page.keyboard.press('Tab')
  await expectIndent(editor, base, [0, 1, 0])
  await page.getByRole('button', { name: /^Aumentar recuo/ }).click()
  await expectIndent(editor, base, [0, 2, 0])
  await page.keyboard.press('Alt+ArrowLeft')
  await expectIndent(editor, base, [0, 1, 0])
  await page.keyboard.press('Shift+Tab')
  await expectIndent(editor, base, [0, 0, 0])
  await page.getByRole('button', { name: /^Diminuir recuo/ }).click()
  await expect(editor.locator('ol > li > p')).toHaveText('Único')
  await expectIndent(editor, base, [0, 0, 0])
  expect(await page.evaluate(() => getSelection()?.anchorOffset)).toBe(1)
})

test('Backspace, desfazer e refazer sugerem o marcador e apagar uma letra o confirma', async ({ page }) => {
  const source = '<ol start="7"><li><p>Referência</p><ul><li data-marker-style="square"><p>Detalhe</p></li></ul></li></ol>'
    + '\n\n<p data-indent="2"><strong>Conferir</strong></p>\n\nOutra linha'
  const editor = await openMarkdown(page, source, 'Conferir')
  const target = editor.getByText('Conferir', { exact: true })
  await target.click()
  await page.keyboard.press('Home')
  const preview = editor.locator('[data-pending-marker]')
  await page.keyboard.press('Backspace')
  await expect(preview).toHaveAttribute('data-pending-marker', '8.')
  await expect(editor.locator('li')).toHaveCount(2)
  await page.keyboard.press('Control+z')
  await expect(preview).toHaveAttribute('data-pending-marker', '▪')
  await page.keyboard.press('Control+y')
  await expect(preview).toHaveAttribute('data-pending-marker', '8.')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Backspace')
  await expect(preview).toHaveCount(0)
  const edited = editor.locator('li[data-list-marker="8."] > p > strong')
  await expect(edited).toHaveText('Coferir')
  expect(await page.evaluate(() => getSelection()?.anchorOffset)).toBe(2)
  await expect(editor.locator('p')).toHaveText(['Referência', 'Detalhe', 'Coferir', 'Outra linha'])
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(edited).toHaveText('Coferir')
  await expect(editor.locator('li[data-list-marker="▪"] > p')).toHaveText('Detalhe')
})

test('clicar em outra linha aceita o marcador sugerido apenas quando já há texto', async ({ page }) => {
  const editor = await openMarkdown(page, '4. Origem\n\n<p data-indent="2">Revisar</p>\n\n<p data-indent="2"></p>\n\nDestino', 'Revisar')
  const preview = editor.locator('[data-pending-marker]')
  const outside = editor.getByText('Destino', { exact: true })
  await editor.getByText('Revisar', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await expect(preview).toHaveAttribute('data-pending-marker', '5.')
  await outside.click()
  await expect(editor.locator('li[data-list-marker="5."] > p')).toHaveText('Revisar')
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.textContent)).toBe('Destino')

  const blank = editor.locator(':scope > p').filter({ hasText: /^$/ })
  await blank.click()
  await page.keyboard.press('Backspace')
  await expect(preview).toHaveAttribute('data-pending-marker', '6.')
  await outside.click()
  await expect(preview).toHaveCount(0)
  await expect(editor.locator('li')).toHaveCount(2)
  await blank.click()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(preview).toHaveAttribute('data-pending-marker', '6.')
  await page.keyboard.type('X')
  await expect(editor.locator('li[data-list-marker="6."] > p')).toHaveText('X')
})

test('Shift+Tab na sugestão de bullet retoma a numeração do pai ao digitar e salvar', async ({ page }) => {
  const editor = await openMarkdown(page, '1. Copiar o texto\n   - Apagar página 10\n', 'Copiar o texto')
  const preview = editor.locator('[data-pending-marker]')
  const numbers = editor.locator(':scope > ol > li')
  const child = editor.locator('ol > li > ul > li')
  await child.getByText('Apagar página 10', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(preview).toHaveAttribute('data-pending-marker', '◦')
  await page.keyboard.press('Tab')
  await expect(preview).toHaveAttribute('data-pending-marker', '▪')
  await page.keyboard.press('Shift+Tab')
  await expect(preview).toHaveAttribute('data-pending-marker', '◦')
  await page.keyboard.press('Shift+Tab')
  await expect(preview).toHaveAttribute('data-pending-marker', '2.')
  await expect(numbers).toHaveCount(1)
  await expect(child).toHaveAttribute('data-list-marker', '◦')

  await page.keyboard.insertText('Conferir o resultado')
  await expect(preview).toHaveCount(0)
  await expect(numbers.nth(1)).toHaveAttribute('data-list-marker', '2.')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Conferir o resultado')
  await page.reload()
  await expect(numbers.locator(':scope > p')).toHaveText(['Copiar o texto', 'Conferir o resultado'])
  await expect(numbers.nth(1)).toHaveAttribute('data-list-marker', '2.')
  await expect(child).toHaveText('Apagar página 10')
  await expect(child).toHaveAttribute('data-list-marker', '◦')
})

test('cada Shift+Tab na sugestão segue o marcador do nível alcançado', async ({ page }) => {
  const editor = await openMarkdown(page, '- Revisar\n  1. Conferir margens\n     - Apontamento\n', 'Apontamento')
  const preview = editor.locator('[data-pending-marker]')
  await editor.getByText('Apontamento', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(preview).toHaveAttribute('data-pending-marker', '▪')
  await page.keyboard.press('Shift+Tab')
  await expect(preview).toHaveAttribute('data-pending-marker', 'b.')
  await page.keyboard.press('Shift+Tab')
  await expect(preview).toHaveAttribute('data-pending-marker', '•')
  await editor.getByText('Revisar', { exact: true }).click()
  await expect(preview).toHaveCount(0)
  await expect(editor.locator('li')).toHaveCount(3)
  await expect(editor.locator(':scope > p').last()).toHaveText('')
})

test('Backspace e Enter podem alternar para apagar a primeira sugestão e retornar um nível por toque', async ({ page }) => {
  const editor = await openMarkdown(page, '- Revisar\n  1. Margens\n     - Apontamento', 'Apontamento')
  const preview = editor.locator('[data-pending-marker]')
  await editor.getByText('Apontamento', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(preview).toHaveAttribute('data-pending-marker', '▪')
  const initial = await caretColumn(editor)
  const step = await stepSize(editor)
  await page.keyboard.press('Backspace')
  await expect(preview).toHaveCount(0)
  expect(Math.abs(await caretColumn(editor) - initial)).toBeLessThan(1)
  await page.keyboard.press('Enter')
  await expect(preview).toHaveAttribute('data-pending-marker', 'b.')
  expect(Math.abs(await caretColumn(editor) - initial + step)).toBeLessThan(1)
  await page.keyboard.press('Backspace')
  await expect(preview).toHaveAttribute('data-pending-marker', '•')
  expect(Math.abs(await caretColumn(editor) - initial + 2 * step)).toBeLessThan(1)
  await page.keyboard.insertText('Seguir')
  const check = async () => {
    await expect(editor.locator('p')).toHaveText(['Revisar', 'Margens', 'Apontamento', 'Seguir'])
    await expect(editor.locator(':scope > ul > li[data-list-marker="•"] > p')).toHaveText(['Revisar', 'Seguir'])
    const confirmed = await lines(editor)
    expect(Math.abs(confirmed[3].left - confirmed[0].left)).toBeLessThan(1)
  }
  await check()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toBe('- Revisar\n  1. Margens\n     - Apontamento\n- Seguir\n')
  await page.reload()
  await check()
})

test('a sugestão alcança a numeração através de texto e para numa linha vazia mesmo recuada', async ({ page }) => {
  const source = '<ol start="7"><li><p>Planejamento</p><p>Primeiro detalhe</p><p>Outro detalhe</p>'
    + '<ul><li><p>Etapa A</p></li></ul></li></ol>\n\nIntervalo\n\n'
    + '<ol start="9"><li><p>Revisão</p><p data-indent="4"></p><p>Informação adicional</p>'
    + '<ul><li><p>Etapa B</p></li></ul></li></ol>'
  const editor = await openMarkdown(page, source, 'Etapa B')
  const preview = editor.locator('[data-pending-marker]')
  for (const [line, expected] of [['Etapa A', '8.'], ['Etapa B', '•']]) {
    await editor.getByText(line, { exact: true }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await expect(preview).toHaveAttribute('data-pending-marker', '◦')
    await page.keyboard.press('Shift+Tab')
    await expect(preview).toHaveAttribute('data-pending-marker', expected)
  }
  await page.keyboard.insertText('Conferido')
  await expect(editor.locator(':scope > ul > li')).toHaveText('Conferido')
})

test('os atalhos de marcador permitem escolher o tipo enquanto a linha continua provisória', async ({ page }) => {
  const editor = await openMarkdown(page, '1. Revisar\n   - Comentário\n', 'Comentário')
  const preview = editor.locator('[data-pending-marker]')
  await editor.getByText('Comentário', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+Tab')
  await expect(preview).toHaveAttribute('data-pending-marker', '2.')
  await page.keyboard.press('Control+.')
  await expect(preview).toHaveAttribute('data-pending-marker', '•')
  await expect(editor.locator('li')).toHaveCount(2)
  await page.keyboard.press('Control+;')
  await expect(preview).toHaveAttribute('data-pending-marker', '2.')
  await expect(editor.locator('li')).toHaveCount(2)
  await page.keyboard.press('Control+.')
  await page.keyboard.insertText('Observação final')
  await expect(preview).toHaveCount(0)
  await expect(editor.locator(':scope > ul > li')).toHaveText('Observação final')
  await expect(editor.locator(':scope > ol > li')).toHaveCount(1)
})

test('Enter descarta a sugestão de tarefa numerada e permite escrever no mesmo recuo', async ({ page }) => {
  const editor = await openMarkdown(page, '97. Antes\n98. [x] Conferido\n99. Depois\n\nFim', 'Conferido')
  const preview = editor.locator('[data-pending-marker]')
  await editor.getByText('Conferido', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(preview).toHaveAttribute('data-pending-marker', '99.')
  await expect(preview).toHaveAttribute('data-pending-task', 'number')
  const column = await caretColumn(editor)
  await page.keyboard.press('Enter')
  await expect(preview).toHaveCount(0)
  await expect(editor.locator('p')).toHaveText(['Antes', 'Conferido', '', 'Depois', 'Fim'])
  expect(Math.abs(await caretColumn(editor) - column)).toBeLessThan(1)
  await page.keyboard.type('Observacao')
  async function expectEditedLine() {
    await expect(editor.locator('p')).toHaveText(['Antes', 'Conferido', 'Observacao', 'Depois', 'Fim'])
    const observation = editor.getByText('Observacao', { exact: true })
    await expect(observation.locator('xpath=ancestor::li')).toHaveCount(0)
    expect(Math.abs((await lines(editor)).find(row => row.text === 'Observacao')!.left - column)).toBeLessThan(1)
    const numbers = editor.locator('ol > li')
    expect(await numbers.evaluateAll(items => items.map(item => item.getAttribute('data-list-marker')))).toEqual(['97.', '98.', '99.'])
    await expect(editor.getByRole('checkbox')).toBeChecked()
  }
  await expectEditedLine()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Observacao')
  await page.reload()
  await expectEditedLine()
})

test('apagar a sugestão de tarefa permite preencher a mesma linha sem caixa', async ({ page }) => {
  const editor = await openMarkdown(page, '- [x] Conferido\n- [ ] Próximo', 'Conferido')
  await editor.getByText('Conferido', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(editor.locator('p')).toHaveText(['Conferido', '', 'Próximo'])
  await page.keyboard.press('Backspace')
  await page.keyboard.type('Continuar')
  await expect(editor.locator('p')).toHaveText(['Conferido', 'Continuar', 'Próximo'])
  const tasks = editor.getByRole('checkbox')
  await expect(tasks).toHaveCount(2)
  await expect(tasks.first()).toBeChecked()
  await expect(tasks.last()).not.toBeChecked()
})

test('Enter descarta a sugestão de uma lista aninhada e recua um nível visível até a margem', async ({ page }) => {
  const source = 'Margem\n\n<ol><li><p>Primeiro</p><ol start="2"><li data-line-indent="-1"><p>Segundo</p>'
    + '<ol start="3"><li data-line-indent="-2"><p>Terceiro</p></li></ol></li></ol></li></ol>'
  const editor = await openMarkdown(page, source, 'Terceiro')
  const base = await lines(editor)
  for (const line of base.slice(2)) expect(Math.abs(line.left - base[1].left)).toBeLessThan(1)
  await editor.getByText('Terceiro', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  const preview = editor.locator('[data-pending-marker]')
  await expect(preview).toHaveAttribute('data-pending-marker', '4.')
  const column = await caretColumn(editor)
  await page.keyboard.press('Enter')
  await expect(preview).toHaveCount(0)
  expect(Math.abs((await caretColumn(editor)) - column)).toBeLessThan(1)
  await page.keyboard.press('Enter')
  await expect(preview).toHaveCount(0)
  await page.keyboard.type('Livre')
  await expect(editor.locator('p')).toHaveText(['Margem', 'Primeiro', 'Segundo', 'Terceiro', 'Livre'])
  const after = await lines(editor)
  expectSameColumns(base, after.slice(0, -1))
  expect(Math.abs(after.at(-1)!.left - base[0].left)).toBeLessThan(1)
  const items = editor.locator('li[data-list-marker]')
  expect(await items.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-list-marker')))).toEqual(['1.', '2.', '3.'])
})

const outlinesWithFollowingItem = [
  ['sublista aninhada', '<ol><li><p>Copiar o template</p><ul><li><p>Criar uma versão 480x270</p>'
    + '<ol><li data-marker-style="lower-alpha"><p>ssss</p></li></ol></li></ul></li></ol>'],
  ['recuos locais e linhas vazias', '1. [ ] Copiar o template\n'
    + '   - Criar uma versão <mark style="background-color:#ffe082">480x270</mark>\n'
    + '   <p></p>\n\n   <ol start="1"><li data-marker-style="lower-alpha"><p data-indent="2">ssss</p></li></ol>\n\n'
    + '   <div data-notarium="unmarked-item" data-item-indent="1"><p data-indent="1"></p></div>\n'
    + '2. <mark style="background-color:#ffe082">Seguinte</mark>\n\n<p></p>'],
] as const

for (const [shape, source] of outlinesWithFollowingItem) test('Enter repetido no fim de um bullet com filha recua só a sugestão — ' + shape, async ({ page }) => {
  const editor = await openMarkdown(page, source, 'ssss')
  const base = await lines(editor)
  const grandchild = editor.getByText('ssss', { exact: true }).locator('xpath=ancestor::li[1]')
  const preview = editor.locator('[data-pending-marker]')
  const revision = () => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).revision
  })
  const originalRevision = await revision()
  async function expectOriginalColumns() {
    expectSameColumns(base, await lines(editor))
    await expect(grandchild).toHaveAttribute('data-list-marker', 'a.')
  }
  await editor.locator('p').filter({ hasText: /^Criar uma versão 480x270$/ }).click()
  await page.keyboard.press('End')
  const blanks = editor.locator('p').filter({ hasText: /^$/ })
  const initialBlanks = await blanks.count()
  for (const marker of ['◦', '', '2.', '']) {
    await page.keyboard.press('Enter')
    await expectOriginalColumns()
    if (marker) await expect(preview).toHaveAttribute('data-pending-marker', marker)
    else await expect(preview).toHaveCount(0)
    await expect(blanks).toHaveCount(initialBlanks + 1)
  }
  for (let i = 0; i < 2; i++) {
    const before = await grandchild.boundingBox()
    await page.keyboard.press('Enter')
    await expectOriginalColumns()
    await expect(preview).toHaveCount(0)
    expect((await grandchild.boundingBox())!.y).toBeGreaterThan(before!.y + 1)
  }
  const blankCount = await blanks.count()
  await page.keyboard.press('Control+s')
  await expect.poll(revision).not.toBe(originalRevision)
  await page.reload()
  await expect(grandchild).toBeVisible()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await expect(blanks).toHaveCount(blankCount)
  await expectOriginalColumns()
})

for (const [shape, source] of outlinesWithFollowingItem) test('Tab depois de voltar à margem recua só a linha atual — ' + shape, async ({ page }) => {
  for (const dismiss of [false, true]) {
    const editor = await openMarkdown(page, source, 'ssss')
    const base = await lines(editor)
    const step = await stepSize(editor)
    const preview = editor.locator('[data-pending-marker]')
    const grandchild = editor.getByText('ssss', { exact: true }).locator('xpath=ancestor::li[1]')
    await editor.locator('p').filter({ hasText: /^Criar uma versão 480x270$/ }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Shift+Tab')
    await expect(preview).toHaveAttribute('data-pending-marker', '2.')
    if (dismiss) {
      await page.keyboard.press('Enter')
      await expect(preview).toHaveCount(0)
      await page.keyboard.press('Enter')
      await page.keyboard.press('Enter')
    }
    const origin = await caretColumn(editor)
    for (let i = 1; i <= 6; i++) {
      await page.keyboard.press('Tab')
      expectSameColumns(base, await lines(editor))
      await expect(grandchild).toHaveAttribute('data-list-marker', 'a.')
      expect(Math.abs((await caretColumn(editor)) - origin - i * step), `cursor no Tab ${i}`).toBeLessThan(1)
    }
    const column = await caretColumn(editor)
    // Enter at the margin inserted a blank separating the paragraph from the list.
    if (dismiss) await expect(preview).toHaveCount(0)
    else await expect(preview).toHaveAttribute('data-pending-marker', '▶')
    await page.keyboard.insertText('Linha recuada')
    const confirmed = editor.locator('p').filter({ hasText: /^Linha recuada$/ })
    if (dismiss) await expect(confirmed.locator('..')).not.toHaveAttribute('data-list-marker', /.+/)
    else await expect(confirmed.locator('..')).toHaveAttribute('data-list-marker', '▶')
    const after = await lines(editor)
    expect(Math.abs(after.find(row => row.text === 'Linha recuada')!.left - column)).toBeLessThan(1)
    expectSameColumns(base, after.filter(row => row.text !== 'Linha recuada'))
    await expect(grandchild).toHaveAttribute('data-list-marker', 'a.')
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(async () => {
      const api = window.desktop
      return (await api.readPage((await api.preferences()).lastPageId!)).markdown
    })).toContain('Linha recuada')
    await page.reload()
    await expect(confirmed).toBeVisible()
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    expectSameColumns(after, await lines(editor))
    if (!dismiss) await expect(confirmed.locator('..')).toHaveAttribute('data-list-marker', '▶')
    await expect(grandchild).toHaveAttribute('data-list-marker', 'a.')
  }
})

test('Tab após Enter em parágrafo já recuado avança uma coluna por vez até confirmar e reabrir', async ({ page }) => {
  const editor = await openMarkdown(page, '- <p data-indent="2">Plano</p>\n\nDepois', 'Plano')
  const base = await lines(editor)
  const step = await stepSize(editor)
  const preview = editor.locator('[data-pending-marker]')
  await caretAt(page, 'Plano')
  await page.keyboard.press('End')
  for (const [key, steps, marker] of [
    ['Enter', 0, '◦'], ['Tab', 1, '▪'], ['Shift+Tab', 0, '◦'],
    ['Tab', 1, '▪'], ['Tab', 2, '▫'], ['Tab', 3, '♦'], ['Shift+Tab', 2, '▫'],
  ] as const) {
    await page.keyboard.press(key)
    await expect(preview).toHaveAttribute('data-pending-marker', marker)
    const expected = base[0].left + steps * step
    expect(Math.abs(await caretColumn(editor) - expected), key + ' ' + marker).toBeLessThan(1)
    expectSameColumns(base, await lines(editor))
  }
  const column = await caretColumn(editor)
  await page.keyboard.insertText('Detalhe')
  await expect(preview).toHaveCount(0)
  const after = await lines(editor)
  expect(Math.abs(after[1].left - column)).toBeLessThan(1)
  const item = editor.getByText('Detalhe', { exact: true }).locator('..')
  await expect(item).toHaveAttribute('data-list-marker', '▫')
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(item).toHaveAttribute('data-list-marker', '▫')
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  expectSameColumns(after, await lines(editor))
})

test('Shift+Tab sobe uma coluna sob um pai com recuo próprio e mantém o nível ao reabrir', async ({ page }) => {
  // Em Artigo 5º há uma lista HTML com dois passos de recuo local dentro de duas listas Markdown.
  const branch = '<ol start="1"><li><p>Direito à liberdade</p><ol><li><p>Liberdade de expressão</p></li></ol></li>'
    + '<li data-item-indent="2"><p>aaaaa</p><ol><li><p>Liberdade religiosa</p></li></ol></li></ol>'
  const editor = await openMarkdown(page, '1. Direitos individuais\n   1. Direito à vida\n      ' + branch + '\n', 'aaaaa')
  const target = editor.getByText('Liberdade religiosa', { exact: true }).locator('..')
  const parent = editor.getByText('aaaaa', { exact: true }).locator('..')
  await expect(parent).toHaveAttribute('data-list-marker', 'b.')
  await expect(target).toHaveAttribute('data-list-marker', 'i.')
  const base = await lines(editor)
  await caretAt(page, 'Liberdade religiosa')
  await page.keyboard.press('Shift+Tab')
  const steps = base.map(line => line.text === 'Liberdade religiosa' ? -1 : 0)
  await expectIndent(editor, base, steps)
  await expect(parent.locator(':scope > ol')).toHaveCount(0)
  await expect(target).toHaveAttribute('data-list-marker', 'c.')
  const x = (line: Locator) => line.locator(':scope > p').evaluate(el => el.getBoundingClientRect().left)
  expect(Math.abs(await x(parent) - await x(target))).toBeLessThan(1)
  expect(await page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset]))
    .toEqual(['Liberdade religiosa', 1])

  await page.keyboard.press('Control+z')
  await expectIndent(editor, base, steps.map(() => 0))
  await page.keyboard.press('Control+y')
  await expectIndent(editor, base, steps)
  await page.keyboard.press('Tab')
  await expect(target).toHaveAttribute('data-list-marker', 'i.')
  await expectIndent(editor, base, steps.map(() => 0))
  await page.keyboard.press('Shift+Tab')
  await expectIndent(editor, base, steps)
  await page.keyboard.press('Control+s')
  await expect(page.getByText('Salvo', { exact: true })).toBeVisible()
  await page.reload()
  await expect(target).toHaveAttribute('data-list-marker', 'c.')
  expect(Math.abs(await x(parent) - await x(target))).toBeLessThan(1)
  await caretAt(page, 'Liberdade religiosa')
  await page.getByRole('button', { name: /^Diminuir recuo/ }).click()
  await expectIndent(editor, base, steps.map(step => step * 2))
})

test('recuar o primeiro item desloca só seu ramo e um irmão posterior entra em uma sublista', async ({
  page,
}) => {
  const editor = await openMarkdown(page, '- Cabeça\n  - Dependente\n- Meio\n- Fim\n', 'Cabeça')
  const base = await lines(editor)
  await caretAt(page, 'Cabeça')
  await page.keyboard.press('Alt+ArrowRight')
  await expect(editor.locator(':scope > ul > li > p')).toHaveText(['Cabeça', 'Meio', 'Fim'])
  await expectIndent(editor, base, [1, 1, 0, 0])
  const marked = editor.locator(':scope > ul > li').first()
  await expect(marked).toHaveAttribute('data-item-marker-cycle', '1')
  const glyph = () => marked.evaluate((el) => getComputedStyle(el).listStyleType)
  expect(await glyph()).toBe('circle')
  await page.keyboard.press('Control+.')
  await expect(editor.locator('div[data-notarium=unmarked-item]')).toHaveAttribute('data-item-indent', '1')
  await expectIndent(editor, base, [0, 1, 0, 0])
  await page.keyboard.press('Control+.')
  await expectIndent(editor, base, [1, 1, 0, 0])
  await page.keyboard.press('Shift+Tab')
  await expectIndent(editor, base, [0, 0, 0, 0])
  expect(await glyph()).toBe('disc')

  await caretAt(page, 'Fim')
  await page.getByRole('button', { name: /^Aumentar recuo/ }).click()
  await expect(editor.locator(':scope > ul > li > ul > li > p')).toHaveText(['Dependente', 'Fim'])
  await expectIndent(editor, base, [0, 0, 0, 1])
  await page.getByRole('button', { name: /^Diminuir recuo/ }).click()
  await expect(editor.locator(':scope > ul > li > p')).toHaveText(['Cabeça', 'Meio', 'Fim'])
  await expectIndent(editor, base, [0, 0, 0, 0])
})

test('o recuo move a caixa da tarefa e o texto juntos sem deslocar a tarefa seguinte', async ({ page }) => {
  const editor = await openMarkdown(page, '- [x] Feita\n- [ ] Pendente\n', 'Feita')
  const base = await lines(editor)
  await caretAt(page, 'Feita')
  const boxes = editor.getByRole('checkbox')
  const lefts = () => boxes.evaluateAll((inputs) => inputs.map((el) => el.getBoundingClientRect().left))
  const initial = await lefts()
  const step = await stepSize(editor)
  await page.keyboard.press('Tab')
  await expectIndent(editor, base, [1, 0])
  const moved = await lefts()
  expect(Math.abs(moved[0] - initial[0] - step)).toBeLessThan(1)
  expect(moved[1]).toBe(initial[1])
  await expect(boxes.first()).toBeChecked()
  await page.keyboard.press('Shift+Tab')
  await expectIndent(editor, base, [0, 0])
  expect(await lefts()).toEqual(initial)
})

test('descartar um número largo mantém a coluna da linha e dos filhos ao reabrir', async ({ page }) => {
  const source = '<ol start="9999999"><li><p>Antes</p></li></ol>\n\n'
    + '<div data-notarium="unmarked-item" data-item-indent="1"><p data-indent="1">Origem</p><p>Filha</p></div>'
  const editor = await openMarkdown(page, source, 'Origem')
  await editor.getByText('Origem', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+Tab')
  await expect(editor.locator('[data-pending-marker]')).toHaveAttribute('data-pending-marker', '10000000.')
  const before = await lines(editor)
  await page.keyboard.press('Backspace')
  await expect(editor.locator('[data-pending-marker]')).toHaveCount(0)
  expectSameColumns(before, await lines(editor))
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  const group = editor.locator('[data-notarium=unmarked-item]').filter({ hasText: 'Origem' })
  await expect(group.locator(':scope > p')).toHaveText(['Origem', 'Filha'])
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  expectSameColumns(before, await lines(editor))
  await group.getByText('Origem', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  const after = await lines(editor)
  expect(after.find(line => line.text === 'Origem')!.left).toBeLessThan(before[1].left - 1)
  await expect(group.locator('[data-saved-head-space]')).toHaveCount(0)
})

test('a sugestão conserva a coluna do título e o controle de recolher a seção', async ({ page }) => {
  const source = '<ol start="9999999"><li><p>Antes</p></li></ol>\n\n<h2 data-indent="2">Título</h2>\n\nDetalhe'
  const editor = await openMarkdown(page, source, 'Título')
  const heading = editor.locator('h2')
  const toggle = heading.locator('.heading-fold-toggle')
  const textLeft = () => heading.evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents([...el.childNodes].find(node => node.nodeType === Node.TEXT_NODE)!)
    return range.getBoundingClientRect().left
  })
  await heading.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+Tab')
  await expect(heading).toHaveAttribute('data-pending-marker', '10000000.')
  const before = await textLeft()
  const arrow = await toggle.boundingBox()
  await page.keyboard.press('Enter')
  await expect(heading).not.toHaveAttribute('data-pending-marker')
  expect(Math.abs(await textLeft() - before)).toBeLessThan(1)
  expect((await toggle.boundingBox())!.x).toBe(arrow!.x)
  await toggle.click()
  await expect(editor.getByText('Detalhe', { exact: true })).toBeHidden()
})
