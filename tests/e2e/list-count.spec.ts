import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openList(page: Page, markdown: string) {
  const id = await page.evaluate(async (source) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const { revision } = await api.readPage(id)
    await api.savePage(id, source, revision)
    return id
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const line = (name: string) => editor.getByText(name, { exact: true })
  const item = (name: string) => line(name).locator('xpath=ancestor::li[1]')
  const menu = page.getByRole('button', { name: 'Personalizar Numeração', exact: true })
  const labels = () => editor.locator('li[data-list-marker]').evaluateAll(rows => rows.map(row => row.getAttribute('data-list-marker')))
  const typePrefix = async (name: string, value: string) => {
    await line(name).click()
    await page.keyboard.press('Home')
    await page.keyboard.type(value)
  }
  return { id, editor, line, item, menu, labels, typePrefix }
}

async function clickMarker(page: Page, item: Locator, twice = false, button: 'left' | 'right' = 'left') {
  await item.scrollIntoViewIfNeeded()
  const box = (await item.boundingBox())!
  await page.mouse.click(box.x - 12, box.y + 9, { clickCount: twice ? 2 : 1, button })
}

test('digitar f) atualiza a sequência de letras e respeita a preferência ao editar de novo', async ({ page }) => {
  const names = ['Alfa', 'Beta', 'Gama', 'Delta']
  const markdown = '<ol>' + names.map(name => '<li data-marker-style="alpha-paren"><p>' + name + '</p></li>').join('') + '</ol>'
  const { editor, labels, typePrefix } = await openList(page, markdown)
  const original = ['a)', 'b)', 'c)', 'd)']
  const changed = ['a)', 'b)', 'f)', 'g)']
  await expect.poll(labels).toEqual(original)
  await typePrefix('Gama', 'f) ')
  await expect.poll(labels).toEqual(changed)
  await expect(editor.locator('li > p')).toHaveText(names)
  await page.keyboard.press('Control+z')
  await expect.poll(labels).toEqual(original)
  await page.keyboard.press('Control+y')
  await expect.poll(labels).toEqual(changed)
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect.poll(labels).toEqual(changed)
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const prefs = page.getByRole('dialog', { name: 'Preferências' })
  await prefs.getByText('Personalizar Numeração', { exact: true }).click()
  const auto = prefs.getByRole('checkbox', { name: 'Atualizar a numeração dos itens seguintes' })
  await expect(auto).toBeChecked()
  await auto.uncheck()
  await prefs.getByRole('button', { name: 'Salvar' }).click()
  await expect(prefs).toHaveCount(0)
  await typePrefix('Gama', 'j) ')
  const local = ['a)', 'b)', 'j)', 'g)']
  await expect.poll(labels).toEqual(local)
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect.poll(labels).toEqual(local)
  expect(await page.evaluate(async () => (await window.desktop.preferences()).autoRenumberFollowing)).toBe(false)
  await expect(editor.locator('li > p')).toHaveText(names)
})

for (const key of ['Tab', 'Backspace']) {
  test(`${key} em f. renumera os irmãos seguintes e conserva a sequência ao reabrir`, async ({ page }) => {
    const names = ['Alfa', 'Beta', 'Gama', 'Delta', 'Épsilon', 'Zeta', 'Eta', 'Teta']
    // A sequência visual continua em outra lista salva a partir de g.
    const items = names.map(name => `<li><p>${name}</p></li>`)
    const { editor, line, labels } = await openList(page,
      '<ol><li><p>Grupo</p><ol>' + items.slice(0, 6).join('') + '</ol>' +
      '<ol start="7">' + items.slice(6).join('') + '</ol></li><li><p>Outro grupo</p></li></ol>')
    const prefix = ['1.', 'a.', 'b.', 'c.', 'd.', 'e.']
    const original = [...prefix, 'f.', 'g.', 'h.', '2.']
    const changed = [...prefix, ...(key === 'Tab' ? ['i.'] : []), 'f.', 'g.', '2.']
    await expect.poll(labels).toEqual(original)
    await line('Zeta').click()
    await page.keyboard.press('Home')
    await page.keyboard.press(key)
    await expect.poll(labels).toEqual(changed)
    expect(await page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset]))
      .toEqual(['Zeta', 0])
    await page.keyboard.press('Control+z')
    await expect.poll(labels).toEqual(original)
    await page.keyboard.press('Control+y')
    await expect.poll(labels).toEqual(changed)
    await page.keyboard.press('Control+s')
    await expect(page.locator('.save-state')).toHaveClass(/saved/)
    await page.reload()
    await expect.poll(labels).toEqual(changed)
    await expect(editor.locator('p')).toHaveText(['Grupo', ...names, 'Outro grupo'])
  })
}

