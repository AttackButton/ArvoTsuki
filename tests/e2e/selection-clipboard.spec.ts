import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openNote(page: Page, markdown: string, taskCheckboxPosition: 'after' | 'before' = 'after') {
  await page.evaluate(async settings => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ taskCheckboxPosition: settings.taskCheckboxPosition, taskMarkerReplacement: 'none' })
    await api.savePage(id, settings.markdown, (await api.readPage(id)).revision)
  }, { markdown, taskCheckboxPosition })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toBeEditable()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  return editor
}

async function textPoint(paragraph: Locator, offset: number) {
  return paragraph.evaluate((p, offset) => {
    const range = document.createRange()
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
    let text = walker.nextNode()!
    while (offset > text.textContent!.length) {
      offset -= text.textContent!.length
      text = walker.nextNode()!
    }
    range.setStart(text, offset)
    range.collapse(true)
    const box = range.getBoundingClientRect()
    return { x: box.left + 0.5, y: box.top + box.height / 2 }
  }, offset)
}

type Point = { x: number; y: number }

async function drag(page: Page, from: Point, to: Point) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 12 })
  await page.mouse.up()
}

async function markerPoints(item: Locator) {
  return item.evaluate(li => {
    const marker = getComputedStyle(li, '::before')
    const area = li.getBoundingClientRect()
    const zoom = (li as HTMLElement).currentCSSZoom || 1
    const left = marker.left === 'auto'
      ? area.right - (parseFloat(marker.right) + parseFloat(marker.width)) * zoom
      : area.left + parseFloat(marker.left) * zoom
    const checkbox = li.querySelector('input[type=checkbox]')!.getBoundingClientRect()
    return {
      number: { x: left + parseFloat(marker.width) * zoom / 2, y: area.top + parseFloat(marker.height) * zoom / 2 },
      checkbox: { x: checkbox.left + checkbox.width / 2, y: checkbox.top + checkbox.height / 2 },
    }
  })
}

for (const upward of [true, false]) {
  test('arrastar ' + (upward ? 'para cima e usar Ctrl+C' : 'para baixo e usar Copiar no menu') +
      ' recorta o texto nas duas pontas e conserva as colunas das linhas inteiras', async ({ page, app }) => {
    const editor = await openNote(page, '7. [x] Revisar o texto\n8. [ ] Passo inteiro\n\n' +
      '<p data-indent="2">Linha recuada</p>\n\n9. [x] Final incompleto\n\nReferência\n\n<p></p>')
    const line = (text: string) => editor.getByText(text, { exact: true })
    const first = line('Revisar o texto'), last = line('Final incompleto')
    const upper = await textPoint(first, 'Revisar o '.length)
    const lower = await textPoint(last, 'Final'.length)
    await drag(page, upward ? lower : upper, upward ? upper : lower)
    if (upward) await page.keyboard.press('Control+c')
    else {
      await line('Passo inteiro').click({ button: 'right' })
      await page.getByRole('group', { name: 'Opções da nota' }).getByRole('button', { name: 'Copiar', exact: true }).click()
    }
    await expect.poll(async () => (await app.evaluate(({ clipboard }) => clipboard.readText())).split(/\r?\n/))
      .toEqual(['texto', expect.stringMatching(/^ *8\. \[ \] Passo inteiro$/), expect.stringMatching(/^ +Linha recuada$/), 'Final'])

    const base = (await textPoint(line('Referência'), 0)).x
    const middle = (await textPoint(line('Passo inteiro'), 0)).x
    const indented = (await textPoint(line('Linha recuada'), 0)).x
    expect(indented).toBeGreaterThan(base)
    await editor.locator('p').last().click()
    await page.keyboard.press('Control+v')
    await expect(editor.locator('p')).toHaveText([
      'Revisar o texto', 'Passo inteiro', 'Linha recuada', 'Final incompleto', 'Referência',
      'texto', 'Passo inteiro', 'Linha recuada', 'Final',
    ])
    const verify = async (marker: string) => {
      for (const [label, column] of [['texto', base], ['Passo inteiro', middle], ['Linha recuada', indented], ['Final', base]] as const) {
        const pasted = line(label).last()
        expect(Math.abs((await textPoint(pasted, 0)).x - column), 'coluna de ' + label).toBeLessThan(1)
        if (label === 'Passo inteiro') {
          const row = pasted.locator('xpath=ancestor::li[1]')
          await expect(row).toHaveAttribute('data-list-marker', marker)
          await expect(row.getByRole('checkbox')).toBeVisible()
          await expect(row.getByRole('checkbox')).not.toBeChecked()
        } else await expect(pasted.locator('xpath=ancestor::li')).toHaveCount(0)
      }
    }
    await verify('1.')
    await page.keyboard.press('Control+z')
    await editor.locator('p').last().click({ button: 'right' })
    await page.getByRole('button', { name: 'Opções de colagem' }).click()
    await page.getByRole('button', { name: 'Colar como copiado' }).click()
    await verify('8.')
    await page.keyboard.press('Control+s')
    await expect(page.locator('.save-state')).toHaveClass(/saved/)
    await page.reload()
    await verify('8.')
  })
}

