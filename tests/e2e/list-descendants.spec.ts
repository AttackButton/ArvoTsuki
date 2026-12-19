import type { Locator, Page } from '@playwright/test'
import { expect, launch, test } from './electronFixture'

const tree = [
  '- Anterior',
  '- Principal',
  '',
  '  Continuação',
  '',
  '  - Filho',
  '    1. Neto',
  '  - Outro filho',
  '- Seguinte',
  '',
  '<p data-indent="2">Parágrafo independente</p>',
].join('\n')
const principalBranch = ['Principal', 'Continuação', 'Filho', 'Neto', 'Outro filho']

function controls(page: Page) {
  const toolbar = page.getByRole('toolbar', { name: 'Formatação' })
  return {
    editor: page.getByRole('textbox', { name: 'Conteúdo da nota' }),
    include: toolbar.getByRole('checkbox', { name: 'Incluir subitens', exact: true }),
    indent: toolbar.getByRole('button', { name: /^Aumentar recuo/ }),
    outdent: toolbar.getByRole('button', { name: /^Diminuir recuo/ }),
  }
}

async function openDocument(page: Page, markdown: string, first: string) {
  const id = await page.evaluate(async (content) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const { revision } = await api.readPage(id)
    await api.savePage(id, content, revision)
    return id
  }, markdown)
  await page.reload()
  await expect(controls(page).editor.getByText(first, { exact: true })).toBeVisible()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  return id
}

/** Measure rendered text, including whitespace contributed by ancestors and item attributes. */
function geometry(editor: Locator) {
  return editor.evaluate((root) => {
    const origin = root.getBoundingClientRect().left
    const context = document.createElement('canvas').getContext('2d')!
    const style = getComputedStyle(root)
    context.font = style.fontSize + ' ' + style.fontFamily
    const step = 4 * context.measureText('0').width
    const rows = [...root.querySelectorAll('p, h1, h2, h3, h4, h5, h6')].map((block) => {
      const range = document.createRange()
      range.selectNodeContents(block)
      return { name: block.textContent, x: range.getBoundingClientRect().left - origin }
    })
    return { step, rows }
  })
}

async function expectMovement(
  editor: Locator,
  before: Awaited<ReturnType<typeof geometry>>,
  movedNames: string[],
  direction: number,
) {
  const { rows } = await geometry(editor)
  expect(rows.map((row) => row.name)).toEqual(before.rows.map((row) => row.name))
  for (const [i, row] of rows.entries()) {
    const expected = movedNames.includes(row.name) ? direction * before.step : 0
    const actual = row.x - before.rows[i].x
    const message = `${row.name}: esperado ${expected}px, medido ${actual}px`
    expect(Math.abs(actual - expected), message).toBeLessThan(1)
  }
}

function selection(page: Page) {
  return page.evaluate(() => {
    const value = window.getSelection()!
    return {
      anchorLine: value.anchorNode?.textContent,
      anchor: value.anchorOffset,
      headLine: value.focusNode?.textContent,
      head: value.focusOffset,
    }
  })
}

async function selectLine(page: Page, text: string, anchor: number, head = anchor) {
  const line = controls(page).editor.getByText(text, { exact: true })
  await line.scrollIntoViewIfNeeded()
  const point = await line.evaluate((el) => {
    const range = document.createRange()
    range.setStart(el.firstChild!, 0)
    range.setEnd(el.firstChild!, 1)
    const rect = range.getBoundingClientRect()
    return { x: rect.left + 1, y: rect.top + rect.height / 2 }
  })
  await page.mouse.click(point.x, point.y)
  await page.keyboard.press('Home')
  for (let i = 0; i < anchor; i++) await page.keyboard.press('ArrowRight')
  for (let i = 0; i < Math.abs(head - anchor); i++) {
    await page.keyboard.press(head > anchor ? 'Shift+ArrowRight' : 'Shift+ArrowLeft')
  }
  const expected = { anchorLine: text, anchor, headLine: text, head }
  expect(await selection(page)).toEqual(expected)
  return expected
}

