import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const body = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const taskButton = (page: Page) => page.getByRole('button', { name: 'Lista de tarefas', exact: true })
const taskOptions = (page: Page) => page.getByRole('button', { name: 'Opções da caixa de tarefa', exact: true })

async function preferences(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  return page.getByRole('dialog', { name: 'Preferências' })
}

async function openText(page: Page, markdown: string, position?: 'before' | 'after', replacement?: 'bullets' | 'all' | 'none') {
  await page.evaluate(async ({ markdown, position, replacement }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    if (position) await api.setPreferences({ taskCheckboxPosition: position })
    if (replacement) await api.setPreferences({ taskMarkerReplacement: replacement })
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, { markdown, position, replacement })
  await page.reload()
  await expect(body(page)).toBeEditable()
}

test('a seta da tarefa remove só a caixa e o menu da linha distingue adicionar e remover', async ({ page }) => {
  await openText(page, '7. [x] Feita\n8. [ ] Pendente\n\n- Enviar', 'after', 'none')
  const editor = body(page)
  const line = (name: string) => editor.getByText(name, { exact: true })
  const item = (name: string) => line(name).locator('xpath=ancestor::li[1]')
  const box = (name: string) => item(name).getByRole('checkbox')
  const remove = page.getByRole('button', { name: 'Remover caixa de tarefa', exact: true })
  const add = page.getByRole('button', { name: 'Adicionar caixa de tarefa', exact: true })

  await line('Feita').click()
  await taskOptions(page).click()
  await remove.click()
  await expect(box('Feita')).toHaveCount(0)
  await expect(item('Feita')).toHaveAttribute('data-list-marker', '7.')
  await editor.press('Control+z')
  await expect(box('Feita')).toBeChecked()

  // Click the writing space at the right of the text with the caret still on Feita.
  const pending = line('Pendente')
  const rect = (await pending.boundingBox())!
  await pending.click({ button: 'right', position: { x: rect.width - 5, y: rect.height / 2 } })
  await expect(add).toHaveCount(0)
  await remove.click()
  await expect(box('Pendente')).toHaveCount(0)
  await expect(item('Pendente')).toHaveAttribute('data-list-marker', '8.')
  await expect(box('Feita')).toBeChecked()
  await editor.press('Control+z')
  await expect(box('Pendente')).toHaveCount(1)
  await expect(box('Pendente')).not.toBeChecked()

  await line('Enviar').click({ button: 'right' })
  await expect(remove).toHaveCount(0)
  await add.click()
  await expect(box('Enviar')).toHaveCount(1)
  await expect(box('Enviar')).not.toBeChecked()
  await expect(item('Enviar')).toHaveAttribute('data-list-marker', '•')
  await box('Enviar').check()
  await line('Enviar').click({ button: 'right' })
  await remove.click()
  await expect(box('Enviar')).toHaveCount(0)
  await editor.press('Control+z')
  await expect(box('Enviar')).toBeChecked()
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('- [x] <!--notarium:bullet-->Enviar')
  await page.reload()
  await expect(box('Enviar')).toBeChecked()
  await expect(item('Enviar')).toHaveAttribute('data-list-marker', '•')
})

test('a seta e as preferências mudam o formato de todas as tarefas sem editar a nota ou deslocar o texto', async ({ page }) => {
  await openText(page, '- [ ] Separar\n- [x] Assinar\n\n1. [ ] Conferir\n2. [x] Entregar\n\nParágrafo')
  const editor = body(page)
  const boxes = editor.getByRole('checkbox')
  const read = () => page.evaluate(async () => {
    const api = window.desktop
    return api.readPage((await api.preferences()).lastPageId!)
  })
  const original = await read()
  const layout = () => editor.locator('input[type=checkbox], p').evaluateAll(nodes =>
    nodes.map(node => node.getBoundingClientRect().toJSON()))
  await expect(boxes).toHaveCount(4)
  await expect(boxes.first()).not.toHaveCSS('border-radius', '50%')
  await editor.getByText('Parágrafo').click()
  const before = await layout()
  await taskOptions(page).click()
  await expect(page.getByRole('button', { name: 'Remover caixa de tarefa' })).toBeDisabled()
  const square = page.getByRole('button', { name: 'Quadrado', exact: true })
  await expect(square).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Circular', exact: true }).click()
  await expect(editor).toBeFocused()
  for (const [i, box] of (await boxes.all()).entries()) {
    await expect(box).toHaveCSS('border-radius', '50%')
    await expect(box).toBeChecked({ checked: i % 2 === 1 })
  }
  expect(await layout()).toEqual(before)
  await expect.poll(() => page.evaluate(async () => (await window.desktop.preferences()).taskCheckboxShape)).toBe('circle')
  await page.reload()
  await expect(boxes.first()).toHaveCSS('border-radius', '50%')
  const dialog = await preferences(page)
  await dialog.getByRole('searchbox').fill('circular')
  await expect(dialog.getByRole('radio', { name: 'Circular' })).toBeChecked()
  await dialog.getByRole('radio', { name: /Quadrado/ }).check()
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(boxes.first()).not.toHaveCSS('border-radius', '50%')
  await taskOptions(page).click()
  await expect(square).toHaveAttribute('aria-pressed', 'true')
  expect(await read()).toEqual(original)
})

test('tarefas digitadas seguem o formato circular e [] sem bullet continua texto', async ({ page }) => {
  await openText(page, 'Literal\n\nPendente\n\nCurta\n\n- Existente')
  const editor = body(page)
  await taskOptions(page).click()
  await page.getByRole('button', { name: 'Circular', exact: true }).click()
  async function prefix(text: string, marker: string) {
    const line = editor.getByText(text, { exact: true })
    await line.click({ position: { x: 1, y: 10 } })
    await expect.poll(() => page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset]))
      .toEqual([text, 0])
    await page.keyboard.type(marker)
  }
  await prefix('Literal', '[] ')
  await expect(editor.locator(':scope > p').first()).toHaveText('[] Literal')
  await prefix('Pendente', '- ')
  await expect(editor.locator('li').first()).toHaveAttribute('data-list-marker', '•')
  await page.keyboard.type('[ ]')
  const boxes = editor.getByRole('checkbox')
  await expect(boxes).toHaveCount(0)
  await page.keyboard.press('Space')
  await prefix('Curta', '- [] ')
  await prefix('Existente', '[x] ')
  await expect(editor.locator('li[data-list-marker]')).toHaveCount(0)
  await expect(boxes).toHaveCount(3)
  for (const box of await boxes.all()) await expect(box).toHaveCSS('border-radius', '50%')
  await expect(boxes.first()).not.toBeChecked()
  await expect(boxes.nth(1)).not.toBeChecked()
  await expect(boxes.last()).toBeChecked()
  await boxes.first().check()
  await expect(boxes.last()).toBeChecked()
  await boxes.nth(1).press('Space')
  await expect(boxes.nth(1)).toBeChecked()
  await editor.getByText('Existente', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  const preview = editor.locator('[data-pending-task]')
  await expect(preview).toBeVisible()
  expect(await preview.evaluate(node => getComputedStyle(node, '::after').borderRadius)).toBe('50%')
  await page.keyboard.type('Outra')
  await expect(boxes.last()).not.toBeChecked()
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('- [ ] Outra')
  await page.reload()
  await expect(editor.locator(':scope > p').first()).toHaveText('[] Literal')
  await expect(boxes).toHaveCount(4)
  await expect(boxes.first()).toBeChecked()
  await expect(boxes.last()).not.toBeChecked()
})