for (const order of ['after', 'before'] as const) {
  test('arrastar sobre número e caixa ' + (order === 'after' ? 'depois' : 'antes') +
      ' do número destaca e copia somente os marcadores alcançados', async ({ page, app }) => {
    const editor = await openNote(page,
      '<ol start="7"><li data-item-indent="2" data-marker-style="decimal" data-task-checked="true"><p><input type="checkbox" disabled checked>Tarefa</p></li></ol>' +
      '\n\nFim\n\n7. Número simples\n\n- [x] Caixa simples\n\n<p></p>', order)
    const line = editor.getByText('Tarefa', { exact: true })
    const item = line.locator('xpath=ancestor::li[1]')
    const points = await markerPoints(item)
    const text = await textPoint(line, 0)
    const anchor = await textPoint(editor.getByText('Fim', { exact: true }), 3)
    const margin = (await textPoint(editor.getByText('Fim', { exact: true }), 0)).x
    const natural = (await textPoint(editor.getByText(order === 'after' ? 'Caixa simples' : 'Número simples', { exact: true }), 0)).x
    expect(text.x).toBeGreaterThan(natural)
    const near = order === 'after' ? points.checkbox : points.number
    const far = order === 'after' ? points.number : points.checkbox
    const markerBackground = () => item.evaluate(li => getComputedStyle(li, '::before').backgroundColor)
    const boxShadow = () => item.getByRole('checkbox').evaluate(box => getComputedStyle(box).boxShadow)
    const normalMarker = await markerBackground(), normalBox = await boxShadow()
    for (const stop of ['near', 'far', 'back'] as const) {
      await editor.getByText('Fim', { exact: true }).click()
      await page.mouse.move(anchor.x, anchor.y)
      await page.mouse.down()
      await page.mouse.move(text.x, text.y, { steps: 6 })
      await expect(item).not.toHaveClass(/text-(task|marker)-selected/)
      await page.mouse.move(near.x, near.y, { steps: 4 })
      await expect(item).toHaveClass(order === 'after' ? /text-task-selected/ : /text-marker-selected/)
      await expect(item).not.toHaveClass(order === 'after' ? /text-marker-selected/ : /text-task-selected/)
      if (stop !== 'near') {
        await page.mouse.move(far.x, far.y, { steps: 4 })
        await expect(item).toHaveClass(/text-marker-selected/)
        await expect(item).toHaveClass(/text-task-selected/)
        expect(await markerBackground()).not.toBe(normalMarker)
        expect(await boxShadow()).not.toBe(normalBox)
      }
      if (stop === 'back') {
        await page.mouse.move(text.x, text.y, { steps: 4 })
        await expect(item).not.toHaveClass(/text-(task|marker)-selected/)
        expect(await markerBackground()).toBe(normalMarker)
        expect(await boxShadow()).toBe(normalBox)
      }
      await page.mouse.up()
      await page.keyboard.press('Control+c')
      const both = order === 'after' ? '7. [x] ' : '[x] 7. '
      const prefix = stop === 'back' ? '' : stop === 'far' ? both : order === 'after' ? '[x] ' : '7. '
      await expect.poll(async () => {
        const first = (await app.evaluate(({ clipboard }) => clipboard.readText())).split(/\r?\n/)[0]
        return stop === 'far' ? first.trimStart() : first
      })
        .toBe(prefix + 'Tarefa')
      await expect(item.getByRole('checkbox')).toBeChecked()
      await editor.locator('p').last().click()
      await page.keyboard.press('Control+v')
      await expect(line).toHaveCount(2)
      const pasted = line.last()
      const owner = pasted.locator('xpath=ancestor::li[1]')
      const expectedColumn = stop === 'back' ? margin : stop === 'far' ? text.x : natural
      expect(Math.abs((await textPoint(pasted, 0)).x - expectedColumn)).toBeLessThan(1)
      if (stop === 'far' || (stop === 'near' && order === 'before'))
        await expect(owner).toHaveAttribute('data-list-marker', '7.')
      else await expect(pasted.locator('xpath=ancestor::ol')).toHaveCount(0)
      if (stop === 'far' || (stop === 'near' && order === 'after'))
        await expect(owner.getByRole('checkbox')).toBeChecked()
      else await expect(owner.getByRole('checkbox')).toHaveCount(0)
      await page.keyboard.press('Control+z')
      await expect(line).toHaveCount(1)
    }
  })
}