test('redigitar d. no recuo de c. restaura a sequência alfabética e Ctrl+; a conserva', async ({ page }) => {
  const { editor, line, item, labels } = await openList(page,
    '<ol><li><p>Pai</p><ol><li><p>Primeira</p></li><li><p>Segunda</p></li><li><p>Terceira</p>' +
    '<ol start="4"><li data-line-indent="-1"><p>Quarta</p></li><li data-line-indent="-1"><p>Quinta</p></li></ol>' +
    '</li></ol></li></ol>\n\n<ol start="6"><li data-item-indent="1"><p>Sexta</p></li></ol>')
  const original = ['1.', 'a.', 'b.', 'c.', 'd.', 'e.', 'f.']
  await expect.poll(labels).toEqual(original)
  await line('Quarta').click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await expect.poll(labels).toEqual(['1.', 'a.', 'b.', 'c.', 'd.', 'e.'])
  await page.keyboard.type('d. ')
  await expect.poll(labels).toEqual(original)
  await expect(item('Quarta')).toHaveAttribute('data-marker-style', 'lower-alpha')
  await clickMarker(page, item('Quarta'))
  await expect(editor.locator('.marker-line-picked')).toHaveCount(6)
  await page.keyboard.press('Control+;')
  await expect.poll(labels).toEqual(original)
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect.poll(labels).toEqual(original)
  await expect(item('Quarta')).toHaveAttribute('data-list-marker', 'd.')
})

test('numerar texto e substituir um bullet continua apenas o trecho do mesmo formato', async ({ page }) => {
  const { line, item, typePrefix } = await openList(page,
    'Introdução\n\n12. Seguinte\n13. Depois\n\n- Outra sequência\n\n' +
    '<ol start="15"><li><p>Decimal</p></li><li data-marker-style="upper-roman"><p>Romano</p></li>' +
    '<li><p>Após o romano</p></li></ol>')
  await line('Introdução').click()
  await page.keyboard.press('Control+;')
  await expect(item('Introdução')).toHaveAttribute('data-list-marker', '1.')
  await expect(item('Seguinte')).toHaveAttribute('data-list-marker', '2.')
  await expect(item('Depois')).toHaveAttribute('data-list-marker', '3.')
  await typePrefix('Outra sequência', '5. ')
  await expect(item('Outra sequência')).toHaveAttribute('data-list-marker', '5.')
  await expect(item('Decimal')).toHaveAttribute('data-list-marker', '6.')
  await expect(item('Romano')).toHaveAttribute('data-list-marker', 'XVI.')
  await expect(item('Após o romano')).toHaveAttribute('data-list-marker', '17.')
})

test('Enter antes de uma lista sugere o número de baixo e só renumera ao confirmar', async ({ page }) => {
  const { editor, line, item } = await openList(page,
    '<p data-indent="1">Introdução</p>\n\n8. Próxima\n9. Última\n\nIntervalo\n\n20. Separada')
  const preview = editor.locator('[data-pending-marker]')
  await line('Introdução').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(preview).toHaveAttribute('data-pending-marker', '8.')
  await expect(item('Próxima')).toHaveAttribute('data-list-marker', '8.')
  await page.keyboard.insertText('Inserida')
  await expect(item('Inserida')).toHaveAttribute('data-list-marker', '8.')
  await expect(item('Próxima')).toHaveAttribute('data-list-marker', '9.')
  await expect(item('Última')).toHaveAttribute('data-list-marker', '10.')
  await expect(item('Separada')).toHaveAttribute('data-list-marker', '20.')
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(item('Próxima')).toHaveAttribute('data-list-marker', '9.')
})