test('caixas isoladas e numeradas têm a mesma cor e tamanho, pendentes ou concluídas', async ({ page }) => {
  await openText(page, '- [ ] Separar\n- [x] Assinar\n\n1. [ ] Conferir\n2. [x] Entregar')
  const boxes = body(page).getByRole('checkbox')
  await expect(boxes).toHaveCount(4)
  const appearance = await boxes.evaluateAll(inputs => inputs.map(input => {
    const { width, height } = input.getBoundingClientRect()
    return { width, height, accent: getComputedStyle(input).accentColor }
  }))
  expect(appearance[0].width).toBeGreaterThan(0)
  expect(appearance[0].height).toBe(appearance[0].width)
  for (const box of appearance.slice(1)) expect(box).toEqual(appearance[0])
  const numeralColor = await body(page).locator('ol > li').first().evaluate(li => getComputedStyle(li, '::before').color)
  expect(appearance[0].accent).not.toBe(numeralColor)
})

test('a caixa e o numeral são independentes e o estado marcado persiste', async ({ page }) => {
  await openText(page, '7. Abrir\n8. Revisar\n9. Entregar')
  const editor = body(page)
  const rows = editor.locator('ol > li')
  const row = rows.nth(1)
  const markers = () => rows.evaluateAll(items => items.map(item => item.getAttribute('data-list-marker')))
  const original = await markers()
  await row.locator('p').click()
  await taskButton(page).click()
  const box = row.getByRole('checkbox')
  await expect(box).not.toBeChecked()
  await expect(taskButton(page)).toHaveAttribute('aria-pressed', 'true')
  expect(await markers()).toEqual(original)
  await box.check()
  await expect(row).toHaveAttribute('data-task-checked', 'true')
  await box.focus()
  await page.keyboard.press('Space')
  await expect(box).not.toBeChecked()
  await editor.press('Control+z')
  await expect(box).toBeChecked()
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('[x] Revisar')
  await page.reload()
  await expect(box).toBeChecked()
  expect(await markers()).toEqual(original)
  await row.locator('p').click()
  await taskButton(page).click()
  await expect(editor.getByRole('checkbox')).toHaveCount(0)
  expect(await markers()).toEqual(original)
})