test('começar o arraste na caixa inclui a tarefa e começar no texto copia só as letras', async ({ page, app }) => {
  const editor = await openNote(page, '7. [x] Tarefa\n\nFim da lista')
  const first = editor.getByText('Tarefa', { exact: true })
  const item = first.locator('xpath=ancestor::li[1]')
  const checkbox = item.getByRole('checkbox')
  const box = (await markerPoints(item)).checkbox
  const text = await textPoint(first, 0)
  const last = editor.getByText('Fim da lista', { exact: true })
  const end = await textPoint(last, 3)
  for (const start of [box, text]) {
    await last.click()
    await drag(page, start, end)
    await page.keyboard.press('Control+c')
    await expect.poll(async () => (await app.evaluate(({ clipboard }) => clipboard.readText()))
      .split(/\r?\n/).map(row => row.trimStart())).toEqual([start === box ? '[x] Tarefa' : 'Tarefa', 'Fim'])
    await expect(checkbox).toBeChecked()
  }
  await checkbox.click()
  await expect(checkbox).not.toBeChecked()
})

test('Ctrl+arrastar em linhas separadas copia em ordem o trecho, a caixa alcançada e a linha recuada', async ({ page, app }) => {
  const editor = await openNote(page, '3. [ ] Ignorar topo restante\n\nPular esta linha\n\n' +
    '7. [x] Com tarefa\n\nPular também\n\n<p data-indent="2">Linha inteira</p>\n\nReferência\n\n<p></p>')
  const line = (text: string) => editor.getByText(text, { exact: true })
  const top = line('Ignorar topo restante'), task = line('Com tarefa'), plain = line('Linha inteira')
  const fromTop = await textPoint(top, 'Ignorar '.length)
  const toTop = await textPoint(top, 'Ignorar topo'.length)
  const taskEnd = await textPoint(task, 'Com tarefa'.length)
  const checkbox = (await markerPoints(task.locator('xpath=ancestor::li[1]'))).checkbox
  const left = await textPoint(plain, 0), right = await textPoint(plain, 'Linha inteira'.length)
  const base = (await textPoint(line('Referência'), 0)).x
  await drag(page, right, { x: left.x - 8, y: left.y })
  await page.keyboard.down('Control')
  try {
    await drag(page, taskEnd, checkbox)
    await drag(page, toTop, fromTop)
  } finally {
    await page.keyboard.up('Control')
  }
  const taskItem = task.locator('xpath=ancestor::li[1]')
  await expect(taskItem).toHaveClass(/text-task-selected/)
  await expect(taskItem).not.toHaveClass(/text-marker-selected/)
  for (const method of ['Ctrl+C', 'menu']) {
    await app.evaluate(({ clipboard }) => clipboard.clear())
    if (method === 'Ctrl+C') await page.keyboard.press('Control+c')
    else {
      await page.mouse.click(fromTop.x + 2, fromTop.y, { button: 'right' })
      await page.getByRole('group', { name: 'Opções da nota' }).getByRole('button', { name: 'Copiar', exact: true }).click()
    }
    await expect.poll(async () => (await app.evaluate(({ clipboard }) => clipboard.readText())).split(/\r?\n/))
      .toEqual(['topo', expect.stringMatching(/^ *\[x\] Com tarefa$/), expect.stringMatching(/^ +Linha inteira$/)])
  }
  await editor.locator('p').last().click()
  await page.keyboard.press('Control+v')
  await expect(editor.locator('p')).toHaveText(['Ignorar topo restante', 'Pular esta linha', 'Com tarefa', 'Pular também',
    'Linha inteira', 'Referência', 'topo', 'Com tarefa', 'Linha inteira'])
  await expect(line('topo').locator('xpath=ancestor::li')).toHaveCount(0)
  expect(Math.abs((await textPoint(line('topo'), 0)).x - base)).toBeLessThan(1)
  expect(Math.abs((await textPoint(plain.last(), 0)).x - left.x)).toBeLessThan(1)
  await expect(task.last().locator('xpath=ancestor::ol')).toHaveCount(0)
  await expect(task.last().locator('xpath=ancestor::li[1]').getByRole('checkbox')).toBeChecked()
})

