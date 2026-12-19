import { test, expect } from './studyFixture'
import { LEGAL_LIST_FORMAT, NUMBER_STYLES } from '../../src/shared/list-format'
import { openTreeNoteInNewTab } from './tree'

for (const [action, tag] of [['botão de bullets', 'ul'], ['atalho de numeração', 'ol']] as const) {
  test(`o ${action} marca somente a linha do cursor após quebras dentro de um item`, async ({ page }) => {
    const source = ['7. Plano\\', '   Abrir o arquivo\\', '   **Rever o esboço**\\', '   Salvar a cópia', '8. Fim', ''].join('\n')
    const { id, revision } = await page.evaluate(async markdown => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      const revision = await api.savePage(id, markdown, (await api.readPage(id)).revision)
      return { id, revision }
    }, source)
    await page.reload()
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    const target = editor.getByText('Rever o esboço', { exact: true })
    await target.click()
    const caret = () => page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset])
    const originalCaret = await caret()
    expect(originalCaret[0]).toBe('Rever o esboço')
    await expect(page.getByRole('button', { name: /^Lista numerada/ })).toHaveAttribute('aria-pressed', 'false')
    if (tag === 'ul') await page.getByRole('button', { name: /^Lista com bullets/ }).click()
    else await page.keyboard.press('Control+;')

    const heads = () => editor.locator('li > p:first-child').evaluateAll(paragraphs =>
      paragraphs.map(paragraph => ({
        text: (paragraph as HTMLElement).innerText.split('\n')[0],
        list: paragraph.parentElement!.parentElement!.localName,
        marker: paragraph.parentElement!.dataset.listMarker,
      })))
    async function expectOnlyTargetMarked() {
      const result = await heads()
      expect(result.map(head => head.text)).toEqual(['Plano', 'Rever o esboço', 'Fim'])
      expect(result[0]).toMatchObject({ list: 'ol', marker: '7.' })
      expect(result[1].list).toBe(tag)
      await expect(editor.locator('strong')).toHaveText('Rever o esboço')
      expect(await editor.innerText()).toMatch(/Plano\s+Abrir o arquivo\s+Rever o esboço\s+Salvar a cópia\s+Fim/)
    }
    await expectOnlyTargetMarked()
    expect(await caret()).toEqual(originalCaret)
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).revision, id)).not.toBe(revision)
    await page.reload()
    await expect(target).toBeVisible()
    await expectOnlyTargetMarked()
  })
}

test('a quebra visual de um parágrafo comprido mantém um só marcador', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const text = 'O texto continua até a próxima margem. '.repeat(12).trimEnd()
  await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, text)
  await page.reload()
  const paragraph = editor.locator('p')
  await expect(paragraph).toHaveText(text)
  const position = await paragraph.evaluate(element => {
    const node = element.firstChild!
    const range = document.createRange()
    range.selectNodeContents(node)
    const second = range.getClientRects()[1]
    if (!second) throw new Error('O texto de teste precisa ocupar pelo menos duas linhas visuais.')
    return { x: second.left + second.width / 2, y: second.top + second.height / 2 }
  })
  await page.mouse.click(position.x, position.y)
  await page.keyboard.press('Control+.')
  await expect(editor.locator('li')).toHaveCount(1)
  await expect(editor.locator('li > p')).toHaveText(text)
})

