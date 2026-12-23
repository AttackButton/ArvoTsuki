import { test, expect } from './studyFixture'
import { treeRow } from './tree'

test('Ctrl+setas salta entre as raízes e Ctrl+T amplia da linha ao ramo e à nota', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const selected = () => page.evaluate(() => getSelection()?.toString().trim())
  const caret = () => page.evaluate(() => {
    const selection = getSelection()!
    return [selection.anchorNode?.textContent, selection.anchorOffset, selection.isCollapsed]
  })
  await editor.getByText('Liberdade religiosa', { exact: true }).click()
  await page.keyboard.press('Control+ArrowUp')
  await expect.poll(caret).toEqual(['Direitos individuais', 0, true])
  await page.keyboard.press('Control+ArrowDown')
  await expect.poll(caret).toEqual(['Direitos sociais', 0, true])
  await page.keyboard.down('Control')
  await page.keyboard.down('t')
  await page.keyboard.down('t')
  await page.keyboard.up('t')
  await page.keyboard.up('Control')
  await expect.poll(selected).toBe('Direitos sociais')
  await page.keyboard.press('Control+t')
  await expect.poll(selected).toMatch(/^Direitos sociais\s+Educação\s+Saúde$/)
  await page.keyboard.press('Control+t')
  const note = await selected()
  expect(note).toContain('Direitos fundamentais')
  expect(note).toContain('Para revisar')
  await page.keyboard.press('Control+a')
  expect(await selected()).toBe(note)
})