test('uma célula vazia aceita uma tarefa e o modo Nenhum conserva o bullet da célula vizinha', async ({ page }) => {
  await openText(page, '| Feito | Pendência |\n| --- | --- |\n| | Ler |', 'after', 'none')
  const editor = body(page)
  const cells = editor.locator('td')
  const empty = cells.first()
  const other = cells.last()
  await empty.locator('p').click({ button: 'right' })
  await page.getByRole('button', { name: 'Adicionar caixa de tarefa', exact: true }).click()
  const plain = empty.getByRole('checkbox')
  await plain.check()
  await other.locator('p').click()
  await page.keyboard.press('Control+.')
  await taskButton(page).click()
  const combined = other.locator('ul:not([data-type=taskList]) > li').getByRole('checkbox')
  await combined.check()
  await expect(other.locator('li > p')).toHaveText('Ler')
  for (const cell of [empty, other]) {
    const bounds = (await cell.boundingBox())!
    const input = (await cell.getByRole('checkbox').boundingBox())!
    expect(input.x).toBeGreaterThanOrEqual(bounds.x)
    expect(input.x + input.width).toBeLessThanOrEqual(bounds.x + bounds.width)
  }
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('data-task-checked="true"')
  await page.reload()
  await expect(plain).toBeChecked()
  await expect(combined).toBeChecked()
  await combined.click({ button: 'right' })
  await page.getByRole('button', { name: 'Remover caixa de tarefa', exact: true }).click()
  await expect(other.getByRole('checkbox')).toHaveCount(0)
  await expect(other.locator('ul > li > p')).toHaveText('Ler')
  await expect(plain).toBeChecked()
})