test('Marcadores por nível sincroniza as abas e as preferências sem regravar as notas', async ({ page }) => {
  const notes = await page.evaluate(async () => {
    const api = window.desktop
    const items = await api.list()
    const models = ['', 'upper-roman lower-alpha lower-roman heart circle square hollow-square diamond hollow-diamond right 0.2']
    return Promise.all(['Artigo 5º', 'ArcoVerde'].map(async (name, i) => {
      const id = items.find(item => item.name === name)!.id
      const attr = models[i] ? ' data-list-format="' + models[i] + '"' : ''
      const markdown = '<ol' + attr + '><li><p>Raiz</p><ol start="4"><li><p>Herdado</p></li>' +
        '<li data-marker-style="alpha-paren"><p>Escolhido</p></li></ol><ul><li><p>Detalhe</p></li></ul></li></ol>'
      return { id, revision: await api.savePage(id, markdown, (await api.readPage(id)).revision) }
    }))
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const toggle = page.getByRole('toolbar', { name: 'Formatação' }).getByRole('checkbox', { name: 'Marcadores por nível' })
  const labels = () => editor.locator('li[data-list-marker]').evaluateAll(rows => rows.map(row => row.getAttribute('data-list-marker')))
  await expect(toggle).toBeChecked()
  await expect.poll(labels).toEqual(['1.', 'd.', 'e)', '◦'])
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect.poll(labels).toEqual(['I.', 'd.', 'e)', '◦'])
  await toggle.uncheck()
  await expect.poll(labels).toEqual(['I.', 'IV.', 'e)', '♥'])
  await page.getByRole('tab', { name: 'Artigo 5º', exact: true }).click()
  await expect.poll(labels).toEqual(['1.', '4.', 'e)', '•'])
  await page.reload()
  await expect(toggle).not.toBeChecked()
  await expect.poll(labels).toEqual(['1.', '4.', 'e)', '•'])

  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByText('Personalizar Numeração', { exact: true }).click()
  const pref = dialog.getByRole('checkbox', { name: 'Usar marcadores por nível de recuo' })
  await expect(pref).not.toBeChecked()
  await pref.check()
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(toggle).toBeChecked()
  await expect.poll(labels).toEqual(['1.', 'd.', 'e)', '◦'])
  for (const { id, revision } of notes)
    expect(await page.evaluate(async id => (await window.desktop.readPage(id)).revision, id)).toBe(revision)
})

test('a prévia segue o primeiro nível e uma escolha manual permanece ao reativar o modelo', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, '1. Raiz\n   1. Filho', (await api.readPage(id)).revision)
  })
  await page.reload()
  const toggle = page.getByRole('toolbar', { name: 'Formatação' }).getByRole('checkbox', { name: 'Marcadores por nível' })
  const preview = editor.locator('[data-pending-marker]')
  await editor.getByText('Filho', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(preview).toHaveAttribute('data-pending-marker', 'b.')
  await toggle.uncheck()
  await expect(preview).toHaveAttribute('data-pending-marker', '2.')
  await page.keyboard.press('Tab')
  await expect(preview).toHaveAttribute('data-pending-marker', '1.')
  await page.keyboard.insertText('Neto')
  const item = editor.getByText('Neto', { exact: true }).locator('..')
  await expect(item).toHaveAttribute('data-list-marker', '1.')
  await page.getByRole('button', { name: 'Personalizar Numeração', exact: true }).click()
  await page.getByRole('group', { name: 'Opções de numeração' }).getByRole('button', { name: NUMBER_STYLES['upper-roman'], exact: true }).click()
  await expect(item).toHaveAttribute('data-list-marker', 'I.')
  await toggle.check()
  await expect(item).toHaveAttribute('data-list-marker', 'I.')
  await expect(editor.getByText('Filho', { exact: true }).locator('..')).toHaveAttribute('data-list-marker', 'a.')
})

