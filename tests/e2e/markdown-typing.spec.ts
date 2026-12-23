import type { Locator, Page } from '@playwright/test'
import { expect, launch, test } from './studyFixture'
import { treeRow } from './tree'
import { markdownShortcuts } from '../../src/shared/markdown-typing'

const content = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function openBlankNote(page: Page) {
  const id = await page.evaluate(async () => {
    const api = window.desktop
    const projects = (await api.list()).find((node) => node.name === 'Projetos')!
    return (await api.create('page', projects.id, 'Ensaio de digitação')).id
  })
  await page.reload()
  await treeRow(page, 'Ensaio de digitação').click()
  await expect(content(page)).toHaveText('')
  await content(page).click()
  return id
}

async function typingSettings(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: /^Preferências/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByText('Markdown ao digitar', { exact: true }).click()
  return dialog
}

async function nextParagraph(page: Page) {
  const editor = content(page)
  await editor.locator(':scope > :last-child').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
}

// Chromium uses a nonbreaking space for some spaces typed at a text boundary.
// Keep their number and position when checking the actual formatting range.
function exactText(locator: Locator) {
  return locator.evaluateAll(nodes => nodes.map(node => node.textContent!.replaceAll('\u00a0', ' ')))
}

for (const [prefix, list, insideParagraph] of [
  ['- ', 'ul', false], ['. ', 'ul', true], ['1. ', 'ol', false], ['a) ', 'ol', true], ['a. ', 'ol', false], ['IX. ', 'ol', true],
] as const) {
  test(`digitar "${prefix}" marca uma única linha e conserva as colunas das vizinhas`, async ({ page }) => {
    const source = ['7. Plano', '   - Preparar o arquivo', '',
      ...(insideParagraph ? ['   Ler o roteiro\\'] : []),
      '   Organizar os blocos\\', '   Mover as peças\\', '   Salvar a cópia', '8. Fim'].join('\n')
    const { id, revision } = await page.evaluate(async markdown => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      const revision = await api.savePage(id, markdown, (await api.readPage(id)).revision)
      return { id, revision }
    }, source)
    await page.reload()
    const editor = content(page)
    const target = 'Organizar os blocos'
    await expect(editor).toContainText(target)
    await page.evaluate(() => document.fonts.ready.then(() => {}))
    const rowPositions = () => editor.evaluate(el => {
      const rows: Record<string, { x: number; y: number }> = {}
      const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      while (texts.nextNode()) {
        const label = texts.currentNode.textContent!
        if (!label.trim()) continue
        const range = document.createRange()
        range.setStart(texts.currentNode, 0)
        range.setEnd(texts.currentNode, 1)
        const box = range.getBoundingClientRect()
        rows[label] = { x: box.left, y: box.top + box.height / 2 }
      }
      return rows
    })
    const before = await rowPositions()
    await page.mouse.click(before[target].x + 1, before[target].y)
    const caret = () => page.evaluate(() => {
      const { anchorNode, anchorOffset } = getSelection()!
      // Chromium can place the caret just after a <br> on its paragraph,
      // equivalent to offset zero of the following text node.
      if (anchorNode instanceof Element) return [anchorNode.childNodes[anchorOffset]?.textContent, 0]
      return [anchorNode?.textContent, anchorOffset]
    })
    expect(await caret()).toEqual([target, 0])
    await page.keyboard.type(prefix)
    const edited = editor.locator(`${list} > li > p:first-child`).filter({ hasText: /^Organizar os blocos$/ })
    async function expectOnlyTargetChanged() {
      await expect(edited).toHaveCount(1)
      const after = await rowPositions()
      for (const [label, point] of Object.entries(before)) {
        if (label !== target) expect(Math.abs(after[label].x - point.x), label).toBeLessThan(1)
      }
      await expect(editor.locator('ol[start="7"] > li').first()).toHaveAttribute('data-list-marker', '7.')
      if (prefix.startsWith('a') || prefix.startsWith('IX')) {
        await expect(edited.locator('..')).toHaveAttribute('data-list-marker', prefix.trim())
      }
    }
    await expectOnlyTargetChanged()
    expect(await caret()).toEqual([target, 0])
    if (prefix === '- ') {
      await page.keyboard.press('Control+z')
      await expect(edited).toHaveCount(0)
      expect(await caret()).toEqual([prefix + target, prefix.length])
      await page.keyboard.press('Control+y')
      await expectOnlyTargetChanged()
      expect(await caret()).toEqual([target, 0])
    }
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).revision, id)).not.toBe(revision)
    await page.reload()
    await expectOnlyTargetChanged()
  })
}