test('Tab e os botões de recuo aplicam um passo aos marcadores escolhidos em vários grupos', async ({ page }) => {
  const source = '- Anterior\n- Pai\n  1. Uma\n  2. Duas\n- Depois\n\nIntervalo\n\n- Norte\n- Sul'
  await openDocument(page, source, 'Anterior')
  const { editor, include, indent, outdent } = controls(page)
  await include.uncheck()
  const before = await geometry(editor)
  const picks = editor.locator('.marker-line-picked')
  const chosen = ['Pai', 'Uma', 'Norte']
  async function marker(name: string) {
    const item = editor.getByText(name, { exact: true }).locator('xpath=parent::li')
    await item.scrollIntoViewIfNeeded()
    const box = (await item.boundingBox())!
    await page.mouse.click(box.x - 12, box.y + 9)
  }
  await marker('Pai')
  await marker('Pai')
  await page.keyboard.down('Control')
  for (const name of ['Uma', 'Duas', 'Norte', 'Sul']) await marker(name)
  await page.keyboard.up('Control')
  await expect(picks).toHaveText(chosen)
  await page.keyboard.press('Tab')
  await expectMovement(editor, before, chosen, 1)
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    await page.keyboard.press('Alt+' + key)
    await expectMovement(editor, before, chosen, 1)
    await expect(picks).toHaveText(chosen)
  }
  await page.keyboard.press('Control+z')
  await expectMovement(editor, before, [], 0)
  await expect(picks).toHaveText(chosen)
  await page.keyboard.press('Control+y')
  await expectMovement(editor, before, chosen, 1)
  await expect(picks).toHaveText(chosen)
  await page.getByRole('button', { name: 'Editar', exact: true }).click()
  await expect(page.getByRole('button', { name: /Mover linha para cima/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: /Mover linha para baixo/ })).toBeDisabled()
  await page.keyboard.press('Escape')
  await outdent.click()
  await expectMovement(editor, before, [], 0)
  await indent.click()
  await expectMovement(editor, before, chosen, 1)
  await page.keyboard.press('Shift+Tab')
  await expectMovement(editor, before, [], 0)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(editor.getByText('Norte', { exact: true })).toBeVisible()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await expectMovement(editor, before, chosen, 1)
})

test('Tab com subitens mantém a tarefa que voltou ao mesmo nível depois de um bullet', async ({ page }) => {
  const parent = 'Preparar os materiais'
  const child = 'Conferir as medidas'
  const sibling = 'Testar o resultado'
  const markdown = [
    '1. [x] ' + parent,
    '   - ' + child,
    '   <ol start="2"><li data-line-indent="-1" data-task-checked="false"><p><input type="checkbox" disabled>' + sibling + '</p></li></ol>',
    '',
    '   <div data-notarium="unmarked-item" data-line-indent="-1"><p></p></div>',
    '',
    '<p data-indent="1"></p>',
  ].join('\n')
  const id = await openDocument(page, markdown, parent)
  const { editor, include } = controls(page)
  await expect(include).toBeChecked()
  const base = await geometry(editor)
  const caret = await selectLine(page, parent, 3)
  const peer = editor.getByText(sibling, { exact: true }).locator('xpath=ancestor::li[1]')
  await expect(peer).toHaveAttribute('data-list-marker', '2.')
  await page.keyboard.press('Tab')
  await expectMovement(editor, base, [parent, child], 1)
  expect(await selection(page)).toEqual(caret)
  await expect(peer).toHaveAttribute('data-list-marker', '1.')
  await page.keyboard.press('Control+z')
  await expect(peer).toHaveAttribute('data-list-marker', '2.')
  await expectMovement(editor, base, [], 0)
  await page.keyboard.press('Control+y')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).not.toBe(markdown)
  await page.reload()
  await expect(peer).toBeVisible()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await expectMovement(editor, base, [parent, child], 1)
  await expect(peer).toHaveAttribute('data-list-marker', '1.')
  await expect(editor.getByRole('checkbox')).toHaveCount(2)
  const owner = editor.getByText(parent, { exact: true }).locator('xpath=ancestor::li[1]')
  await expect(owner.locator(':scope > input[type="checkbox"]')).toBeChecked()
  await expect(peer.getByRole('checkbox')).not.toBeChecked()
})

