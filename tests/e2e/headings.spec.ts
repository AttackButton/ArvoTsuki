import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const md = 'Alfa\n\nIntermediária\n\n- **Gama**\n  - Filha\n\nDelta'
const editorOf = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
async function openDocument(page: Page, content = md) {
  const id = await page.evaluate(async (content) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const { revision } = await api.readPage(id)
    await api.savePage(id, content, revision)
    return id
  }, content)
  await page.reload()
  await expect(editorOf(page).getByText(/^Alfa/).first()).toBeVisible()
  return id
}
async function choose(page: Page, label: string) {
  await page.getByRole('button', { name: 'Estilo do parágrafo' }).click()
  await page.getByRole('group', { name: 'Opções de formatação' })
    .getByRole('button', { name: label, exact: true }).click()
}
async function wordPosition(block: Locator, offset: number) {
  return block.evaluate((el, index) => {
    const text = el.firstChild!
    const range = document.createRange()
    range.setStart(text, index)
    range.setEnd(text, index + 1)
    const rect = range.getBoundingClientRect()
    return { x: rect.left + 1, y: rect.top + rect.height / 2 }
  }, offset)
}

for (const disjoint of [false, true]) {
  test('menu de tarefa respeita ' + (disjoint ? 'trechos separados com Ctrl' : 'uma seleção contínua') + ' até o clique fora', async ({ page }) => {
    await openDocument(page, 'Alfa longa\n\nMeio\n\nDelta final\n\nFora')
    const editor = editorOf(page)
    const alfa = editor.getByText('Alfa longa', { exact: true })
    const delta = editor.getByText('Delta final', { exact: true })
    const start = await wordPosition(alfa, 1)
    const middle = await wordPosition(alfa, 3)
    const end = await wordPosition(delta, 4)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(disjoint ? middle.x : end.x, disjoint ? middle.y : end.y, { steps: 5 })
    await page.mouse.up()
    if (disjoint) {
      const from = await wordPosition(delta, 1)
      await page.keyboard.down('Control')
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(end.x, end.y, { steps: 5 })
      await page.mouse.up()
      await page.keyboard.up('Control')
      await expect(editor.locator('.text-range-picked')).toHaveCount(2)
    }
    // On a disjoint selection Chromium only paints the second native range.
    await page.mouse.click((start.x + middle.x) / 2, start.y, { button: 'right' })
    await expect(page.getByRole('button', { name: 'Adicionar caixa de tarefa', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Adicionar caixas à seleção', exact: true }).click()
    const rows = editor.locator('li[data-checked]')
    await expect(rows.locator('p')).toHaveText(disjoint ? ['Alfa longa', 'Delta final'] : ['Alfa longa', 'Meio', 'Delta final'])
    await rows.first().getByRole('checkbox').click({ button: 'right' })
    await expect(page.getByRole('button', { name: 'Remover caixa de tarefa', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Marcar tarefas da seleção como concluídas', exact: true }).click()
    await expect(editor.locator('li[data-checked="true"]')).toHaveCount(disjoint ? 2 : 3)
    await editor.getByText('Fora', { exact: true }).click({ button: 'right' })
    await expect(page.getByRole('button', { name: 'Adicionar caixas à seleção', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Remover caixas da seleção', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Adicionar caixa de tarefa', exact: true }).click()
    await expect(editor.locator('li[data-checked="false"] p')).toHaveText('Fora')
  })
}

test('selecionar parte de uma palavra oferece a ação de tarefa da seleção', async ({ page }) => {
  await openDocument(page, 'Alfa longa\n\nFora')
  const editor = editorOf(page)
  const line = editor.getByText('Alfa longa', { exact: true })
  const start = await wordPosition(line, 1)
  const end = await wordPosition(line, 4)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('lfa')
  await page.mouse.click((start.x + end.x) / 2, start.y, { button: 'right' })
  await expect(page.getByRole('button', { name: 'Adicionar caixa de tarefa', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Adicionar caixas à seleção', exact: true }).click()
  await expect(editor.locator('li[data-checked] > div > p')).toHaveText(['Alfa longa'])
  await expect(editor.locator(':scope > p')).toHaveText(['Fora'])
})

test('o menu contextual acrescenta caixas a todos os marcadores escolhidos do mesmo nível', async ({ page }) => {
  await openDocument(page, '1. Alfa\n2. Beta\n   - Filha\n3. Gama\n\nFora')
  const editor = editorOf(page)
  const rows = editor.locator(':scope > ol > li')
  const box = (await rows.first().boundingBox())!
  await page.mouse.click(box.x - 12, box.y + 9)
  await expect(editor.locator('.marker-line-picked')).toHaveCount(3)
  await rows.nth(1).locator(':scope > p').click({ button: 'right' })
  await expect(page.getByRole('button', { name: 'Adicionar caixa de tarefa', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Adicionar caixas à seleção', exact: true }).click()
  await expect(editor.locator('li[data-task-checked] > p')).toHaveText(['Alfa', 'Beta', 'Gama'])
  await expect(editor.getByRole('checkbox')).toHaveCount(3)
})

test('Ctrl+arraste destaca só as letras e espaços escolhidos e os mantém ao alterar as linhas', async ({ page }) => {
  await openDocument(page, md.replace('Alfa', 'Alfa boa'))
  const editor = editorOf(page)
  const alfa = editor.getByText('Alfa boa', { exact: true })
  const delta = editor.getByText('Delta', { exact: true })
  const drag = async (block: Locator, from: number, to: number) => {
    const start = await wordPosition(block, from)
    const end = await wordPosition(block, to)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 5 })
    await page.mouse.up()
  }
  // Begin with a normal native range and add a second one in reverse.
  await drag(alfa, 2, 5)
  await page.keyboard.down('Control')
  await drag(delta, 4, 1)
  await page.keyboard.up('Control')
  const chosen = editor.locator('.text-range-picked')
  await expect.poll(() => chosen.allTextContents()).toEqual(['fa ', 'elt'])
  await page.keyboard.press('Control+b')
  await expect.poll(() => editor.locator('strong').allTextContents()).toEqual(['fa ', 'Gama', 'elt'])
  await expect.poll(() => chosen.allTextContents()).toEqual(['fa ', 'elt'])
  await choose(page, 'Título 2')
  await expect(editor.locator('h2')).toHaveText(['Alfa boa', 'Delta'])
  await page.keyboard.press('Control+.')
  await expect(editor.locator('li > h2')).toHaveText(['Alfa boa', 'Delta'])
  await expect.poll(() => chosen.allTextContents()).toEqual(['fa ', 'elt'])
  const copied = await editor.evaluate(el => {
    const transfer = new DataTransfer()
    el.dispatchEvent(new ClipboardEvent('copy', { clipboardData: transfer, bubbles: true, cancelable: true }))
    return transfer.getData('text/plain')
  })
  // Skipped paragraphs do not add blank lines to a copy of separate ranges.
  expect(copied).toBe('fa \nelt')
  await page.keyboard.press('Control+z')
  await expect.poll(() => chosen.allTextContents()).toEqual(['fa ', 'elt'])
  await page.keyboard.press('Escape')
  await expect(chosen).toHaveCount(0)
})

test('Ctrl+arraste escolhe parte de um link e Ctrl+clique ainda o abre', async ({ page, app }) => {
  await openDocument(page, 'Alfa\n\n[Abrir estudo](https://example.org/nota)')
  const opened = await app.evaluateHandle(({ shell }) => {
    const urls: string[] = []
    shell.openExternal = async url => { urls.push(url) }
    return urls
  })
  const editor = editorOf(page)
  const link = editor.getByRole('link', { name: 'Abrir estudo' })
  const start = await wordPosition(link, 1), end = await wordPosition(link, 4)
  await page.keyboard.down('Control')
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.up('Control')
  await expect(editor.locator('.text-range-picked')).toHaveText('bri')
  expect(await opened.jsonValue()).toEqual([])
  await link.click({ modifiers: ['Control'] })
  await expect.poll(() => opened.jsonValue()).toEqual(['https://example.org/nota'])
})

test('a barra mantém as posições ao selecionar títulos, parágrafos e recuar um vídeo', async ({ page }) => {
  const movie = '<figure data-notarium="media"><a href="https://example.test/trecho.mp4">Trecho</a></figure>'
  await openDocument(page, ['Alfa', '###### Beta', movie].join('\n\n'))
  const editor = editorOf(page)
  const toolbar = page.getByRole('toolbar', { name: 'Formatação' })
  const style = toolbar.getByRole('button', { name: 'Estilo do parágrafo' })
  const video = editor.locator('figure.media-file')
  const left = () => video.evaluate(el => el.getBoundingClientRect().left)
  const layout = () => toolbar.locator('.apply-heading, .choose-heading, .font-select, .page-zoom, .header-options-trigger')
    .evaluateAll(controls => controls.map(el => {
      const { x, width } = el.getBoundingClientRect()
      return { x, width }
    }))
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  for (const width of [1440, 760]) {
    await page.setViewportSize({ width, height: 800 })
    const paragraph = editor.getByText('Alfa', { exact: true })
    await paragraph.click()
    await expect(style).toHaveText('Parágrafo')
    await expect(style.locator('span')).toBeVisible({ visible: width === 1440 })
    const initial = await layout()
    const check = async (name: string) => {
      await expect(style).toHaveText(name)
      await expect(style).toHaveAccessibleDescription(name)
      expect(await layout()).toEqual(initial)
    }
    await editor.getByText('Beta', { exact: true }).click()
    await check('Título 6')
    await paragraph.click({ modifiers: ['Control'] })
    await check('Misto')
    await video.locator('figcaption strong').click()
    await check('Estilo')
    const before = await left()
    await page.keyboard.press('Alt+ArrowRight')
    await expect.poll(left).toBeGreaterThan(before)
    await check('Parágrafo')
    await page.keyboard.press('Alt+ArrowLeft')
    await expect.poll(left).toBe(before)
    await check('Estilo')
    await paragraph.click()
    await choose(page, 'Parágrafo')
    await check('Parágrafo')
    await page.keyboard.press('Control+-')
    await expect(toolbar.locator('.page-zoom')).toHaveText('90%')
    await check('Parágrafo')
    await page.keyboard.press('Control+0')
    await expect(toolbar.locator('.page-zoom')).toHaveText('100%')
  }
})

test('Ctrl+clique escolhe linhas distantes para títulos, conserva a sublista e permite reaplicar o estilo', async ({ page }) => {
  const id = await openDocument(page)
  const editor = editorOf(page)
  const line = (name: string) => editor.getByText(name, { exact: true })
  await line('Alfa').click()
  await line('Gama').click({ modifiers: ['Control'] })
  await line('Delta').click({ modifiers: ['Control'] })
  await line('Delta').click({ modifiers: ['Control'] })
  await expect(editor.locator('.heading-line-picked')).toHaveText(['Alfa', 'Gama'])
  await choose(page, 'Título 3')
  await expect(editor.locator('h3')).toHaveText(['Alfa', 'Gama'])
  await expect(editor.locator('ul > li > h3 > strong')).toHaveText('Gama')
  await expect(editor.locator('p')).toHaveText(['Intermediária', 'Filha', 'Delta'])
  await page.keyboard.press('Control+z')
  await expect(editor.getByRole('heading')).toHaveCount(0)
  await page.keyboard.press('Control+y')
  await expect(editor.locator('h3')).toHaveText(['Alfa', 'Gama'])
  await line('Delta').click()
  await expect(page.getByRole('button', { name: 'Estilo do parágrafo' })).toHaveText('Parágrafo')
  await page.getByRole('button', { name: 'Aplicar Título 3' }).click()
  await expect(editor.locator('h3')).toHaveText(['Alfa', 'Gama', 'Delta'])
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).toContain('### Delta')
  await page.reload()
  await expect(editor.locator('h3')).toHaveText(['Alfa', 'Gama', 'Delta'])
  await expect(editor.locator('li > ul > li > p')).toHaveText('Filha')
})

test('arraste parcial e Shift+clique incluem as linhas do intervalo e Esc encerra a escolha com Ctrl', async ({ page }) => {
  await openDocument(page)
  const editor = editorOf(page)
  const alfa = editor.getByText('Alfa', { exact: true })
  const inter = editor.getByText('Intermediária', { exact: true })
  const a = await wordPosition(alfa, 2)
  const b = await wordPosition(inter, 4)
  await page.mouse.move(b.x, b.y)
  await page.mouse.down()
  await page.mouse.move(a.x, a.y, { steps: 5 })
  await page.mouse.up()
  await choose(page, 'Título 2')
  await expect(editor.locator('h2')).toHaveText(['Alfa', 'Intermediária'])
  await inter.click()
  await editor.getByText('Delta', { exact: true }).click({ modifiers: ['Shift'] })
  await choose(page, 'Título 4')
  await expect(editor.locator('h4')).toHaveText(['Intermediária', 'Gama', 'Filha', 'Delta'])
  await alfa.click({ modifiers: ['Control'] })
  await expect(editor.locator('.text-range-picked').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(editor.locator('.text-range-picked')).toHaveCount(0)
  await choose(page, 'Parágrafo')
  await expect(editor.locator('h4')).toHaveCount(4)
  await expect(editor.locator('p')).toHaveText('Alfa')
})

test('prefixos # a ###### seguidos de espaço criam títulos dos seis níveis', async ({ page }) => {
  await openDocument(page)
  const editor = editorOf(page)
  const start = await wordPosition(editor.getByText('Alfa', { exact: true }), 0)
  await page.mouse.click(start.x, start.y)
  await expect.poll(() => page.evaluate(() => window.getSelection()?.focusOffset)).toBe(0)
  for (let level = 1; level <= 6; level++) {
    await page.keyboard.type('#'.repeat(level) + ' ')
    await expect(editor.locator('h' + level)).toHaveText('Alfa')
  }
  await editor.getByText('Intermediária', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' ## ')
  await expect(editor.locator('p').first()).toContainText('Intermediária ##')
})