test('a linha pai encontra a numeração abaixo de dois níveis de subitens', async ({ page }) => {
  const { editor, item, labels } = await openList(page,
    '<p></p>\n\n<ul><li data-item-indent="1" data-marker-style="square"><p>Detalhe</p>' +
    '<ol start="3"><li data-marker-style="alpha-paren"><p>Exemplo</p></li></ol></li></ul>\n\n' +
    '<ol start="8"><li data-marker-style="upper-roman"><p>Próxima seção</p></li></ol>')
  const original = ['▪', 'c)', 'VIII.']
  await expect.poll(labels).toEqual(original)
  await editor.locator(':scope > p').first().click()
  await page.keyboard.press('Tab')
  await expect(editor.locator('[data-pending-marker]')).toHaveAttribute('data-pending-marker', 'VIII.')
  await expect.poll(labels).toEqual(original)
  await page.keyboard.insertText('Nova seção')
  const confirmed = ['VIII.', '▪', 'c)', 'IX.']
  await expect.poll(labels).toEqual(confirmed)
  await expect(item('Nova seção')).toHaveAttribute('data-list-marker', 'VIII.')
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect.poll(labels).toEqual(confirmed)
  await expect(item('Detalhe')).toHaveAttribute('data-item-indent', '1')
  await expect(item('Detalhe').locator('ol > li > p')).toHaveText('Exemplo')
})

test('linha vazia entre decimais e romanos continua a sequência de cima', async ({ page }) => {
  const { editor, item, labels } = await openList(page,
    '1. Primeiro\n2. Segundo\n\n<p></p>\n\n' +
    '<ol><li data-marker-style="upper-roman"><p>Seção um</p></li>' +
    '<li data-marker-style="upper-roman"><p>Seção dois</p></li></ol>')
  await expect.poll(labels).toEqual(['1.', '2.', 'I.', 'II.'])
  await editor.locator(':scope > p').filter({ hasText: /^$/ }).first().click()
  await page.keyboard.press('Tab')
  await expect(editor.locator('[data-pending-marker]')).toHaveAttribute('data-pending-marker', '3.')
  await expect(item('Seção um')).toHaveAttribute('data-list-marker', 'I.')
  await page.keyboard.insertText('Terceiro')
  await expect(item('Terceiro')).toHaveAttribute('data-list-marker', '3.')
  await expect.poll(labels).toEqual(['1.', '2.', '3.', 'I.', 'II.'])
})

test('Ctrl+; e o botão de numeração usam a referência disponível na linha vazia', async ({ page }) => {
  const { editor, labels } = await openList(page,
    '<ol><li data-marker-style="upper-roman"><p>Parte um</p></li>' +
    '<li data-marker-style="upper-roman"><p>Parte dois</p></li></ol>\n\n<p></p>\n\n' +
    '1. Decimal\n\nIntervalo\n\n<p></p>\n\n8. Retomar')
  const blank = editor.locator(':scope > p').filter({ hasText: /^$/ })
  await blank.first().click()
  await page.keyboard.press('Control+;')
  await page.keyboard.insertText('Parte três')
  await expect.poll(labels).toEqual(['I.', 'II.', 'III.', '1.', '8.'])
  await blank.first().click()
  await page.getByRole('button', { name: 'Lista numerada (Ctrl+;)', exact: true }).click()
  await page.keyboard.insertText('Intercalar')
  await expect.poll(labels).toEqual(['I.', 'II.', 'III.', '1.', '8.', '9.'])
})