test('o menu aplica o modelo à lista e permite mudar a sequência de um subnível', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const item = (line: string) => editor.getByText(line, { exact: true }).locator('xpath=ancestor::li[1]')
  const menuButton = page.getByRole('button', { name: 'Personalizar Numeração' })
  const menu = page.getByRole('group', { name: 'Opções de numeração' })
  await editor.getByText('Direitos políticos', { exact: true }).click()
  await menuButton.click()
  await expect(menu).toBeVisible()
  await menuButton.click()
  await expect(menu).toHaveCount(0)
  await menuButton.click()
  await menu.getByRole('button', { name: 'Jurídica', exact: true }).click()
  await expect(editor).toBeFocused()
  await expect(item('Direitos individuais')).toHaveAttribute('data-list-marker', /^I [–-]$/)
  await expect(item('Direitos políticos')).toHaveAttribute('data-list-marker', /^III [–-]$/)

  await page.keyboard.press('Tab')
  await expect(item('Direitos políticos')).toHaveAttribute('data-list-marker', 'a)')
  await menuButton.click()
  await expect(menu.getByRole('button', { name: NUMBER_STYLES['alpha-paren'], exact: true })).toHaveAttribute('aria-pressed', 'true')
  await menu.getByRole('button', { name: NUMBER_STYLES['decimal-leading-zero'], exact: true }).click()
  await expect(item('Direitos políticos')).toHaveAttribute('data-list-marker', '01.')
  await expect(item('Direitos individuais')).toHaveAttribute('data-list-marker', /^I [–-]$/)
  await menuButton.click()
  await menu.getByRole('button', { name: 'Personalizar lista…' }).click()
  const advanced = page.getByRole('dialog', { name: 'Personalizar Numeração' })
  await advanced.getByRole('radio', { name: 'À esquerda' }).check()
  await advanced.getByRole('slider', { name: 'Distância entre marcador e texto' }).press('End')
  await advanced.getByRole('button', { name: 'Aplicar' }).click()
  await expect(editor).toBeFocused()
  await expect(item('Direitos políticos').locator('..')).toHaveAttribute('data-list-format', /left 1$/)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const { lastPageId } = await window.desktop.preferences()
    return (await window.desktop.readPage(lastPageId!)).markdown
  })).toContain('decimal-leading-zero')
  await page.reload()
  await expect(item('Direitos políticos')).toHaveAttribute('data-list-marker', '01.')
  await expect(item('Direitos individuais')).toHaveAttribute('data-list-marker', /^I [–-]$/)
  await expect(item('Direitos políticos').locator('..')).toHaveAttribute('data-list-format', /left 1$/)
  expect(await page.evaluate(async () => (await window.desktop.preferences()).listFormat.align)).toBe('right')
})

test('as preferências de marcadores são salvas e aplicadas ao criar listas por atalho', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByText('Personalizar Numeração', { exact: true }).click()
  await expect(dialog.getByRole('radio', { name: 'À direita' })).toBeChecked()
  await dialog.getByLabel('Modelo de numeração padrão').selectOption('legal')
  await dialog.getByLabel('Sequência do nível 1', { exact: true }).selectOption('cardinal-words')
  await dialog.getByLabel('Bullet do nível 1', { exact: true }).selectOption('square')
  await dialog.getByRole('radio', { name: 'À esquerda' }).check()
  const gap = dialog.getByRole('slider', { name: 'Distância entre marcador e texto' })
  await gap.press('Home')
  await gap.press('ArrowRight')
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(dialog).toHaveCount(0)
  await page.reload()
  const prefs = await page.evaluate(async () => (await window.desktop.preferences()).listFormat)
  expect(prefs).toEqual({
    ...LEGAL_LIST_FORMAT, numbers: ['cardinal-words', ...LEGAL_LIST_FORMAT.numbers.slice(1)],
    bullets: ['square', ...LEGAL_LIST_FORMAT.bullets.slice(1)], align: 'left', gapCm: 0.05,
  })
  const line = editor.getByText('Anotações de estudo', { exact: true })
  await line.click()
  await page.keyboard.press('Control+;')
  const marked = line.locator('xpath=ancestor::li[1]')
  await expect(marked).toHaveAttribute('data-list-marker', /^Um\.?$/)
  await page.keyboard.press('Control+.')
  await expect(marked).toHaveAttribute('data-list-marker', '▪')
  await page.getByRole('button', { name: 'Personalizar Numeração' }).click()
  await page.getByRole('button', { name: 'Personalizar lista…' }).click()
  const advanced = page.getByRole('dialog', { name: 'Personalizar Numeração' })
  await advanced.getByLabel('Bullet do nível 1', { exact: true }).selectOption('circle')
  await advanced.getByRole('button', { name: 'Aplicar' }).click()
  await expect(marked).toHaveAttribute('data-list-marker', '◦')
  await expect(page.getByRole('button', { name: /^Lista com bullets/ })).toHaveAttribute('aria-pressed', 'true')
})