for (const includeSiblingChildren of [true, false]) {
  const mode = includeSiblingChildren ? 'ligado' : 'desligado'
  test(`o primeiro Tab após clicar na segunda tarefa muda sua coluna com Incluir subitens ${mode}`, async ({ page }) => {
    const parent = 'Preparar os materiais'
    const sibling = 'Testar o resultado'
    const markdown = [
      '1. [x] ' + parent,
      '   - Conferir as medidas',
      '     - Escolher uma amostra',
      '       <ol start="2"><li data-item-indent="1" data-line-indent="-4" data-task-checked="false"><p>'
        + '<input type="checkbox" disabled>' + sibling + '</p></li></ol>',
    ].join('\n')
    await openDocument(page, markdown, parent)
    const { editor, include } = controls(page)
    await selectLine(page, parent, 3)
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab')
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    if (!includeSiblingChildren) await include.click()

    const before = await geometry(editor)
    await editor.getByText(sibling, { exact: true }).click()
    const caret = await selection(page)
    expect(caret.anchorLine).toBe(sibling)
    await page.keyboard.press('Tab')
    await expectMovement(editor, before, [sibling], 1)
    expect(await selection(page)).toEqual(caret)
    await page.keyboard.press('Control+s')
    await expect(page.getByText('Salvo', { exact: true })).toBeVisible()
    await page.reload()
    await expect(editor.getByText(sibling, { exact: true })).toBeVisible()
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await expectMovement(editor, before, [sibling], 1)
    await editor.getByText(sibling, { exact: true }).click()
    await page.keyboard.press('Shift+Tab')
    await expectMovement(editor, before, [], 0)
  })
}

test('habilitado por padrão, recuar leva continuação, dois filhos e neto, preservando o caret', async ({
  page,
}) => {
  await openDocument(page, tree, 'Anterior')
  const { editor, include, outdent } = controls(page)
  await expect(include).toBeChecked()
  await expect(editor.locator('li > ol > li > p')).toHaveText('Neto')
  await expect(editor.locator(':scope > p[data-indent="2"]')).toHaveText('Parágrafo independente')
  const caret = await selectLine(page, 'Principal', 3)
  const base = await geometry(editor)
  await page.keyboard.press('Tab')
  await expectMovement(editor, base, principalBranch, 1)
  expect(await selection(page)).toEqual(caret)
  await outdent.click()
  await expectMovement(editor, base, [], 0)
  await page.keyboard.press('Alt+ArrowRight')
  await expectMovement(editor, base, principalBranch, 1)
  await page.keyboard.press('Shift+Tab')
  await expectMovement(editor, base, [], 0)
  expect(await selection(page)).toEqual(caret)
})

test('desmarcar conserva a seleção, move só a linha e persiste a escolha e o documento ao reabrir', async ({
  page,
  app,
  dataDir,
}) => {
  const id = await openDocument(page, tree, 'Anterior')
  const { editor, include, indent } = controls(page)
  const base = await geometry(editor)
  const region = await selectLine(page, 'Principal', 6, 2)
  await include.click()
  await expect(include).not.toBeChecked()
  await expect(editor).toBeFocused()
  expect(await selection(page)).toEqual(region)
  await indent.click()
  await expectMovement(editor, base, ['Principal'], 1)
  const owner = editor.locator('li').filter({
    has: page.locator(':scope > p').filter({ hasText: /^Principal$/ }),
  })
  await expect(owner.locator(':scope > p')).toHaveText(['Principal', 'Continuação'])
  await expect(owner.locator(':scope > ul > li > p')).toHaveText(['Filho', 'Outro filho'])
  await expect(owner.locator('ol > li > p')).toHaveText('Neto')
  expect(await selection(page)).toEqual(region)
  await page.keyboard.press('Alt+ArrowLeft')
  await expectMovement(editor, base, [], 0)
  await page.keyboard.press('Alt+ArrowRight')
  await expectMovement(editor, base, ['Principal'], 1)
  expect(await selection(page)).toEqual(region)
  await page.keyboard.press('Control+s')
  await expect.poll(async () => (await page.evaluate((pageId) => window.desktop.readPage(pageId), id)).markdown)
    .not.toBe(tree)

  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed
  const next = await launch(dataDir)
  try {
    const reopened = await next.firstWindow()
    const current = controls(reopened)
    await expect(current.include).not.toBeChecked()
    await expect(current.editor).toContainText('Parágrafo independente')
    await reopened.evaluate(() => document.fonts.ready.then(() => undefined))
    await expectMovement(current.editor, base, ['Principal'], 1)
    await current.include.focus()
    await reopened.keyboard.press('Space')
    await expect(current.include).toBeChecked()
    await expect(current.include).toBeFocused()
    const reopenedBase = await geometry(current.editor)
    await selectLine(reopened, 'Principal', 4)
    await reopened.keyboard.press('Tab')
    // Principal was moved one step past its continuation in single-line mode.
    await expectMovement(current.editor, reopenedBase, ['Principal'], 1)
  } finally {
    await next.close()
  }
})