test('o menu das células selecionadas oferece caixas para a seleção inteira', async ({ page }) => {
  await openText(page, '| A | B | C |\n| --- | --- | --- |\n| Primeira | Segunda | Terceira |')
  const editor = body(page)
  const cells = editor.locator('td')
  await cells.nth(0).click()
  await cells.nth(1).click({ modifiers: ['Shift'] })
  await expect(editor.locator('.selectedCell')).toHaveCount(2)
  await cells.nth(1).click({ button: 'right' })
  await expect(page.getByRole('button', { name: 'Adicionar caixa de tarefa', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Adicionar caixas à seleção', exact: true }).click()
  await expect(cells.nth(0).getByRole('checkbox')).toHaveCount(1)
  await expect(cells.nth(1).getByRole('checkbox')).toHaveCount(1)
  await expect(cells.nth(2).getByRole('checkbox')).toHaveCount(0)
})

test('uma caixa isolada em uma linha vazia persiste mesmo sem texto, bullet ou número', async ({ page }) => {
  await openText(page, 'Acima\n\n<p></p>\n\nAbaixo')
  const editor = body(page)
  await editor.locator(':scope > p').nth(1).click()
  await taskButton(page).click()
  const item = editor.locator('ul[data-type=taskList] > li')
  await expect(item.locator('p')).toHaveText('')
  await expect(item).not.toHaveAttribute('data-list-marker', /.+/)
  await expect(editor.locator(':scope > p')).toHaveText(['Acima', 'Abaixo'])
  await editor.getByText('Abaixo', { exact: true }).click()
  await editor.press('Control+s')
  const saved = () => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })
  await expect.poll(saved).toMatch(/\[ \]|data-checked="false"/)
  await page.reload()
  const box = item.getByRole('checkbox')
  await expect(box).not.toBeChecked()
  await box.check()
  await editor.press('Control+s')
  await expect.poll(saved).toMatch(/\[x\]|data-checked="true"/)
  await page.reload()
  await expect(box).toBeChecked()
  await expect(item.locator('p')).toHaveText('')
})

test('digitar 1. em uma tarefa continua a contagem até a próxima tarefa do mesmo estilo', async ({ page }) => {
  await openText(page, '7. Primeira\n8. Segunda\n\n- [x] Revisar\n\n9. [ ] Conferir')
  const editor = body(page)
  await editor.getByText('Revisar', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.type('1. ')
  const rows = editor.locator(':scope > ol > li')
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(2)).toHaveAttribute('data-list-marker', '9.')
  await expect(rows.nth(2).locator('p')).toHaveText('Revisar')
  await expect(rows.nth(2).getByRole('checkbox')).toBeChecked()
  await expect(rows.last()).toHaveAttribute('data-list-marker', '10.')
  await expect(rows.last().locator('p')).toHaveText('Conferir')
  await expect(rows.last().getByRole('checkbox')).not.toBeChecked()
  await expect(rows.first().getByRole('checkbox')).toHaveCount(0)
  await editor.getByText('Conferir', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.type('- ')
  const bullet = editor.locator(':scope > ul:not([data-type=taskList]) > li')
  await expect(bullet.locator('p')).toHaveText('Conferir')
  await expect(bullet.getByRole('checkbox')).toHaveCount(0)
  await expect(rows.last()).toHaveAttribute('data-list-marker', '9.')
  await expect(rows.last().getByRole('checkbox')).toBeChecked()
})

for (const position of ['before', 'after'] as const) {
  test(`entre caixa e marcador, Backspace apaga à esquerda e Delete à direita (caixa ${position})`, async ({ page }) => {
    await openText(page, '8. Primeira\n9. [x] Revisar\n10. Terceira', position)
    const editor = body(page)
    const row = editor.locator('ol > li').filter({ has: page.getByText('Revisar', { exact: true }) })
    const gap = row.locator('.task-marker-gap')
    const gapBox = (await gap.boundingBox())!
    const checkbox = (await row.getByRole('checkbox').boundingBox())!
    if (position === 'after') expect(gapBox.x + gapBox.width).toBeLessThanOrEqual(checkbox.x + 1)
    else expect(checkbox.x + checkbox.width).toBeLessThanOrEqual(gapBox.x + 1)
    await row.locator('p').click()
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowLeft')
    await expect(gap).toBeFocused()
    await page.keyboard.type('x')
    await expect(row.locator('p')).toHaveText('Revisar')
    await page.keyboard.press(position === 'before' ? 'Backspace' : 'Delete')
    await expect(row.getByRole('checkbox')).toHaveCount(0)
    await expect(row).toHaveAttribute('data-list-marker', '9.')
    await expect(editor.locator('ol > li').last()).toHaveAttribute('data-list-marker', '10.')
    await editor.press('Control+z')
    await expect(row.getByRole('checkbox')).toBeChecked()
    await gap.click()
    await expect(gap).toBeFocused()
    await page.keyboard.press(position === 'before' ? 'Delete' : 'Backspace')
    const task = editor.locator('ul[data-type=taskList] > li')
    await expect(task.locator('p')).toHaveText('Revisar')
    await expect(task.getByRole('checkbox')).toBeChecked()
    await expect(editor.locator('ol > li').last()).toHaveAttribute('data-list-marker', '9.')
    await editor.press('Control+s')
    await expect.poll(() => page.evaluate(async () => {
      const api = window.desktop
      return (await api.readPage((await api.preferences()).lastPageId!)).markdown
    })).toContain('- [x] Revisar')
    await page.reload()
    await expect(task.getByRole('checkbox')).toBeChecked()
    await expect(editor.locator('ol > li').last()).toHaveAttribute('data-list-marker', '9.')
  })
}

test('mostrar só a caixa mantém a contagem, o Markdown e a posição escolhida', async ({ page }) => {
  await openText(page, '7. Preparar\n8. [ ] Revisar\n9. Entregar\n\n<ul><li data-task-checked="true"><p>Registrar</p></li><li><p>Enviar</p></li></ul>')
  const editor = body(page)
  const read = () => page.evaluate(async () => {
    const api = window.desktop
    return api.readPage((await api.preferences()).lastPageId!)
  })
  const original = await read()
  const tasks = editor.locator('li[data-task-checked]')
  const visibleMarkers = () => editor.locator('li[data-list-marker]').evaluateAll(rows => rows.flatMap(row => {
    const marker = getComputedStyle(row, '::before')
    return marker.display === 'none' || marker.visibility === 'hidden' || ['none', 'normal', '""'].includes(marker.content)
      ? [] : [row.querySelector('p')!.textContent]
  }))
  expect(await visibleMarkers()).toEqual(['Preparar', 'Revisar', 'Entregar', 'Enviar'])
  let dialog = await preferences(page)
  const position = dialog.getByLabel('Posição da caixa de tarefa')
  const replace = dialog.getByLabel('Substituir pela caixa de tarefa')
  await expect(position).toHaveValue('after')
  await expect(replace).toHaveValue('bullets')
  await position.selectOption('before')
  await replace.selectOption('all')
  await expect(position).toBeDisabled()
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(tasks).toHaveCount(2)
  await expect(tasks.first().locator('.task-marker-gap')).toBeHidden()
  expect(await visibleMarkers()).toEqual(['Preparar', 'Entregar', 'Enviar'])
  await expect(editor.locator('ol li').last()).toHaveAttribute('data-list-marker', '9.')
  await expect(tasks.getByRole('checkbox').first()).not.toBeChecked()
  await expect(tasks.getByRole('checkbox').last()).toBeChecked()
  await expect(tasks.getByRole('checkbox').first()).toBeVisible()
  await page.reload()
  await expect(tasks.first().locator('.task-marker-gap')).toBeHidden()
  expect(await visibleMarkers()).toEqual(['Preparar', 'Entregar', 'Enviar'])
  dialog = await preferences(page)
  await expect(replace).toHaveValue('all')
  await replace.selectOption('none')
  await expect(position).toBeEnabled()
  await expect(position).toHaveValue('before')
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(tasks.first().locator('.task-marker-gap')).toBeVisible()
  expect(await visibleMarkers()).toEqual(['Preparar', 'Revisar', 'Entregar', 'Registrar', 'Enviar'])
  expect(await read()).toEqual(original)
})

test('Ctrl+. troca a sugestão de tarefa numerada por um bullet que persiste ao digitar', async ({ page }) => {
  await openText(page, 'Revisar')
  const editor = body(page)
  await editor.getByText('Revisar', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Control+;')
  await page.keyboard.press('Control+l')
  const original = editor.locator('ol > li').filter({ hasText: 'Revisar' })
  await expect(original).toHaveAttribute('data-list-marker', '1.')
  await expect(original.getByRole('checkbox')).toHaveCount(1)
  await page.keyboard.press('Enter')
  const preview = editor.locator('[data-pending-marker]')
  await expect(preview).toHaveAttribute('data-pending-marker', '2.')
  await expect(preview).toHaveAttribute('data-pending-task', 'number')
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('Control+.')
    await expect(preview).toHaveAttribute('data-pending-marker', '•')
    await expect(preview).not.toHaveAttribute('data-pending-task', /.+/)
    expect(await preview.evaluate(p => getComputedStyle(p, '::before').display)).not.toBe('none')
    await expect(editor.locator('li')).toHaveCount(1)
  }
  await page.keyboard.insertText('Observação')
  const bullet = editor.locator('ul > li').filter({ hasText: 'Observação' })
  async function checkRows() {
    await expect(original).toHaveAttribute('data-list-marker', '1.')
    await expect(original).toHaveAttribute('data-task-checked', 'false')
    await expect(original.getByRole('checkbox')).not.toBeChecked()
    await expect(bullet).toHaveAttribute('data-list-marker', '•')
    await expect(bullet.getByRole('checkbox')).toHaveCount(0)
  }
  await checkRows()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Observação')
  await page.reload()
  await checkRows()
})

test('Ctrl+L percorre os três estados em uma linha comum e mantém a numeração numa tarefa', async ({ page }) => {
  await openText(page, 'Preparar\n\n8. Revisar')
  const editor = body(page)
  await editor.getByText('Preparar', { exact: true }).click()
  await page.keyboard.press('Control+l')
  const simple = editor.locator('ul[data-type=taskList] input[type=checkbox]')
  await expect(simple).not.toBeChecked()
  await page.keyboard.press('Control+l')
  await expect(simple).toBeChecked()
  await page.keyboard.press('Control+l')
  await expect(editor.getByRole('checkbox')).toHaveCount(0)
  await expect(editor.locator(':scope > p')).toHaveText('Preparar')
  const row = editor.locator('ol > li')
  await row.locator('p').click()
  await page.keyboard.press('Control+l')
  await expect(row.getByRole('checkbox')).not.toBeChecked()
  await page.keyboard.press('Control+l')
  await expect(row.getByRole('checkbox')).toBeChecked()
  await page.keyboard.press('Control+l')
  await expect(row.getByRole('checkbox')).toHaveCount(0)
  await expect(row).toHaveAttribute('data-list-marker', '8.')
  await page.keyboard.press('Control+z')
  await expect(row.getByRole('checkbox')).toBeChecked()
})

test('a sintaxe Markdown cria tarefas pendentes e concluídas ao digitar em células', async ({ page }) => {
  await openText(page, '| Revisão | Aprovação |\n| --- | --- |\n| Ler | Enviar |')
  const editor = body(page)
  const cells = editor.locator('td')
  for (const [index, prefix] of ['- [ ] ', '[x] '].entries()) {
    await cells.nth(index).locator('p').click()
    await page.keyboard.press('Home')
    await page.keyboard.type(prefix)
    await expect(cells.nth(index).getByRole('checkbox')).toHaveCount(1)
  }
  await expect(cells.first().getByRole('checkbox')).not.toBeChecked()
  await expect(cells.last().getByRole('checkbox')).toBeChecked()
  await expect(cells.first().locator('li[data-list-marker]')).toHaveCount(0)
  await expect(cells.last().locator('li[data-list-marker]')).toHaveCount(0)
  await expect(cells.first().locator('li p')).toHaveText('Ler')
  await expect(cells.last().locator('li p')).toHaveText('Enviar')
  await page.keyboard.press('Control+l')
  await expect(cells.last().getByRole('checkbox')).toHaveCount(0)
  await expect(cells.last().locator(':scope > p')).toHaveText('Enviar')
})

test('Ctrl+L com foco na própria caixa altera a tarefa focada', async ({ page }) => {
  await openText(page, 'Texto\n\n- [ ] Simples\n\n3. [ ] Numerada')
  const editor = body(page)
  for (const type of ['ul', 'ol']) {
    await editor.locator(':scope > p').first().click()
    const box = editor.locator(type).getByRole('checkbox')
    await box.focus()
    await page.keyboard.press('Control+l')
    await expect(box).toBeChecked()
    await expect(editor.locator(':scope > p').first()).toHaveText('Texto')
  }
})

test('o botão percorre os três estados em linhas numeradas intercaladas e só desloca o texto delas', async ({ page }) => {
  await openText(page, '1. Item A\n2. Item B\n3. Item C\n4. Item D')
  const editor = body(page)
  const rows = editor.locator('ol > li')
  await expect(rows).toHaveCount(4)
  await page.evaluate(() => document.fonts.ready)
  const geometry = () => rows.evaluateAll(elements => elements.map(li => {
    const text = document.createRange()
    text.selectNodeContents(li.querySelector('p')!)
    const bounds = li.getBoundingClientRect()
    const marker = getComputedStyle(li, '::before')
    const zoom = (li as HTMLElement).currentCSSZoom || 1
    const left = marker.left === 'auto'
      ? bounds.right - (parseFloat(marker.right) + parseFloat(marker.width)) * zoom
      : bounds.left + parseFloat(marker.left) * zoom
    return { text: text.getClientRects()[0].left, marker: left, markerWidth: parseFloat(marker.width) * zoom,
      box: li.querySelector('input')?.getBoundingClientRect().toJSON() }
  }))
  const original = await geometry()
  await rows.nth(1).locator('p').click()
  await rows.nth(3).locator('p').click({ modifiers: ['Control'] })
  const button = taskButton(page)
  await button.click()
  const boxes = rows.getByRole('checkbox')
  await expect(boxes).toHaveCount(2)
  await expect(boxes.nth(0)).not.toBeChecked()
  await expect(boxes.nth(1)).not.toBeChecked()
  const after = await geometry()
  for (const [i, measured] of after.entries()) {
    expect(Math.abs(measured.marker - original[i].marker)).toBeLessThan(1)
    expect(Math.abs(measured.markerWidth - original[i].markerWidth)).toBeLessThan(1)
    if (i === 1 || i === 3) {
      expect(Math.abs(measured.box!.left - original[i].text)).toBeLessThan(1)
      expect(measured.text).toBeGreaterThan(measured.box!.right)
    } else {
      expect(measured.box).toBeUndefined()
      expect(Math.abs(measured.text - original[i].text)).toBeLessThan(1)
    }
  }
  await button.click()
  await expect(boxes.nth(0)).toBeChecked()
  await expect(boxes.nth(1)).toBeChecked()
  await button.click()
  await expect(boxes).toHaveCount(0)
  expect(await geometry()).toEqual(original)
  await editor.press('Control+z')
  await expect(rows.nth(1).getByRole('checkbox')).toBeChecked()
  await expect(rows.nth(3).getByRole('checkbox')).toBeChecked()
})

const bulletExamples = {
  padrão: '- Antes\n- Revisar\n  - Anexo\n- Depois',
  personalizado: '<ul data-marker-width="8" data-list-format="decimal lower-alpha lower-roman disc circle square hollow-square left 1">'
    + '<li><p>Antes</p></li><li data-marker-style="square"><p>Revisar</p><ul><li><p>Anexo</p></li></ul></li><li><p>Depois</p></li></ul>',
}
for (const [style, example] of Object.entries(bulletExamples)) {
  test(`trocar um bullet ${style} por tarefa mantém o início do texto e o recuo da filha`, async ({ page }) => {
    await openText(page, example)
    const editor = body(page)
    const head = editor.getByText('Revisar', { exact: true })
    const positions = () => editor.locator('p').evaluateAll(lines => lines.map(p => {
      const range = document.createRange()
      range.selectNodeContents(p)
      return range.getBoundingClientRect().left
    }))
    await expect(head).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const before = await positions()
    await head.click()
    const bullet = page.getByRole('button', { name: /^Lista com bullets/ })
    await expect(bullet).toHaveAttribute('aria-pressed', 'true')
    await taskButton(page).click()
    const box = editor.getByRole('checkbox')
    await expect(box).not.toBeChecked()
    await expect(bullet).toHaveAttribute('aria-pressed', 'false')
    const after = await positions()
    expect(after).toHaveLength(before.length)
    for (const [i, x] of after.entries()) expect(Math.abs(x - before[i])).toBeLessThan(1)
    if (style === 'personalizado') {
      await editor.press('Control+s')
      await expect.poll(() => page.evaluate(async () => {
        const api = window.desktop
        return (await api.readPage((await api.preferences()).lastPageId!)).markdown
      })).toContain('data-task-checked="false"')
      await page.reload()
      await expect(box).toBeVisible()
      expect(await positions()).toEqual(before)
      await head.click()
    }
    await bullet.click()
    await expect(box).toHaveCount(0)
    await expect(bullet).toHaveAttribute('aria-pressed', 'true')
    if (style === 'personalizado')
      await expect(head.locator('..')).toHaveAttribute('data-marker-style', 'square')
    await expect(editor.locator('ul:not([data-type=taskList]) > li > p')).toHaveText(['Antes', 'Revisar', 'Anexo', 'Depois'])
    expect(await positions()).toEqual(before)
    await taskButton(page).click()
    await taskButton(page).click()
    await expect(box).toBeChecked()
    await taskButton(page).click()
    await expect(box).toHaveCount(0)
    await expect(editor.locator('li > p').filter({ hasText: /^Revisar$/ })).toHaveCount(0)
    await expect(head).toBeVisible()
  })
}

test('um intervalo contínuo recebe caixas em todas as linhas, conservando a conclusão já registrada', async ({ page }) => {
  await openText(page, '- Separar\n\n- [x] Assinar\n\n3. Protocolar\n\nFora da seleção')
  const editor = body(page)
  await editor.getByText('Separar', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.down('Shift')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('End')
  await page.keyboard.up('Shift')
  await taskButton(page).click()
  const boxes = editor.getByRole('checkbox')
  await expect(boxes).toHaveCount(3)
  await expect(boxes.nth(0)).not.toBeChecked()
  await expect(boxes.nth(1)).toBeChecked()
  await expect(boxes.nth(2)).not.toBeChecked()
  await taskButton(page).click()
  await expect(editor.locator('input:checked')).toHaveCount(3)
  await taskButton(page).click()
  await expect(boxes).toHaveCount(0)
  await expect(editor.locator('li[data-list-marker]')).toHaveCount(1)
  await expect(editor.locator('li[data-list-marker]')).toHaveAttribute('data-list-marker', '3.')
  await expect(editor.locator(':scope > p').last()).toHaveText('Fora da seleção')
})