test('digitar números e bullets na sublista altera somente o item sob o cursor', async ({ page }) => {
  const { editor, item, typePrefix } = await openList(page, '- Grupo\n  - [x] Ler\n    - Detalhe\n  - [ ] Revisar\n  - Enviar\n- Outro\n  - Fora')
  await expect(item('Ler').getByRole('checkbox')).toBeChecked()
  await expect(item('Ler')).not.toHaveAttribute('data-list-marker', /.+/)
  const nestedMarker = await item('Detalhe').getAttribute('data-list-marker')
  const siblingMarker = await item('Enviar').getAttribute('data-list-marker')
  const outsideMarker = await item('Fora').getAttribute('data-list-marker')
  for (const prefix of ['2. ', 'i. ', 'a. ']) {
    await typePrefix('Ler', prefix)
    await expect(item('Ler')).toHaveAttribute('data-list-marker', prefix.trim())
    await expect(item('Ler').getByRole('checkbox')).toBeChecked()
    await expect(item('Revisar')).not.toHaveAttribute('data-list-marker', /.+/)
    await expect(item('Revisar').getByRole('checkbox')).not.toBeChecked()
    await expect(item('Enviar')).toHaveAttribute('data-list-marker', siblingMarker!)
  }
  await typePrefix('Ler', '- ')
  await expect(item('Ler').locator('..')).toHaveJSProperty('tagName', 'UL')
  await expect(item('Ler').getByRole('checkbox')).toHaveCount(0)
  await expect(item('Revisar').getByRole('checkbox')).not.toBeChecked()
  await expect(item('Enviar')).toHaveAttribute('data-list-marker', siblingMarker!)
  await expect(item('Detalhe')).toHaveAttribute('data-list-marker', nestedMarker!)
  await expect(item('Fora')).toHaveAttribute('data-list-marker', outsideMarker!)
  await expect(editor.locator(':scope > ul > li > p')).toHaveText(['Grupo', 'Outro'])
})

test('digitar os prefixos completos de tarefa preserva as caixas das outras linhas e os números', async ({ page }) => {
  const { editor, item, labels, typePrefix } = await openList(page,
    '7. Antes\n8. [ ] Agir\n   - Detalhe\n9. Rever\n10. [x] Enviar\n\n<p></p>\n\n12. Fora')
  const original = ['7.', '8.', '◦', '9.', '10.', '12.']
  await expect.poll(labels).toEqual(original)
  const states = () => editor.locator('input[type=checkbox]').evaluateAll(boxes =>
    boxes.map(box => (box as HTMLInputElement).checked))
  await typePrefix('Agir', '- [x] ')
  await expect.poll(labels).toEqual(original)
  await expect.poll(states).toEqual([true, true])
  await expect(item('Rever').getByRole('checkbox')).toHaveCount(0)
  await typePrefix('Rever', '- [ ] ')
  await expect.poll(labels).toEqual(original)
  await expect.poll(states).toEqual([true, false, true])
  for (const name of ['Antes', 'Detalhe', 'Fora']) await expect(item(name).getByRole('checkbox')).toHaveCount(0)
  await editor.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect.poll(labels).toEqual(original)
  await expect.poll(states).toEqual([true, false, true])
  await expect(editor.locator('li > p')).toHaveText(['Antes', 'Agir', 'Detalhe', 'Rever', 'Enviar', 'Fora'])
})