test('em um item recém-criado, o primeiro Backspace tira o marcador e o segundo diminui o recuo', async ({ page }) => {
  await openBlankNote(page)
  const editor = content(page)
  const textColumn = () => editor.locator('p').evaluate(el =>
    el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingInlineStart))
  const margin = await textColumn()
  for (const marker of ['- ', '13. ', 'IX. ']) {
    await page.keyboard.type(marker)
    await expect(editor.locator('li[data-list-marker]')).toHaveCount(1)
    const markedColumn = await textColumn()
    expect(markedColumn).toBeGreaterThan(margin)
    await page.keyboard.press('Backspace')
    await expect(editor.locator('li')).toHaveCount(0)
    await expect(editor.locator('p')).toHaveText('')
    await expect.poll(textColumn).toBeCloseTo(markedColumn, 0)
    await page.keyboard.press('Backspace')
    await expect.poll(textColumn).toBeCloseTo(margin, 0)
    await expect(editor.locator(':scope > p')).toHaveText('')
  }
})

test('IX seguido de ponto e espaço cria numeração romana que continua após reabrir a página', async ({ page }) => {
  const id = await openBlankNote(page)
  const editor = content(page)
  await page.keyboard.type('IX. Nove')
  await expect(editor.locator('ol > li')).toHaveAttribute('data-list-marker', 'IX.')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Dez')
  await expect(editor.locator('ol > li').nth(1)).toHaveAttribute('data-list-marker', 'X.')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
    .toContain('Dez')
  await page.reload()
  await editor.getByText('Dez', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Onze')
  await expect(editor.locator('ol > li').nth(2)).toHaveAttribute('data-list-marker', 'XI.')
})

test('as opções de digitação permitem usar ponto como bullet e manter numerais como texto literal', async ({ page }) => {
  const id = await openBlankNote(page)
  await page.evaluate(async id => {
    const api = window.desktop
    const { revision } = await api.readPage(id)
    await api.savePage(id, 'Decimal\n\nRomano\n\nPonto\n\nHífen\n\nAlfabético\n\nOutro\n\nAlínea\n', revision)
  }, id)
  await page.reload()
  const editor = content(page)
  const prefix = async (word: string, marker: string) => {
    const line = editor.getByText(word, { exact: true })
    await line.scrollIntoViewIfNeeded()
    const point = await line.evaluate(el => {
      const range = document.createRange()
      range.setStart(el.firstChild!, 0)
      range.setEnd(el.firstChild!, 1)
      const bounds = range.getBoundingClientRect()
      return { x: bounds.left + 1, y: bounds.top + bounds.height / 2 }
    })
    await page.mouse.click(point.x, point.y)
    await expect.poll(() => page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset])).toEqual([word, 0])
    await page.keyboard.type(marker)
  }
  const settings = await typingSettings(page)
  const option = (key: 'dotBullet' | 'bulletList' | 'orderedList' | 'romanOrderedList' | 'alphaOrderedList') =>
    settings.getByRole('checkbox', { name: markdownShortcuts[key][0], exact: true })
  await expect(option('dotBullet')).toBeChecked()
  await expect(option('orderedList')).toBeChecked()
  await expect(option('romanOrderedList')).toBeChecked()
  await expect(option('alphaOrderedList')).toBeChecked()
  await option('bulletList').uncheck()
  await option('romanOrderedList').uncheck()
  await option('alphaOrderedList').uncheck()
  await settings.getByRole('button', { name: 'Salvar' }).click()
  await expect(settings).toHaveCount(0)
  await prefix('Decimal', '13. ')
  await expect(editor.locator('ol > li')).toHaveAttribute('data-list-marker', '13.')
  await prefix('Romano', 'IX. ')
  await prefix('Hífen', '- ')
  await prefix('Ponto', '. ')
  await prefix('Alfabético', 'a) ')
  await expect(editor.locator(':scope > p').filter({ hasText: /^a\) Alfabético$/ })).toBeVisible()
  await expect(editor.locator('ul > li')).toHaveText('Ponto')
  await typingSettings(page)
  await option('romanOrderedList').check()
  await option('alphaOrderedList').check()
  await option('orderedList').uncheck()
  await settings.getByRole('button', { name: 'Salvar' }).click()
  await expect(settings).toHaveCount(0)
  await prefix('Outro', '13. ')
  await prefix('Alínea', 'a) ')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
    .toContain('13\\. Outro')
  await page.reload()
  await expect(editor.locator(':scope > p')).toHaveText(['IX. Romano', '- Hífen', 'a) Alfabético', '13. Outro'])
  await expect(editor.locator('ul > li')).toHaveText('Ponto')
  await expect(editor.locator('ol > li').filter({ hasText: 'Decimal' })).toHaveAttribute('data-list-marker', '13.')
  await expect(editor.locator('ol > li').filter({ hasText: 'Alínea' })).toHaveAttribute('data-list-marker', 'a)')
})