test('os onze níveis de bullets aparecem na prévia, nas preferências e no menu da linha', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const source = Array.from({ length: 6 }, (_, i) => '  '.repeat(i) + '- Item ' + (i + 1)).join('\n')
  await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, source)
  await page.reload()
  const markers = () => editor.locator('li[data-list-marker]').evaluateAll(items => items.map(item => item.getAttribute('data-list-marker')))
  const preview = editor.locator('[data-pending-marker]')
  const defaults = ['•', '◦', '▪', '▫', '♦', '♢', '▶', '▷', '–', '▲', '△', '•']
  await editor.getByText('Item 6', { exact: true }).click()
  await page.keyboard.press('End')
  for (let level = 7; level <= defaults.length; level++) {
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    await expect(preview).toHaveAttribute('data-pending-marker', defaults[level - 1])
    await page.keyboard.insertText('Item ' + level)
  }
  await expect.poll(markers).toEqual(defaults)

  // Compare the actual ink bounds and centre using the editor's marker font.
  const { shapes, hyphenWidth } = await editor.locator('li[data-list-marker]').evaluateAll(async items => {
    await document.fonts.ready
    const context = document.createElement('canvas').getContext('2d')!
    context.font = '600 100px Inter'
    const hyphen = context.measureText('-')
    const shapes = items.slice(4, 11).map(item => {
      const style = getComputedStyle(item, '::before')
      context.font = style.fontWeight + ' 100px ' + style.fontFamily
      const glyph = item.getAttribute('data-list-marker')!
      const m = context.measureText(glyph)
      const width = m.actualBoundingBoxRight + m.actualBoundingBoxLeft
      const height = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
      context.clearRect(0, 0, 150, 150)
      context.fillText(glyph, 0, 100)
      const centre = context.getImageData(m.width / 2, 100 - m.actualBoundingBoxAscent + height / 2, 1, 1)
      // Hinting can shift the hollow triangle by one pixel at small text sizes.
      const smallBounds = [14, 16, 18].map(size => {
        context.font = style.fontWeight + ' ' + size + 'px ' + style.fontFamily
        const bounds = context.measureText(glyph)
        return [bounds.actualBoundingBoxLeft, bounds.actualBoundingBoxRight,
          bounds.actualBoundingBoxAscent, bounds.actualBoundingBoxDescent]
      })
      return { width, height, advance: m.width, filled: centre.data[3] > 0, smallBounds }
    })
    return { shapes, hyphenWidth: hyphen.actualBoundingBoxRight + hyphen.actualBoundingBoxLeft }
  })
  for (const i of [0, 2, 5]) {
    expect(shapes[i].filled).toBe(true)
    expect(shapes[i + 1]).toEqual({ ...shapes[i], filled: false })
  }
  const [diamond, , right, , dash, up] = shapes
  for (const [width, height] of [[right.width, right.height], [up.height, up.width]]) {
    expect(Math.abs(width / diamond.width - 0.85)).toBeLessThan(0.04)
    expect(Math.abs(height / diamond.height - 0.85)).toBeLessThan(0.04)
  }
  expect(right.height).toBeGreaterThan(right.width)
  expect(Math.abs(up.width - right.height)).toBeLessThanOrEqual(1)
  expect(Math.abs(up.height - right.width)).toBeLessThanOrEqual(1)
  expect(dash.width).toBeGreaterThan(3 * dash.height)
  expect(dash.width).toBeGreaterThan(hyphenWidth)
  expect(dash.width).toBeLessThanOrEqual(1.35 * hyphenWidth)

  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByText('Personalizar Numeração', { exact: true }).click()
  const bullet = (level: number) => dialog.getByLabel('Bullet do nível ' + level, { exact: true })
  const styles = ['diamond', 'hollow-diamond', 'triangle-right', 'hollow-triangle-right', 'dash', 'triangle-up', 'hollow-triangle-up']
  for (const [index, style] of styles.entries()) await expect(bullet(index + 5)).toHaveValue(style)
  const glyphs = ['♠', '♤', '♥', '♡', '♣', '♧', '♦', '♢', '▶', '▷', '–', '▲', '△']
  for (const glyph of glyphs)
    await expect(bullet(5).getByRole('option', { name: new RegExp(glyph) })).toHaveCount(1)
  await bullet(5).selectOption('hollow-heart')
  await bullet(6).selectOption('club')
  await bullet(11).selectOption('triangle-right')
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect.poll(markers).toEqual(['•', '◦', '▪', '▫', '♡', '♣', '▶', '▷', '–', '▲', '▶', '•'])

  await editor.getByText('Item 1', { exact: true }).click()
  await page.getByRole('button', { name: 'Escolher bullet' }).click()
  const menu = page.getByRole('group', { name: 'Opções de bullets' })
  for (const glyph of glyphs)
    await expect(menu.getByRole('button', { name: new RegExp(glyph) })).toHaveCount(1)
  await menu.getByRole('button', { name: /♤/ }).click()
  await editor.getByText('Item 2', { exact: true }).click()
  await page.getByRole('button', { name: 'Escolher bullet' }).click()
  await menu.getByRole('button', { name: /△/ }).click()
  await editor.getByText('Item 3', { exact: true }).click()
  await page.getByRole('button', { name: 'Escolher bullet' }).click()
  await menu.getByRole('button', { name: /–/ }).click()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('data-marker-style="dash"')
  await page.reload()
  await expect.poll(markers).toEqual(['♤', '△', '–', '▫', '♡', '♣', '▶', '▷', '–', '▲', '▶', '•'])
})