test('os dois painéis removem o marcador da linha independentemente do tipo e preservam a tarefa', async ({ page }) => {
  const { editor, line, item, menu } = await openList(page, '7. [x] Assinar\n8. Conferir\n\n- Enviar')
  const remove = page.getByRole('button', { name: 'Remover marcador', exact: true })
  async function measureRemoveRow() {
    const { width, neighbors } = await remove.evaluate(button => {
      const row = button.getBoundingClientRect()
      const controls = button.closest('[role=group]')!.querySelectorAll('h3, button')
      const neighbors = Array.from(controls).filter(control => {
        const rect = control.getBoundingClientRect()
        return control !== button && rect.top < row.bottom && rect.bottom > row.top
      }).map(control => control.textContent?.trim())
      return { width: row.width, neighbors }
    })
    expect(neighbors).toEqual([])
    return width
  }
  await line('Assinar').click()
  await page.getByRole('button', { name: 'Escolher bullet', exact: true }).click()
  const bulletWidth = await measureRemoveRow()
  await remove.click()
  await expect(item('Assinar')).not.toHaveAttribute('data-list-marker', /.+/)
  await expect(item('Assinar').getByRole('checkbox')).toBeChecked()
  await expect(item('Conferir')).toHaveAttribute('data-list-marker', '7.')
  await line('Enviar').click()
  await menu.click()
  expect(await measureRemoveRow()).toBe(bulletWidth)
  await remove.click()
  await expect(item('Enviar')).toHaveCount(0)
  await editor.press('Control+z')
  await expect(item('Enviar')).toHaveAttribute('data-list-marker', '•')
  await editor.press('Control+z')
  await expect(item('Assinar')).toHaveAttribute('data-list-marker', '7.')
  await expect(item('Conferir')).toHaveAttribute('data-list-marker', '8.')
  await expect(item('Assinar').getByRole('checkbox')).toBeChecked()
})