test('Alt e setas movem a ideia numerada da página ArcoVerde para antes e depois do título', async ({ page }) => {
  await treeRow(page, 'ArcoVerde').click()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const idea = 'Ideias para o meu espaço de anotações.'
  await editor.getByText(idea, { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Control+;')
  const before = editor.locator(':scope > ol:first-child > li > p')
  const after = editor.locator(':scope > h1 + ol > li > p')
  await expect(after).toHaveText(idea)
  await page.keyboard.press('Alt+ArrowUp')
  await expect(before).toHaveText(idea)
  await expect(editor.locator(':scope > ol + h1')).toHaveText('ArcoVerde')
  expect(await page.evaluate(() => getSelection()?.anchorOffset)).toBe(1)
  await page.keyboard.press('Alt+ArrowDown')
  await expect(after).toHaveText(idea)
  await page.keyboard.press('Control+z')
  await expect(before).toHaveText(idea)
  await page.keyboard.press('Control+s')
  await page.reload()
  await expect(before).toHaveText(idea)
  await expect(editor.locator('li')).toHaveCount(1)
})

test('Shift+Tab reduz o recuo do parágrafo e da sublista e preserva a edição no Markdown', async ({
  page,
}) => {
  const editor = page.locator('.tiptap[contenteditable="true"]')
  await expect(editor).toBeVisible()
  const paragraphs = editor.locator('p')
  const ordinary = paragraphs.filter({ hasText: /^Anotações de estudo$/ })
  await ordinary.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(ordinary).toHaveAttribute('data-indent', '1')
  expect(await page.evaluate(() => getSelection()?.anchorOffset)).toBe(1)

  // The nested bullet rises to the parent's level while keeping its own marker.
  const nested = editor.locator('ol > li > ul > li > p').filter({ hasText: /^Saúde$/ })
  await nested.click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Tab')
  const lifted = editor.locator(':scope > ul > li > p').filter({ hasText: /^Saúde$/ })
  await expect(lifted).toHaveCount(1)
  expect(await page.evaluate(() => getSelection()?.anchorOffset)).toBe(5)
  await page.keyboard.press('Control+z')
  await expect(nested).toHaveCount(1)
  await page.keyboard.press('Control+y')
  await expect(lifted).toHaveCount(1)
  await page.keyboard.press('Control+s')

  const saved = () =>
    page.evaluate(async () => {
      const id = (await window.desktop.list()).find((row) => row.name === 'Artigo 5º')!.id
      return (await window.desktop.readPage(id)).markdown
    })
  await expect.poll(saved).toMatch(/data-indent="1"/)
  await expect.poll(saved).toMatch(/^- Saúde$/m)

  await page.getByRole('treeitem', { name: /^ArcoVerde/ }).click()
  await expect(editor.locator('h1')).toHaveText('ArcoVerde')
  await page.getByRole('treeitem', { name: /^Artigo 5º/ }).click()
  await expect(lifted).toHaveCount(1)
  await expect(ordinary).toHaveAttribute('data-indent', '1')
  await editor.focus()
  await expect
    .poll(() =>
      page.evaluate(() => ({
        line: getSelection()?.anchorNode?.textContent,
        offset: getSelection()?.anchorOffset,
      })),
    )
    .toEqual({ line: 'Saúde', offset: 5 })
  await page.reload()
  await expect(lifted).toHaveCount(1)
  await expect(ordinary).toHaveAttribute('data-indent', '1')
})

test('atalhos de lista operam na linha com caret no meio e Enter mantém a numeração', async ({
  page,
}) => {
  const editor = page.locator('.tiptap[contenteditable="true"]')
  const paragraph = editor.locator('p').filter({ hasText: /^Anotações de estudo$/ })
  await paragraph.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Control+.')
  await expect(
    editor.locator(':scope > ul > li > p').filter({ hasText: /^Anotações de estudo$/ }),
  ).toHaveCount(1)
  await page.keyboard.press('Control+;')
  const firstList = editor.locator(':scope > ol').first()
  await expect(firstList.locator(':scope > li > p')).toHaveText(['Anotações de estudo'])
  await page.keyboard.press('Enter')
  await expect(firstList.locator(':scope > li > p')).toHaveText(['A', 'notações de estudo'])
  await page.keyboard.press('Tab')
  await expect(firstList.locator('li > ol > li > p')).toHaveText('notações de estudo')
  await page.keyboard.press('Shift+Tab')
  await expect(firstList.locator(':scope > li > p')).toHaveText(['A', 'notações de estudo'])
})

test('Alt e setas movem itens com suas sublistas e alteram recuo em um nível', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const titles = editor.locator(':scope > ol > li > p')
  await titles.filter({ hasText: 'Direitos sociais' }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Alt+ArrowUp')
  await expect(titles).toHaveText([
    'Direitos sociais',
    'Direitos individuais',
    'Direitos políticos',
  ])
  await expect(editor.locator(':scope > ol > li').first().locator('li > p')).toHaveText([
    'Educação',
    'Saúde',
  ])
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+y')
  expect(await page.evaluate(() => getSelection()?.anchorOffset)).toBe(1)
  await page.keyboard.press('Alt+ArrowDown')
  await expect(titles).toHaveText([
    'Direitos individuais',
    'Direitos sociais',
    'Direitos políticos',
  ])
  await page.keyboard.press('Alt+ArrowRight')
  await expect(titles).toHaveText(['Direitos individuais', 'Direitos políticos'])
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(titles).toHaveText([
    'Direitos individuais',
    'Direitos sociais',
    'Direitos políticos',
  ])
  expect(await page.evaluate(() => getSelection()?.anchorOffset)).toBe(1)
})

test('com a proteção de bullets ativa, o espaço inicial é bloqueado e o interno continua editável', async ({
  page,
}) => {
  await page.evaluate(() => window.desktop.setPreferences({ preventBulletLeadingSpaces: true }))
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const bullet = editor.locator('li > p').filter({ hasText: /^Saúde$/ })
  await bullet.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Space')
  await page.keyboard.press('Space')
  await expect(bullet).toHaveCount(1)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  await expect(editor.locator('li > p').filter({ hasText: /^S aúde$/ })).toHaveCount(1)
  await page.keyboard.press('Backspace')
  await expect(bullet).toHaveCount(1)
})

test('a barra reconhece a linha desmarcada e o recuo mantém o espaço do marcador', async ({
  page,
}) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const nested = editor.locator('li > ul > li > p').filter({ hasText: /^Educação$/ })
  await nested.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Control+.')
  await expect(page.getByRole('button', { name: /^Lista com bullets/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await expect(page.getByRole('button', { name: /^Lista numerada/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await page.keyboard.press('Control+.')
  await expect(nested).toHaveCount(1)
  const para = editor.locator('p').filter({ hasText: /^Anotações de estudo$/ })
  await para.click()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  const padding = () => para.evaluate((el) => parseFloat(getComputedStyle(el).paddingInlineStart))
  const original = await padding()
  expect(original).toBeGreaterThan(0)
  await page.keyboard.press('Control+.')
  expect(await padding()).toBe(0)
  expect(
    await para.evaluate((el) => parseFloat(getComputedStyle(el.parentElement!).marginInlineStart)),
  ).toBeGreaterThan(0)
  await page.keyboard.press('Control+.')
  expect(await padding()).toBe(original)
})

test('desmarcar e remarcar uma linha com filhos conserva a sublista após reabrir a página', async ({
  page,
}) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const label = editor.locator('p').filter({ hasText: /^Direito à liberdade$/ })
  await label.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Control+.')
  const group = editor.locator('[data-notarium="unmarked-item"]')
  await expect(group.locator('li > p')).toHaveText([
    'Liberdade de expressão',
    'Liberdade religiosa',
  ])
  await page.keyboard.press('Control+s')
  await page.getByRole('treeitem', { name: /^ArcoVerde/ }).click()
  await expect(editor.locator('h1')).toHaveText('ArcoVerde')
  await page.getByRole('treeitem', { name: /^Artigo 5º/ }).click()
  await expect(group).toHaveCount(1)
  await editor.focus()
  await page.keyboard.press('Control+.')
  await expect(group).toHaveCount(0)
  const parent = editor
    .locator('li')
    .filter({ has: page.locator(':scope > p', { hasText: /^Direito à liberdade$/ }) })
  await expect(parent.locator(':scope > ul > li > p')).toHaveText([
    'Liberdade de expressão',
    'Liberdade religiosa',
  ])
  expect(await page.evaluate(() => getSelection()?.anchorOffset)).toBe(1)
})

test('a numeração sugerida aceita digitação e uma linha abandonada sobrevive à reabertura', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.getByText('Direitos políticos', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  const preview = editor.locator('[data-pending-marker]')
  await expect(preview).toHaveAttribute('data-pending-marker', '4.')
  await page.keyboard.type('Novo direito')
  await expect(preview).toHaveCount(0)
  await expect(editor.locator('ol > li > p').filter({ hasText: /^Novo direito$/ })).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(preview).toHaveAttribute('data-pending-marker', '5.')
  await page.keyboard.press('Control+s')
  const saved = () => page.evaluate(async () => {
    const id = (await window.desktop.list()).find((row) => row.name === 'Artigo 5º')!.id
    return (await window.desktop.readPage(id)).markdown
  })
  await expect.poll(saved).toMatch(/Novo direito[^\n]*\n\n<p><\/p>/)
  await editor.locator('h1').click()
  await expect(preview).toHaveCount(0)
  const blank = editor.locator(':scope > p').filter({ hasText: /^$/ })
  await blank.click()
  await page.keyboard.type('Observação')
  await expect(editor.locator(':scope > p').filter({ hasText: /^Observação$/ })).toBeVisible()
  await page.keyboard.press('Control+s')
  await expect.poll(saved).toContain('Observação')
  await page.reload()
  await expect(editor.locator(':scope > p').filter({ hasText: /^Observação$/ })).toBeVisible()
  await expect(editor.locator(':scope > ol > li')).toHaveCount(4)
})

test('Tab na sugestão alinha o caret ao próximo nível e o histórico conserva a linha', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.getByText('Direitos políticos', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  const preview = editor.locator('[data-pending-marker]')
  const textEdge = (line: HTMLParagraphElement) =>
    line.getBoundingClientRect().left + parseFloat(getComputedStyle(line).paddingInlineStart)
  const firstEdge = await preview.evaluate(textEdge)
  await page.keyboard.press('Tab')
  await expect(preview).toHaveAttribute('data-pending-marker', 'a.')
  expect(await preview.evaluate(el => el.contains(getSelection()?.anchorNode ?? null))).toBe(true)
  const nextEdge = await preview.evaluate(textEdge)
  expect(nextEdge).toBeGreaterThan(firstEdge)
  await page.keyboard.type('Filho')
  const item = editor.locator('li > ol > li > p').filter({ hasText: /^Filho$/ })
  await expect(item).toHaveCount(1)
  expect(Math.abs((await item.evaluate(textEdge)) - nextEdge)).toBeLessThan(1)
  await page.keyboard.press('Control+z')
  await expect(item).toHaveCount(0)
  await page.keyboard.press('Control+y')
  await expect(item).toHaveCount(1)
  expect(await page.evaluate(() => getSelection()?.anchorOffset)).toBe(5)
})

test('a prévia promovida usa a coluna e o alinhamento da lista personalizada', async ({ page }) => {
  await page.evaluate(async () => {
    const id = (await window.desktop.list()).find(row => row.name === 'Artigo 5º')!.id
    const { revision } = await window.desktop.readPage(id)
    const format = 'ordinal-words lower-alpha lower-roman disc circle square hollow-square left 0.7'
    const markdown = '<ol start="8" data-list-format="' + format + '">'
      + '<li><p>pai</p><ol><li><p>filho</p></li></ol></li>'
      + '<li><p>irmão</p></li><li><p>outro</p></li><li><p>último</p></li></ol>\n'
    await window.desktop.savePage(id, markdown, revision)
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.getByText('filho', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+Tab')
  const preview = editor.locator('[data-pending-marker]')
  const marker = await preview.getAttribute('data-pending-marker')
  const previewBox = await preview.evaluate(el => {
    const box = getComputedStyle(el)
    const marker = getComputedStyle(el, '::before')
    return {
      x: el.getBoundingClientRect().left + parseFloat(box.paddingInlineStart),
      width: parseFloat(marker.width), align: marker.textAlign,
    }
  })
  expect(previewBox.align).toBe('left')
  await page.keyboard.type('promovido')
  const item = editor.locator(':scope > ol > li').filter({ hasText: /^promovido$/ })
  await expect(item).toHaveAttribute('data-list-marker', marker!)
  const confirmed = await item.evaluate(el => ({
    x: el.firstElementChild!.getBoundingClientRect().left,
    width: parseFloat(getComputedStyle(el, '::before').width),
  }))
  expect(Math.abs(confirmed.x - previewBox.x)).toBeLessThan(1)
  expect(Math.abs(confirmed.width - previewBox.width)).toBeLessThan(1)
})

test('o clique no fim do marcador longo respeita o zoom e a área livre ao lado desfaz a seleção', async ({ page }) => {
  await page.evaluate(async () => {
    const { lastPageId } = await window.desktop.preferences()
    const { revision } = await window.desktop.readPage(lastPageId!)
    const markdown = '<ol start="1234"><li data-marker-style="cardinal-words"><p>Primeira</p></li>' +
      '<li><p>Segunda</p></li></ol>\n'
    await window.desktop.savePage(lastPageId!, markdown, revision)
    await window.desktop.setPreferences({ pageZoom: 150 })
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const marker = editor.locator('li[data-long-list-marker]')
  await expect(marker).toHaveCount(1)
  const { width, y, end, right } = await marker.evaluate(el => {
    const box = el.getBoundingClientRect()
    const label = getComputedStyle(el, '::before')
    const width = parseFloat(label.width)
    return { width, y: box.top + parseFloat(label.height) * 1.5 / 2, end: box.left + width * 1.5, right: box.right }
  })
  expect(end + 4).toBeLessThan(right)
  await page.mouse.click(end - 2, y)
  await expect(editor.locator('.marker-line-picked')).toHaveText(['Primeira', 'Segunda'])
  await expect(marker.locator('p')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  expect(await marker.evaluate(el => parseFloat(getComputedStyle(el, '::before').width))).toBeCloseTo(width, 1)
  await page.mouse.click(end + 4, y)
  await expect(editor.locator('.marker-line-picked')).toHaveCount(0)
})

test('o fundo acompanha só o marcador e preserva a coluna clicável nos dois alinhamentos', async ({ page }) => {
  await page.evaluate(async () => {
    const id = (await window.desktop.preferences()).lastPageId!
    const { revision } = await window.desktop.readPage(id)
    const format = 'decimal lower-alpha lower-roman disc circle square hollow-square left 0.2'
    await window.desktop.savePage(id, '<ol data-marker-width="6"><li><p>Numerada</p></li></ol>\n\nIntervalo\n\n'
      + '<ul data-marker-width="6" data-list-format="' + format + '"><li><p>Bullet</p></li></ul>', revision)
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  for (const [text, align] of [['Numerada', 'right'], ['Bullet', 'left']]) {
    const head = editor.getByText(text, { exact: true })
    const item = head.locator('..')
    const measure = () => item.evaluate(el => {
      const label = getComputedStyle(el, '::before')
      const box = el.getBoundingClientRect()
      const start = box.left + parseFloat(label.left)
      const width = parseFloat(label.width)
      return { start, end: start + width, width, y: box.top + parseFloat(label.height) / 2,
        fill: label.backgroundColor, textStart: el.firstElementChild!.getBoundingClientRect().left }
    })
    const before = await measure()
    const x = align === 'right' ? before.start + 3 : before.end - 3
    await page.mouse.click(x, before.y)
    await expect(head).toHaveClass(/marker-line-picked/)
    await expect(head).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    const selected = await measure()
    expect(selected.fill).not.toEqual(before.fill)
    expect(selected.width).toBeLessThan(before.width / 2)
    const edge = align === 'right' ? 'end' : 'start'
    expect(selected[edge]).toBeCloseTo(before[edge], 1)
    expect(selected.textStart).toBe(before.textStart)
    expect(await item.evaluate((el, point) => document.elementFromPoint(point.x, point.y) === el, { x, y: before.y })).toBe(true)
    await page.keyboard.press('Escape')
    await expect(editor.locator('.marker-line-picked')).toHaveCount(0)
  }
})