test('as conversões individuais mudam na página aberta e voltam na próxima sessão', async ({
  page, app, dataDir,
}) => {
  const id = await openBlankNote(page)
  const editor = content(page)
  await page.keyboard.type('## Resumo')
  await expect(editor.locator('h2')).toHaveText('Resumo')
  await page.keyboard.press('Enter')
  // End on plain text so Enter can't carry an active underline into the
  // paragraph that checks whether Markdown conversion is disabled.
  await page.keyboard.type('**forte** e ++simples++.')
  await expect(editor.locator('strong')).toHaveText('forte')
  await expect(editor.locator('p')).toHaveText('forte e simples.')
  await expect(editor.locator('u')).toHaveText('simples')

  const dialog = await typingSettings(page)
  const setting = (name: string) => dialog.getByRole('checkbox', { name, exact: true })
  await expect(setting('Converter Markdown durante a digitação')).toBeChecked()
  await expect(setting('Sublinhado')).toBeChecked()
  await setting('Negrito').uncheck()
  await setting('Sublinhado').uncheck()
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(dialog).toBeHidden()

  await nextParagraph(page)
  await page.keyboard.type('**literal** e ++sublinhado++ e *italico*')
  await expect(editor.locator('p').last()).toHaveText('**literal** e ++sublinhado++ e italico')
  await expect(editor.locator('p').last().locator('u')).toHaveCount(0)
  await expect(editor.locator('em')).toHaveText('italico')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async (pageId) =>
    (await window.desktop.readPage(pageId)).markdown, id)).toContain('sublinhado')

  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed
  const reopened = await launch(dataDir)
  try {
    const win = await reopened.firstWindow()
    const next = content(win)
    await expect(next.locator('u')).toHaveText('simples')
    await nextParagraph(win)
    await win.keyboard.type('**ainda literal** ++marcado++')
    await expect(next.locator('p').last()).toHaveText('**ainda literal** ++marcado++')
    await expect(next.locator('p').last().locator('u')).toHaveCount(0)
    await expect(next.locator('strong')).toHaveCount(1)
  } finally {
    await reopened.close()
  }
})

test('desligar a conversão preserva a sintaxe digitada e reativar recupera as escolhas por regra', async ({ page }) => {
  await openBlankNote(page)
  const editor = content(page)
  let dialog = await typingSettings(page)
  const master = () => dialog.getByRole('checkbox', { name: 'Converter Markdown durante a digitação' })
  const italic = () => dialog.getByRole('checkbox', { name: 'Itálico', exact: true })
  await italic().uncheck()
  await master().uncheck()
  await expect(italic()).toBeDisabled()
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await editor.click()
  await page.keyboard.type('# Titulo literal')
  await page.keyboard.press('Enter')
  await page.keyboard.type('- lista literal **forte**')
  await expect(editor.locator('p')).toHaveText(['# Titulo literal', '- lista literal **forte**'])
  await expect(editor.locator('h1, ul, strong')).toHaveCount(0)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+b')
  await page.keyboard.type('negrito manual')
  await page.keyboard.press('Control+b')
  await expect(editor.locator('strong')).toHaveText('negrito manual')

  dialog = await typingSettings(page)
  await expect(master()).not.toBeChecked()
  await master().check()
  await expect(italic()).not.toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: 'Lista com marcadores' })).toBeChecked()
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await nextParagraph(page)
  await page.keyboard.type('- *literal*')
  await expect(editor.locator('ul > li')).toHaveText('*literal*')
  await expect(editor.locator('em')).toHaveCount(0)
  await expect(editor.locator('p').first()).toHaveText('# Titulo literal')
})