test('em um grupo misto o menu oferece as ações de caixas da seleção e desfazer restaura o estado de cada linha', async ({ page }) => {
  const { editor, item, line } = await openList(page, '1. Sem caixa\n2. [x] Concluída\n3. [ ] Pendente')
  const done = item('Concluída').getByRole('checkbox')
  const pending = item('Pendente').getByRole('checkbox')
  await clickMarker(page, item('Sem caixa'))
  await expect(editor.locator('.marker-line-picked')).toHaveCount(3)
  await line('Concluída').click({ button: 'right' })
  await expect(page.getByRole('button', { name: 'Adicionar caixa de tarefa', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Remover caixa de tarefa', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Adicionar caixas à seleção', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Remover caixas da seleção', exact: true }).click()
  await expect(done).toHaveCount(0)
  await expect(pending).toHaveCount(0)
  await expect(item('Sem caixa').getByRole('checkbox')).toHaveCount(0)
  await editor.press('Control+z')
  await expect(done).toBeChecked()
  await expect(pending).not.toBeChecked()
  await expect(item('Concluída')).toHaveAttribute('data-list-marker', '2.')
})

test('Ctrl+clique reúne grupos de marcadores e o clique seguinte alterna só o grupo ativo', async ({ page }) => {
  const { editor, item } = await openList(page,
    '1. Alfa\n   - Um\n   - Dois\n2. Beta\n\nIntervalo\n\n- Gama\n- Delta')
  const picks = editor.locator('.marker-line-picked')
  const click = (name: string) => clickMarker(page, item(name))
  const ctrlClick = async (name: string) => {
    await page.keyboard.down('Control')
    try { await click(name) } finally { await page.keyboard.up('Control') }
  }

  await click('Beta')
  await expect(picks).toHaveText(['Alfa', 'Beta'])
  await ctrlClick('Dois')
  await expect(picks).toHaveText(['Alfa', 'Um', 'Dois', 'Beta'])
  await click('Um')
  await expect(picks).toHaveText(['Alfa', 'Um', 'Beta'])
  await click('Um')
  await expect(picks).toHaveText(['Alfa', 'Um', 'Dois', 'Beta'])

  await ctrlClick('Delta')
  await expect(picks).toHaveText(['Alfa', 'Um', 'Dois', 'Beta', 'Gama', 'Delta'])
  await ctrlClick('Gama')
  await expect(picks).toHaveText(['Alfa', 'Um', 'Dois', 'Beta', 'Delta'])
  await ctrlClick('Gama')
  await expect(picks).toHaveText(['Alfa', 'Um', 'Dois', 'Beta', 'Gama', 'Delta'])
  await click('Alfa')
  await expect(picks).toHaveText(['Alfa', 'Beta'])
})

for (const kind of ['bullet', 'numeração'] as const) {
  test(`clique direito em ${kind} distingue o grupo misto de um marcador avulso`, async ({ page }) => {
    const { editor, item, line, id } = await openList(page,
      '4. Alfa\n   - Filha\n5. Beta\n\n- Gama\n- Delta\n\nIntervalo\n\n9. Fora')
    const numeric = kind === 'numeração'
    const targets = numeric ? ['Alfa', 'Beta'] : ['Gama', 'Delta']
    const others = numeric ? ['Gama', 'Delta'] : ['Alfa', 'Beta']
    const single = page.getByRole('button', { name: 'Remover ' + kind, exact: true })
    const group = page.getByRole('button', {
      name: numeric ? 'Remover numerações selecionadas' : 'Remover bullets selecionados', exact: true,
    })
    const marked = (name: string) => editor.locator('li[data-list-marker] > p:first-child')
      .filter({ hasText: new RegExp('^' + name + '$') })
    const columns = () => editor.evaluate(async root => {
      await document.fonts.ready
      const margin = root.getBoundingClientRect().left
      return Object.fromEntries([...root.querySelectorAll('p')].map(row => {
        const range = document.createRange()
        range.selectNodeContents(row)
        return [row.textContent!, range.getBoundingClientRect().left - margin]
      }))
    })
    await expect(marked('Filha')).toBeVisible()
    const before = await columns()
    expect(before.Filha).toBeGreaterThan(before.Alfa)
    for (const name of targets) expect(before[name]).toBeGreaterThan(before.Intervalo)
    await clickMarker(page, item('Alfa'))
    await expect(editor.locator('.marker-line-picked')).toHaveText(['Alfa', 'Beta', 'Gama', 'Delta'])

    const outside = numeric ? 'Fora' : 'Filha'
    await clickMarker(page, item(outside), false, 'right')
    await expect(group).toHaveCount(0)
    await single.click()
    await expect(marked(outside)).toHaveCount(0)
    expect((await columns())[outside]).toBeCloseTo(numeric ? before.Intervalo : before.Alfa, 0)
    for (const name of targets) await expect(marked(name)).toHaveCount(1)
    await editor.press('Control+z')
    await expect(item(outside)).toHaveAttribute('data-list-marker', numeric ? '9.' : '◦')
    expect((await columns())[outside]).toBeCloseTo(before[outside], 0)

    await line('Intervalo').click()
    await clickMarker(page, item(others[0]))
    await clickMarker(page, item(targets[1]), false, 'right')
    await group.click()
    const assertGroupRemoved = async () => {
      for (const name of targets) await expect(marked(name)).toHaveCount(0)
      for (const name of [...others, 'Filha', 'Fora']) await expect(marked(name)).toHaveCount(1)
      const after = await columns()
      for (const name of targets) expect(after[name], name).toBeCloseTo(before.Intervalo, 0)
      for (const name of [...others, 'Filha', 'Fora']) expect(after[name], name).toBeCloseTo(before[name], 0)
    }
    await assertGroupRemoved()
    await editor.press('Control+s')
    await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
      .not.toContain(numeric ? '4. Alfa' : '- Delta')
    await page.reload()
    await assertGroupRemoved()
  })
}

test('alterar a contagem atualiza o mesmo formato e permite reunir a seleção pelo primeiro número', async ({ page }) => {
  const { id, editor, line, item, menu } = await openList(page,
    '1. Um\n2. Dois\n   1. Subitem\n3. Três\n4. Quatro\n5. Cinco\n\nIntervalo\n\n7. Outro grupo')
  const list = editor.locator(':scope > ol > li')
  const labels = () => list.evaluateAll(items => items.map(el => el.getAttribute('data-list-marker')))
  const dialog = page.getByRole('dialog', { name: 'Alterar marcador numérico' })
  const input = dialog.getByRole('textbox', { name: 'Marcador', exact: true })
  const apply = dialog.getByRole('button', { name: 'Aplicar', exact: true })
  await line('Dois').click()
  await menu.click()
  await page.getByRole('button', { name: /Alterar marcador numérico/ }).click()
  await expect(input).toBeFocused()
  await input.fill('8')
  await apply.click()
  await expect.poll(labels).toEqual(['1.', '8.', '9.', '10.', '11.', '7.'])
  await clickMarker(page, item('Dois'), true)
  await expect(input).toBeFocused()
  await expect(editor.locator('.marker-line-picked')).toHaveCount(0)
  await input.fill('VIII')
  await input.press('Enter')
  const romans = ['1.', 'VIII.', '9.', '10.', '11.', '7.']
  await expect.poll(labels).toEqual(romans)
  await expect(item('Subitem')).toHaveAttribute('data-list-marker', 'a.')

  await clickMarker(page, item('Quatro'))
  await expect(editor.locator('.marker-line-picked')).toHaveText(['Um', 'Dois', 'Três', 'Quatro', 'Cinco'])
  expect(await labels()).toEqual(romans)
  await menu.click()
  await page.getByRole('button', { name: 'Numerar a partir de 1', exact: true }).click()
  const unified = ['1.', 'II.', '3.', '4.', '5.', '7.']
  await expect.poll(labels).toEqual(unified)
  await page.keyboard.press('Control+z')
  await expect.poll(labels).toEqual(romans)
  await page.keyboard.press('Control+y')
  await expect.poll(labels).toEqual(unified)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
    .toContain('upper-roman')
  await page.reload()
  await expect.poll(labels).toEqual(unified)
  await expect(item('Subitem')).toHaveAttribute('data-list-marker', 'a.')
})

test('editar a contagem de uma sublista preserva o próximo ramo e cancelar descarta o valor', async ({ page }) => {
  const { editor, line, item } = await openList(page,
    '3. Grupo\n   1. Alfa\n      - Detalhe\n   2. Beta\n4. Outro\n   1. Gama')
  await expect(line('Alfa')).toBeVisible()
  await clickMarker(page, item('Alfa'), true)
  const dialog = page.getByRole('dialog', { name: 'Alterar marcador numérico' })
  const field = dialog.getByRole('textbox', { name: 'Marcador', exact: true })
  await field.fill('III!')
  await expect(dialog.getByRole('button', { name: 'Aplicar' })).toBeDisabled()
  await field.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(item('Alfa')).toHaveAttribute('data-list-marker', 'a.')
  await expect(editor).toBeFocused()
  await clickMarker(page, item('Alfa'), true)
  await field.fill('viii')
  await field.press('Enter')
  await expect(item('Alfa')).toHaveAttribute('data-list-marker', 'viii.')
  await expect(item('Beta')).toHaveAttribute('data-list-marker', 'b.')
  await expect(item('Grupo')).toHaveAttribute('data-list-marker', '3.')
  await expect(item('Outro')).toHaveAttribute('data-list-marker', '4.')
  await expect(item('Gama')).toHaveAttribute('data-list-marker', 'a.')
  await expect(item('Detalhe')).toHaveAttribute('data-list-marker', '▪')
})

test('clique direito no número converte formatos no mesmo nível e lembra a opção só do diálogo', async ({ page }) => {
  const { editor, item, typePrefix } = await openList(page,
    '<ol start="2"><li data-marker-style="lower-alpha"><p>Antes</p></li><li><p>Alvo</p>' +
    '<ol start="6"><li data-marker-style="lower-roman"><p>Filha</p></li></ol></li>' +
    '<li data-marker-style="upper-alpha"><p>Anexo</p></li></ol>\n\n' +
    '- Observação\n\n- [x] Tarefa simples\n\n' +
    '<ol start="12"><li data-marker-style="alpha-paren"><p>Outra série</p></li></ol>\n\n' +
    '13. [x] Aprovar\n\n<p></p>\n\n30. Grupo separado')
  const dialog = page.getByRole('dialog', { name: 'Alterar marcador numérico' })
  const field = dialog.getByRole('textbox', { name: 'Marcador', exact: true })
  const convert = dialog.getByRole('checkbox', { name: 'Aplicar o formato e a contagem aos itens numerados seguintes' })
  const contextAction = page.getByRole('button', { name: /Alterar marcador numérico/ })
  await clickMarker(page, item('Antes'))
  await clickMarker(page, item('Alvo'), false, 'right')
  await contextAction.click()
  await expect(field).toBeFocused()
  await expect(dialog.getByLabel('Prévia do marcador')).toHaveText('3.')
  await expect(convert).not.toBeChecked()
  await field.fill('vii')
  await expect(dialog.getByLabel('Prévia do marcador')).toHaveText('vii.')
  await convert.check()
  await dialog.getByRole('button', { name: 'Aplicar' }).click()
  await expect(dialog).toHaveCount(0)
  const checkResult = async () => {
    await expect(item('Antes')).toHaveAttribute('data-list-marker', 'b.')
    await expect(item('Alvo')).toHaveAttribute('data-list-marker', 'vii.')
    await expect(item('Filha')).toHaveAttribute('data-list-marker', 'vi.')
    await expect(item('Anexo')).toHaveAttribute('data-list-marker', 'viii.')
    await expect(item('Observação')).toHaveAttribute('data-list-marker', '•')
    await expect(item('Tarefa simples').getByRole('checkbox')).toBeChecked()
    await expect(item('Outra série')).toHaveAttribute('data-list-marker', 'ix.')
    await expect(item('Aprovar')).toHaveAttribute('data-list-marker', 'x.')
    await expect(item('Aprovar').getByRole('checkbox')).toBeChecked()
    await expect(item('Grupo separado')).toHaveAttribute('data-list-marker', '30.')
  }
  await checkResult()
  await page.keyboard.press('Control+z')
  await expect(item('Alvo')).toHaveAttribute('data-list-marker', '3.')
  await expect(item('Outra série')).toHaveAttribute('data-list-marker', 'l)')
  await page.keyboard.press('Control+y')
  await checkResult()
  await editor.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await checkResult()
  await clickMarker(page, item('Alvo'), true)
  await expect(convert).toBeChecked()
  await convert.uncheck()
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await clickMarker(page, item('Alvo'), true)
  await expect(convert).toBeChecked()
  await field.press('Escape')
  await typePrefix('Alvo', 'c. ')
  await expect(item('Alvo')).toHaveAttribute('data-list-marker', 'c.')
  await expect(item('Anexo')).toHaveAttribute('data-list-marker', 'viii.')
  await expect(item('Outra série')).toHaveAttribute('data-list-marker', 'ix.')
  await clickMarker(page, item('Observação'), false, 'right')
  await expect(page.getByRole('button', { name: 'Remover bullet', exact: true })).toBeVisible()
  await expect(contextAction).toHaveCount(0)
})

test('escolha de formato permite usar numeração por extenso mesmo com renumeração automática desligada', async ({ page }) => {
  const { item } = await openList(page, '1. Primeiro\n2. Segundo\n3. Terceiro')
  await page.evaluate(() => window.desktop.setPreferences({ autoRenumberFollowing: false }))
  await page.reload()
  const dialog = page.getByRole('dialog', { name: 'Alterar marcador numérico' })
  const field = dialog.getByRole('textbox', { name: 'Marcador', exact: true })
  const convert = dialog.getByRole('checkbox', { name: 'Aplicar o formato e a contagem aos itens numerados seguintes' })
  await clickMarker(page, item('Primeiro'), true)
  await field.fill('a')
  await expect(dialog.getByLabel('Prévia do marcador')).toHaveText('a.')
  await dialog.getByRole('button', { name: 'Aplicar' }).click()
  await expect(item('Primeiro')).toHaveAttribute('data-list-marker', 'a.')
  await expect(item('Segundo')).toHaveAttribute('data-list-marker', '2.')
  await clickMarker(page, item('Segundo'), true)
  await field.fill('8')
  await dialog.getByRole('combobox', { name: 'Formato', exact: true }).selectOption('cardinal-words')
  await expect(dialog.getByLabel('Prévia do marcador')).toHaveText('Oito.')
  await convert.check()
  await dialog.getByRole('button', { name: 'Aplicar' }).click()
  await expect(item('Segundo')).toHaveAttribute('data-list-marker', 'Oito.')
  await expect(item('Terceiro')).toHaveAttribute('data-list-marker', 'Nove.')
})