test('Copiar sem recuo insere a linha como texto na frase e Copiar com recuo preserva a coluna do trecho', async ({ page }) => {
  const editor = await openNote(page, '<p data-indent="2">Ler <strong>trecho</strong> final</p>\n\nReferência\n\n<p></p>\n\nAB\n\n<p></p>')
  const source = editor.getByText('Ler trecho final', { exact: true }).first()
  const empty = editor.locator('p').filter({ hasText: /^$/ })
  const column = (await textPoint(source, 0)).x
  const selectLine = async () => {
    await source.click()
    await page.keyboard.press('End')
    await page.keyboard.press('Shift+Home')
    await page.keyboard.press('Shift+ArrowLeft')
  }

  await selectLine()
  await page.keyboard.press('Control+c')
  await empty.first().click()
  await page.keyboard.press('Control+v')
  const copies = editor.getByText('Ler trecho final', { exact: true })
  await expect(copies).toHaveCount(2)
  expect(Math.abs((await textPoint(copies.last(), 0)).x - column)).toBeLessThan(1)
  await expect(copies.last().locator('strong')).toHaveText('trecho')

  const textStart = await textPoint(source, 0)
  await drag(page, await textPoint(source, 'Ler trecho final'.length), { x: textStart.x - 8, y: textStart.y })
  await expect(source).toHaveClass(/text-indent-selected/)
  await page.getByRole('button', { name: 'Editar', exact: true }).click()
  await page.getByRole('group', { name: 'Editar' }).getByRole('button', { name: 'Copiar sem recuo', exact: true }).click()
  await editor.getByText('AB', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Control+v')
  const sentence = editor.getByText('ALer trecho finalB', { exact: true })
  await expect(sentence.locator('strong')).toHaveText('trecho')
  expect(Math.abs((await textPoint(sentence, 0)).x - (await textPoint(editor.getByText('Referência', { exact: true }), 0)).x)).toBeLessThan(1)

  const word = source.locator('strong')
  await drag(page, await textPoint(word, 0), await textPoint(word, 'trecho'.length))
  await word.click({ button: 'right' })
  await page.getByRole('group', { name: 'Opções da nota' }).getByRole('button', { name: 'Copiar com recuo', exact: true }).click()
  await empty.last().click()
  await page.keyboard.press('Control+v')
  const fragment = editor.locator('p').filter({ hasText: /^trecho$/ })
  await expect(fragment.locator('strong')).toHaveText('trecho')
  expect(Math.abs((await textPoint(fragment, 0)).x - column)).toBeLessThan(1)
})

test('Ctrl+arrastar até o recuo de uma faixa destaca o quadrado e voltar ao texto o retira', async ({ page, app }) => {
  const editor = await openNote(page, '<p data-indent="2">Linha completa</p>\n\n<p data-indent="1">Pular esta</p>\n\n' +
    '<p data-indent="3">Antes palavra depois</p>\n\nReferência\n\n<p></p>')
  const line = (text: string) => editor.getByText(text, { exact: true })
  const whole = editor.locator('p').filter({ hasText: /^Linha completa$/ })
  const partial = editor.locator('p').filter({ hasText: /^Antes palavra depois$/ })
  const margin = (await textPoint(line('Referência'), 0)).x, indented = (await textPoint(partial, 0)).x
  const wholeStart = await textPoint(whole, 0), wholeEnd = await textPoint(whole, 'Linha completa'.length)
  const start = await textPoint(partial, 0), end = await textPoint(partial, 'Antes palavra'.length)
  const highlight = editor.locator('.text-indent-selected')
  for (const releaseInMargin of [true, false]) {
    await line('Referência').click()
    await expect(highlight).toHaveCount(0)
    await drag(page, wholeEnd, wholeStart)
    await expect(highlight).toHaveCount(0)
    await page.keyboard.down('Control')
    try {
      await page.mouse.move(end.x, end.y)
      await page.mouse.down()
      await page.mouse.move(start.x, start.y, { steps: 6 })
      await expect(highlight).toHaveCount(0)
      await page.mouse.move(start.x - 8, start.y, { steps: 4 })
      await expect(partial).toHaveClass(/text-indent-selected/)
      await expect(highlight).toHaveCount(1)
      const square = await partial.evaluate(p => {
        const style = getComputedStyle(p, '::before')
        return { width: parseFloat(style.width), height: parseFloat(style.height),
          offset: parseFloat(style.marginInlineStart), pointerEvents: style.pointerEvents }
      })
      expect(square.width).toBeGreaterThan(0)
      expect(square.height).toBe(square.width)
      expect(square.offset).toBeLessThan(0)
      expect(square.pointerEvents).toBe('none')
      if (!releaseInMargin) {
        await page.mouse.move(start.x, start.y, { steps: 4 })
        await expect(highlight).toHaveCount(0)
      }
      await page.mouse.up()
    } finally {
      await page.keyboard.up('Control')
    }
    await page.keyboard.press('Control+c')
    await expect.poll(async () => (await app.evaluate(({ clipboard }) => clipboard.readText())).split(/\r?\n/))
      .toEqual(['Linha completa', releaseInMargin ? expect.stringMatching(/^ +Antes palavra$/) : 'Antes palavra'])
    await editor.locator('p').last().click()
    await expect(highlight).toHaveCount(0)
    await page.keyboard.press('Control+v')
    await expect(editor.locator('p')).toHaveText(['Linha completa', 'Pular esta', 'Antes palavra depois', 'Referência', 'Linha completa', 'Antes palavra'])
    expect(Math.abs((await textPoint(whole.last(), 0)).x - margin)).toBeLessThan(1)
    expect(Math.abs((await textPoint(line('Antes palavra'), 0)).x - (releaseInMargin ? indented : margin))).toBeLessThan(1)
    await page.keyboard.press('Control+z')
    await expect(whole).toHaveCount(1)
  }
})