test('delimitadores digitados respeitam os espaços de cada formatação ao salvar e reabrir', async ({ page }) => {
  const id = await openBlankNote(page)
  const editor = content(page)
  await page.keyboard.type('A:**  forte  **; * italico*; ~~riscado ~~; ++ linha ++; == grifo ==; ` soma `')
  await expect.poll(() => exactText(editor.locator('code'))).toEqual(['soma'])
  await page.keyboard.press('Control+z')
  await expect(editor.locator('code')).toHaveCount(0)
  await expect.poll(async () => (await exactText(editor.locator('p')))[0]).toContain('; ` soma `')
  await page.keyboard.press('Control+y')
  await expect.poll(() => exactText(editor.locator('code'))).toEqual(['soma'])
  await page.keyboard.type('; fim')
  const expectMarks = async () => {
    await expect.poll(() => exactText(editor.locator('p'))).toEqual([
      'A:  forte  ;  italico; riscado ;  linha ;  grifo ;  soma ; fim',
    ])
    for (const [tag, text] of [
      ['strong', 'forte'], ['em', 'italico'], ['s', 'riscado'],
      ['u', 'linha'], ['mark', ' grifo '], ['code', 'soma'],
    ]) {
      await expect.poll(() => exactText(editor.locator(tag))).toEqual([text])
    }
  }
  await expectMarks()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).toContain('fim')
  await page.reload()
  await expectMarks()
})

test('as opções de espaços são independentes e os botões formatam os espaços selecionados', async ({ page }) => {
  const id = await openBlankNote(page)
  const editor = content(page)
  const settings = await typingSettings(page)
  const boldEdges = settings.getByRole('checkbox', { name: 'Ignorar espaços nas bordas em negrito', exact: true })
  const highlightEdges = settings.getByRole('checkbox', { name: 'Ignorar espaços nas bordas em marca-texto', exact: true })
  await expect(boldEdges).toBeChecked()
  await expect(highlightEdges).not.toBeChecked()
  await boldEdges.uncheck()
  await highlightEdges.check()
  await settings.getByRole('button', { name: 'Salvar' }).click()
  await editor.click()
  await page.keyboard.type('Inicio ** forte ** e == grifo == fim')
  await expect.poll(() => exactText(editor.locator('strong'))).toEqual([' forte '])
  await expect.poll(() => exactText(editor.locator('mark'))).toEqual(['grifo'])

  await page.keyboard.press('Enter')
  await page.keyboard.type('x manual y')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  for (const _ of ' manual ') await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(' manual ')
  await page.getByRole('button', { name: 'Aplicar marca-texto' }).click()
  await expect.poll(() => exactText(editor.locator('mark'))).toEqual(['grifo', ' manual '])
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).toContain('manual')
  await page.reload()
  await expect.poll(() => exactText(editor.locator('strong'))).toEqual([' forte '])
  await expect.poll(() => exactText(editor.locator('mark'))).toEqual(['grifo', ' manual '])
  await typingSettings(page)
  await expect(boldEdges).not.toBeChecked()
  await expect(highlightEdges).toBeChecked()
})

test('asterisco e espaço admitem itálico no início da linha e lista quando o item continua', async ({ page }) => {
  await openBlankNote(page)
  const editor = content(page)
  for (const closing of [' *', '*']) {
    await page.keyboard.type('* ')
    await expect(editor.locator('ul > li')).toHaveCount(1)
    await page.keyboard.type('palavra' + closing)
    await expect(editor.locator('ul')).toHaveCount(0)
    const line = editor.locator(':scope > p').last()
    await expect.poll(() => exactText(line)).toEqual([' palavra' + (closing === ' *' ? ' ' : '')])
    await expect.poll(() => exactText(line.locator('em'))).toEqual(['palavra'])
    await page.keyboard.press('Control+z')
    await expect.poll(() => exactText(editor.locator('ul > li'))).toEqual(['palavra' + closing])
    await page.keyboard.press('Control+y')
    await expect.poll(() => exactText(line.locator('em'))).toEqual(['palavra'])
    await page.keyboard.press('Enter')
  }
  await page.keyboard.type('* primeiro item')
  await page.keyboard.press('Enter')
  await page.keyboard.type('segundo item')
  await expect(editor.locator('ul > li')).toHaveText(['primeiro item', 'segundo item'])
})