test('parágrafos soltos levam os vizinhos mais recuados quando Incluir subitens está ativo', async ({ page }) => {
  const md = tree + '\n\nBloco livre\n\n<p data-indent="3">Vizinho recuado</p>\n'
  await openDocument(page, md, 'Anterior')
  const { editor, include, indent, outdent } = controls(page)
  for (const text of ['Continuação', 'Bloco livre', 'Parágrafo independente']) {
    const base = await geometry(editor)
    const caret = await selectLine(page, text, 2)
    await indent.click()
    await expectMovement(editor, base, text === 'Bloco livre' ? [text, 'Vizinho recuado'] : [text], 1)
    await page.keyboard.press('Shift+Tab')
    await expectMovement(editor, base, [], 0)
    expect(await selection(page)).toEqual(caret)
    await include.click()
    await page.keyboard.press('Tab')
    await expectMovement(editor, base, [text], 1)
    await outdent.click()
    await expectMovement(editor, base, [], 0)
    await include.click()
  }
})

test('a linha desmarcada com sublista mantém o vínculo com os descendentes nos dois modos', async ({
  page,
}) => {
  await openDocument(page, tree, 'Anterior')
  const { editor, include } = controls(page)
  await selectLine(page, 'Principal', 2)
  await page.keyboard.press('Control+.')
  const group = editor.locator('[data-notarium=unmarked-item]')
  await expect(group.locator('ol > li > p')).toHaveText('Neto')
  const base = await geometry(editor)
  await page.keyboard.press('Alt+ArrowRight')
  await expectMovement(editor, base, principalBranch, 1)
  await include.click()
  await page.keyboard.press('Shift+Tab')
  await expectMovement(editor, base, principalBranch.slice(1), 1)
  await page.keyboard.press('Control+z')
  await expectMovement(editor, base, principalBranch, 1)
  await include.click()
  await page.keyboard.press('Alt+ArrowLeft')
  await expectMovement(editor, base, [], 0)
  await include.click()
  await page.keyboard.press('Tab')
  await expectMovement(editor, base, ['Principal'], 1)
  await expect(group.locator('ol > li > p')).toHaveText('Neto')
  await page.keyboard.press('Shift+Tab')
  await expectMovement(editor, base, [], 0)
})

test('elevar apenas a linha de uma tarefa aninhada conserva filhos, checkbox e histórico', async ({
  page,
}) => {
  const md = '- Raiz\n  - [x] Aninhada\n    - Filho da tarefa\n      - Neto da tarefa\n  - [ ] Vizinha\n- Outra raiz\n'
  await openDocument(page, md, 'Raiz')
  const { editor, include, outdent } = controls(page)
  const checkbox = editor.getByRole('checkbox').first()
  await expect(checkbox).toBeChecked()
  await include.click()
  const region = await selectLine(page, 'Aninhada', 1, 5)
  const base = await geometry(editor)
  const boxLeft = () => checkbox.evaluate((input) => input.getBoundingClientRect().left)
  const initialLeft = await boxLeft()
  await outdent.click()
  await expectMovement(editor, base, ['Aninhada'], -1)
  expect(Math.abs((await boxLeft()) - initialLeft + base.step)).toBeLessThan(1)
  expect(await selection(page)).toEqual(region)
  await page.keyboard.press('Control+z')
  await expectMovement(editor, base, [], 0)
  await page.keyboard.press('Control+y')
  await expectMovement(editor, base, ['Aninhada'], -1)
  await expect(checkbox).toBeChecked()
  expect(await selection(page)).toEqual(region)
  await page.keyboard.press('Control+s')
  await page.reload()
  await expect(checkbox).toBeChecked()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await expectMovement(editor, base, ['Aninhada'], -1)
})