test('o cursor formata um item e o clique no marcador formata o nível até a fronteira do ramo', async ({ page }) => {
  const source = [
    '1. Ramo inicial',
    '   1. Alfa',
    '      - Descendente',
    '   2. Beta',
    '   3. Gama',
    '2. Ramo seguinte',
    '   1. Fora do grupo',
    '',
  ].join('\n')
  await page.evaluate(async (markdown) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const { revision } = await api.readPage(id)
    await api.savePage(id, markdown, revision)
  }, source)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const line = (name: string) => editor.getByText(name, { exact: true })
  const item = (name: string) => line(name).locator('xpath=ancestor::li[1]')
  const picks = editor.locator('.marker-line-picked')
  const numbering = page.getByRole('button', { name: 'Personalizar Numeração', exact: true })
  const bullets = page.getByRole('button', { name: 'Escolher bullet', exact: true })
  const numbersMenu = page.getByRole('group', { name: 'Opções de numeração' })
  const bulletMenu = page.getByRole('group', { name: 'Opções de bullets' })

  await line('Beta').click()
  await numbering.click()
  await expect(numbersMenu.getByRole('heading', { name: 'Numeração da linha' })).toBeVisible()
  await numbersMenu.getByRole('button', { name: NUMBER_STYLES['upper-roman'], exact: true }).click()
  await expect(item('Beta')).toHaveAttribute('data-list-marker', 'II.')
  await expect(item('Alfa')).toHaveAttribute('data-list-marker', 'a.')
  await expect(item('Gama')).toHaveAttribute('data-list-marker', 'c.')
  await expect(item('Descendente')).toHaveAttribute('data-list-marker', '▪')

  const marker = await item('Beta').boundingBox()
  await page.mouse.click(marker!.x - 12, marker!.y + 9)
  await expect(picks).toHaveText(['Alfa', 'Beta', 'Gama'])
  await numbering.click()
  await expect(numbersMenu.getByRole('heading', { name: 'Numeração da seleção' })).toBeVisible()
  await expect(numbersMenu.locator('[aria-pressed=true]')).toHaveCount(0)
  await expect(numbersMenu.getByRole('button', { name: 'Jurídica' })).toHaveCount(0)
  await numbersMenu.getByRole('button', { name: NUMBER_STYLES['decimal-leading-zero'], exact: true }).click()
  await expect(item('Beta')).toHaveAttribute('data-list-marker', '02.')
  await expect(picks).toHaveText(['Alfa', 'Beta', 'Gama'])
  await bullets.click()
  await bulletMenu.getByRole('button', { name: '▫ Quadrado vazado', exact: true }).click()
  await expect(editor.locator('ul > li[data-list-marker="▫"] > p')).toHaveText(['Alfa', 'Beta', 'Gama'])
  await expect(item('Descendente')).toHaveAttribute('data-list-marker', '▪')
  await expect(item('Fora do grupo')).toHaveAttribute('data-list-marker', 'a.')
  await expect(item('Ramo seguinte')).toHaveAttribute('data-list-marker', '2.')

  await line('Gama').click()
  await expect(picks).toHaveCount(0)
  await bullets.click()
  await expect(bulletMenu.getByRole('button', { name: '▫ Quadrado vazado', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await bulletMenu.getByRole('button', { name: '• Disco', exact: true }).click()
  await expect(item('Gama')).toHaveAttribute('data-list-marker', '•')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('hollow-square')
  await page.reload()
  await expect(editor.locator('ul > li[data-list-marker="▫"] > p')).toHaveText(['Alfa', 'Beta'])
  await expect(item('Gama')).toHaveAttribute('data-list-marker', '•')
  await expect(item('Fora do grupo')).toHaveAttribute('data-list-marker', 'a.')
  await line('Gama').click()
  await bullets.click()
  await bulletMenu.getByRole('button', { name: 'Usar padrão do nível' }).click()
  await expect(item('Gama')).toHaveAttribute('data-list-marker', '◦')
  await expect(item('Beta')).toHaveAttribute('data-list-marker', '▫')
})

for (const [levels, tail] of [
  [4, 'hollow-triangle-right hollow-square disc circle square hollow-square disc'],
  [6, 'hollow-triangle-right hollow-square disc circle diamond'],
  [10, 'hollow-triangle-right'],
] as const) {
  test(`modelo de ${levels} bullets conserva o ciclo até escolher um glifo em um dos níveis novos`, async ({ page }) => {
    const styles = ['square', 'hollow-square', 'disc', 'circle', 'diamond', 'hollow-diamond',
      'triangle-right', 'hollow-triangle-right', 'triangle-up', 'hollow-triangle-up']
    const old = 'decimal lower-alpha lower-roman ' + styles.slice(0, levels).join(' ')
    await page.evaluate(async ({ format, levels }) => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      const html = '<ul data-list-format="' + format + ' right 0.2"><li><p>Raiz</p></li>' +
        '<li data-item-indent="' + levels + '"><p>Primeiro repetido</p></li>' +
        '<li data-item-indent="' + (levels + 1) + '"><p>Segundo repetido</p></li></ul>'
      await api.savePage(id, html, (await api.readPage(id)).revision)
    }, { format: old, levels })
    await page.reload()
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    const list = editor.locator(':scope > ul')
    const row = (label: string) => list.getByText(label, { exact: true }).locator('..')
    const dialog = page.getByRole('dialog', { name: 'Personalizar Numeração' })
    const first = dialog.getByLabel('Bullet do nível ' + (levels + 1), { exact: true })
    const second = dialog.getByLabel('Bullet do nível ' + (levels + 2), { exact: true })
    async function customize() {
      await editor.getByText('Raiz', { exact: true }).click()
      await page.getByRole('button', { name: 'Personalizar Numeração', exact: true }).click()
      await page.getByRole('button', { name: 'Personalizar lista…' }).click()
    }
    await customize()
    await expect(first.locator('option:checked')).toHaveText('Repete o 1º nível (▪)')
    if (levels < 10) await expect(second.locator('option:checked')).toHaveText('Repete o 2º nível (▫)')
    await dialog.getByRole('radio', { name: 'À esquerda' }).check()
    await dialog.getByRole('button', { name: 'Aplicar' }).click()
    await expect(list).toHaveAttribute('data-list-format', old + ' left 0.2')
    await expect(row('Primeiro repetido')).toHaveAttribute('data-list-marker', '▪')
    await expect(row('Segundo repetido')).toHaveAttribute('data-list-marker', '▫')
    await customize()
    await first.selectOption('hollow-triangle-right')
    if (levels < 10) await expect(second).toHaveValue('hollow-square')
    await dialog.getByRole('button', { name: 'Aplicar' }).click()
    await editor.press('Control+s')
    const updated = old + ' ' + tail + ' left 0.2'
    await expect.poll(() => page.evaluate(async () => {
      const api = window.desktop
      return (await api.readPage((await api.preferences()).lastPageId!)).markdown
    })).toContain(updated)
    await page.reload()
    await expect(list).toHaveAttribute('data-list-format', updated)
    await expect(row('Primeiro repetido')).toHaveAttribute('data-list-marker', '▷')
    await expect(row('Segundo repetido')).toHaveAttribute('data-list-marker', levels === 10 ? '▪' : '▫')
  })
}