test('títulos de tamanhos diferentes conservam a coluna de suas continuações e sublistas', async ({
  page,
}) => {
  const md = '<ul><li><p>Anterior</p></li><li><h1>Enunciado</h1><h2>Comentário</h2>' +
    '<ol><li><p>Alínea</p></li></ol></li></ul>'
  await openDocument(page, md, 'Anterior')
  const { editor, include } = controls(page)
  await expect(editor.getByRole('heading', { level: 1 })).toHaveText('Enunciado')
  await expect(editor.getByRole('heading', { level: 2 })).toHaveText('Comentário')
  await selectLine(page, 'Enunciado', 3)
  const base = await geometry(editor)
  await include.click()
  await page.keyboard.press('Tab')
  await expectMovement(editor, base, ['Enunciado'], 1)
  await page.keyboard.press('Shift+Tab')
  await expectMovement(editor, base, [], 0)
  await include.click()
  await page.keyboard.press('Tab')
  await expectMovement(editor, base, ['Enunciado', 'Comentário', 'Alínea'], 1)
})

for (const [kind, prefix] of [['bullet', '-'], ['numeração', '7.']]) {
  for (const up of [true, false]) {
    test(`Alt+${up ? '↑' : '↓'} move o ramo com ${kind} através da linha menos recuada`, async ({ page }) => {
      const childIndent = ' '.repeat(3 + prefix.length + 1)
      const markdown = ['1. abc', '', '   ' + prefix + ' def', childIndent + '- Subitem', '2. ghi'].join('\n')
      const id = await openDocument(page, markdown, 'abc')
      const { editor } = controls(page)
      const original = ['abc', 'def', 'Subitem', 'ghi']
      const moved = up ? ['def', 'Subitem', 'abc', 'ghi'] : ['abc', 'ghi', 'def', 'Subitem']
      const before = await geometry(editor)
      const columns = new Map(before.rows.map(row => [row.name, row.x]))
      expect(columns.get('def')!).toBeGreaterThan(columns.get(up ? 'abc' : 'ghi')! + 5)
      expect(columns.get('Subitem')!).toBeGreaterThan(columns.get('def')! + 5)
      const item = editor.getByText('def', { exact: true }).locator('..')
      const label = await item.getAttribute('data-list-marker')
      expect(label).toBeTruthy()
      async function verify(order: string[]) {
        await expect(editor.locator('p')).toHaveText(order)
        await expect(item).toHaveAttribute('data-list-marker', label!)
        await expect(item.locator('li p')).toHaveText('Subitem')
        const { rows } = await geometry(editor)
        for (const row of rows) {
          expect(Math.abs(row.x - columns.get(row.name)!), row.name).toBeLessThan(1)
        }
      }
      const caret = await selectLine(page, 'def', 2)
      await page.keyboard.press(up ? 'Alt+ArrowUp' : 'Alt+ArrowDown')
      await verify(moved)
      expect(await selection(page)).toEqual(caret)
      await page.keyboard.press('Control+z')
      await verify(original)
      await page.keyboard.press('Control+y')
      await verify(moved)
      await page.keyboard.press('Control+s')
      await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
        .toMatch(up ? /def[\s\S]*abc/ : /ghi[\s\S]*def/)
      await page.reload()
      await expect(editor.getByText('def', { exact: true })).toBeVisible()
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      await verify(moved)
      await selectLine(page, 'def', 2)
      await page.keyboard.press(up ? 'Alt+ArrowDown' : 'Alt+ArrowUp')
      await verify(original)
    })
  }
}
