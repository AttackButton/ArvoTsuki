import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openNote(page: Page, markdown: string) {
  await page.evaluate(async source => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, source, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toBeVisible()
  const menu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  return {
    editor,
    menu,
    copy: menu.getByRole('button', { name: 'Copiar', exact: true }),
    paste: menu.getByRole('button', { name: 'Colar', exact: true }),
    options: menu.getByRole('button', { name: 'Opções de colagem', exact: true }),
  }
}

async function expectClipboardGroup(copy: Locator) {
  // No separator or alternative copy command may split the three actions.
  await expect(copy.locator('xpath=following-sibling::*[1]')).toHaveAccessibleName('Colar')
  await expect(copy.locator('xpath=following-sibling::*[2]')).toHaveAccessibleName('Opções de colagem')
}

async function textPoint(line: Locator, offset: number) {
  await line.scrollIntoViewIfNeeded()
  return line.evaluate((element, at) => {
    const range = document.createRange()
    range.setStart(element.firstChild!, at)
    range.setEnd(element.firstChild!, at + 1)
    const rect = range.getBoundingClientRect()
    return { x: rect.left + 1, y: rect.top + rect.height / 2 }
  }, offset)
}

async function importFigure(page: Page) {
  return page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 16
    canvas.height = 8
    canvas.getContext('2d')!.fillRect(0, 0, 8, 8)
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!)))
    return (await window.desktop.importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()), name: 'Figura.png' })).src
  })
}

test('o menu da nota mantém Copiar, Colar e Opções de colagem juntos mesmo com Copiar com recuo', async ({ page, app }) => {
  const { editor, menu, copy, paste, options } = await openNote(page, '<p data-indent="2">Antes palavra depois</p>')
  await app.evaluate(({ clipboard }) => clipboard.writeText('trecho'))
  const line = editor.locator('p')
  await line.click()
  await line.evaluate(async paragraph => {
    const text = paragraph.firstChild!
    getSelection()!.setBaseAndExtent(text, 6, text, 13)
    await new Promise(requestAnimationFrame)
  })
  const point = await textPoint(line, 8)
  await page.mouse.click(point.x, point.y, { button: 'right' })
  await expect(menu.getByRole('button', { name: 'Copiar com recuo', exact: true })).toBeEnabled()
  await expectClipboardGroup(copy)
  await expect(paste).toBeEnabled()
  await copy.press('Tab')
  await expect(paste).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(options).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name: 'Colar como copiado', exact: true }).click()
  await expect(line).toHaveText('Antes trecho depois')
})

test('em somente leitura o menu copia a linha ou célula clicada sem oferecer colagem', async ({ page, app }) => {
  const { editor, menu, copy, paste, options } = await openNote(page,
    'Linha protegida\n\n<table><tr><td>História</td><td>Sexta</td></tr></table>')
  await app.evaluate(({ clipboard }) => clipboard.writeText('Outro texto'))
  await editor.getByText('História', { exact: true }).click()
  await page.getByRole('button', { name: 'Modo somente leitura', exact: true }).click()
  await expect(editor).toHaveAttribute('aria-readonly', 'true')
  await editor.getByText('Linha protegida', { exact: true }).click({ button: 'right' })
  const unmarked = menu.getByRole('button', { name: 'Copiar conteúdo sem marcadores', exact: true })
  await expect(unmarked).toHaveCount(0)
  await expect(copy).toBeEnabled()
  await expect(paste).toHaveCount(0)
  await expect(options).toHaveCount(0)
  await copy.click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Linha protegida')
  await editor.getByText('Sexta', { exact: true }).click({ button: 'right' })
  await expect(unmarked).toBeEnabled()
  await expect(paste).toHaveCount(0)
  await expect(options).toHaveCount(0)
  await copy.click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Sexta')
  await expect(editor.locator('p')).toHaveText(['Linha protegida', 'História', 'Sexta'])
})

test('sem seleção, Copiar pela linha clicada inclui seu número e imagem e Colar respeita o destino', async ({ page, app }) => {
  const src = await importFigure(page)
  const { editor, copy, paste } = await openNote(page,
    '<ol start="7"><li data-marker-style="upper-roman"><p><strong>Legenda</strong> <img src="' + src + '" alt="Figura"> final</p>' +
    '<ul><li><p>Subitem</p></li></ul></li></ol>\n\n<p data-indent="3"></p>\n\nFim')
  await app.evaluate(({ clipboard }) => clipboard.clear())
  await editor.getByText('Fim', { exact: true }).click()
  await editor.getByText('Legenda', { exact: true }).click({ button: 'right' })
  await expect(copy).toBeEnabled()
  await expect(paste).toBeDisabled()
  await expectClipboardGroup(copy)
  await expect(copy.locator('svg')).toBeVisible()
  await expect(paste.locator('svg')).toBeVisible()
  await copy.click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.has('text/html'))).toBe(true)
  await editor.locator('p[data-indent="3"]').click({ button: 'right' })
  await expect(paste).toBeEnabled()
  await paste.click()
  const items = editor.locator('li[data-list-marker="VII."]')
  await expect(items).toHaveCount(2)
  await expect(items.last().locator('strong')).toHaveText('Legenda')
  await expect(items.last().getByRole('img', { name: 'Figura' })).toHaveAttribute('src',
    (await items.first().getByRole('img', { name: 'Figura' }).getAttribute('src'))!)
  await expect(items.last().locator(':scope > p')).toHaveText('Legenda final')
  await expect(editor.getByText('Subitem', { exact: true })).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(items).toHaveCount(1)
})

test('Copiar uma imagem selecionada pelo rodapé grava seus pixels e cola somente a imagem', async ({ page, app }) => {
  const src = await importFigure(page)
  const { editor, menu, copy, paste } = await openNote(page,
    '<p>Antes <img src="' + src + '" alt="Figura" width="32"> depois</p>\n\nABCD')
  await app.evaluate(({ clipboard }) => clipboard.clear())
  const images = editor.getByRole('img', { name: 'Figura' })
  const imageURL = (await images.getAttribute('src'))!
  await images.click()
  await images.click({ button: 'right' })
  await expect(menu.getByRole('button', { name: 'Copiar imagem', exact: true })).toBeEnabled()
  await expect(menu.getByRole('button', { name: 'Copiar arquivo de imagem', exact: true })).toBeEnabled()
  await expectClipboardGroup(copy)
  await copy.click()
  await expect.poll(() => app.evaluate(async ({ clipboard, nativeImage }) => {
    const item = (await clipboard.read()).find(item => item.types.includes('image/png'))
    if (!item) return null
    const blob = await item.getType('image/png')
    if (!(blob instanceof Blob)) return null
    const bitmap = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()))
    const pixels = bitmap.toBitmap()
    return { ...bitmap.getSize(), leftAlpha: pixels[3], rightAlpha: pixels[15 * 4 + 3],
      html: await (await item.getType('text/html')).text(), text: await clipboard.readText() }
  })).toEqual({ width: 16, height: 8, leftAlpha: 255, rightAlpha: 0, html: expect.stringContaining(imageURL), text: 'Figura' })
  const point = await textPoint(editor.getByText('ABCD', { exact: true }), 2)
  await page.mouse.click(point.x, point.y, { button: 'right' })
  await paste.click()
  await expect(images).toHaveCount(2)
  await expect(images.last()).toHaveAttribute('src', imageURL)
  await expect(images.last()).toHaveAttribute('width', '32')
  await expect(editor.locator('p')).toHaveText(['Antes depois', 'ABCD'])
  expect(await images.last().evaluate(image => {
    const paragraph = image.closest('p')!
    const before = document.createRange()
    before.selectNodeContents(paragraph)
    before.setEndBefore(image)
    const after = document.createRange()
    after.selectNodeContents(paragraph)
    after.setStartAfter(image)
    return [before.toString(), after.toString()]
  })).toEqual(['AB', 'CD'])
})

test('Copiar conserva a seleção parcial e Colar insere no ponto do clique direito', async ({ page, app }) => {
  const { editor, copy, paste } = await openNote(page, 'Uma palavra inteira\n\nABCD')
  const source = editor.getByText('Uma palavra inteira', { exact: true })
  await source.click()
  await source.evaluate(async paragraph => {
    const text = paragraph.firstChild!
    getSelection()!.setBaseAndExtent(text, 4, text, 11)
    await new Promise(requestAnimationFrame)
  })
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('palavra')
  const destination = editor.getByText('ABCD', { exact: true })
  const outside = await textPoint(destination, 0)
  await page.mouse.click(outside.x, outside.y, { button: 'right' })
  await copy.click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('palavra')
  await source.click()
  const point = await textPoint(destination, 2)
  await page.mouse.click(point.x, point.y, { button: 'right' })
  await paste.click()
  await expect(editor.locator('p')).toHaveText(['Uma palavra inteira', 'ABpalavraCD'])
})

test('Colar texto vindo de outro aplicativo substitui a seleção sob o clique direito', async ({ page, app }) => {
  const { editor, paste } = await openNote(page, 'Colar aqui agora')
  const line = editor.getByText('Colar aqui agora', { exact: true })
  await app.evaluate(({ clipboard }) => clipboard.writeText('  no meio  '))
  await line.click()
  await line.evaluate(async element => {
    const text = element.firstChild!
    getSelection()!.setBaseAndExtent(text, 6, text, 10)
    await new Promise(requestAnimationFrame)
  })
  const selected = await textPoint(line, 8)
  await page.mouse.click(selected.x, selected.y, { button: 'right' })
  await expect(paste).toBeEnabled()
  await paste.click()
  await expect.poll(async () => (await editor.locator('p').textContent())?.replaceAll('\u00a0', ' '))
    .toBe('Colar   no meio   agora')
})

test('Copiar marcadores separados cola somente as linhas escolhidas, consecutivas, com seus recuos', async ({ page, app }) => {
  const { editor, copy, paste } = await openNote(page,
    '<ol start="8"><li data-marker-style="upper-roman"><p>Primeira</p></li></ol>\n\nIntervalo\n\n' +
    '<ul><li data-item-indent="2" data-marker-style="square"><p>Terceira</p></li></ul>\n\n<p data-indent="4"></p>\n\nFim')
  const line = (name: string) => editor.getByText(name, { exact: true })
  async function marker(name: string) {
    const item = line(name).locator('..')
    await item.scrollIntoViewIfNeeded()
    const rect = (await item.boundingBox())!
    await page.mouse.click(rect.x - 12, rect.y + 9)
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const original = (await textPoint(line('Terceira'), 0)).x - (await textPoint(line('Primeira'), 0)).x
  expect(original).toBeGreaterThan(0)
  await marker('Terceira')
  await page.keyboard.down('Control')
  try { await marker('Primeira') } finally { await page.keyboard.up('Control') }
  await expect(editor.locator('.marker-line-picked')).toHaveText(['Primeira', 'Terceira'])
  await line('Primeira').click({ button: 'right' })
  await copy.click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toMatch(/^VIII\. Primeira\r?\n +▪ Terceira$/)
  await line('Fim').click()
  const blank = editor.locator('p[data-indent="4"]')
  const sourceX = (await textPoint(line('Primeira'), 0)).x - 1
  await blank.click({ button: 'right' })
  await paste.click()
  await expect(editor.locator('p')).toHaveText(['Primeira', 'Intervalo', 'Terceira', 'Primeira', 'Terceira', 'Fim'])
  const first = line('Primeira').last()
  const third = line('Terceira').last()
  await expect(first.locator('..')).toHaveAttribute('data-list-marker', 'VIII.')
  await expect(third.locator('..')).toHaveAttribute('data-list-marker', '▪')
  const firstX = (await textPoint(first, 0)).x - 1
  const thirdX = (await textPoint(third, 0)).x - 1
  const step = await editor.evaluate(root => parseFloat(getComputedStyle(root).getPropertyValue('--folio-line-step')))
  expect(Math.abs(firstX - sourceX - 4 * step)).toBeLessThan(1)
  expect(Math.abs(thirdX - firstX - original)).toBeLessThan(1)
})

test('Copiar pelo cartão de PDF e Colar conservam o anexo como documento da nota', async ({ page, app }) => {
  const url = 'https://example.org/roteiro.pdf'
  const { editor, copy, paste } = await openNote(page,
    '<figure data-notarium="document"><a href="' + url + '">Roteiro.pdf</a></figure>\n\n<p></p>\n\nFim')
  await app.evaluate(({ clipboard }) => clipboard.clear())
  const cards = editor.locator('figure.document-file')
  await editor.getByText('Fim', { exact: true }).click()
  await cards.locator('figcaption strong').click({ button: 'right' })
  await expectClipboardGroup(copy)
  await copy.click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.has('text/html'))).toBe(true)
  await editor.locator(':scope > p').first().click({ button: 'right' })
  await paste.click()
  await expect(cards.locator('figcaption strong')).toHaveText(['Roteiro.pdf', 'Roteiro.pdf'])
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(cards.getByRole('button', { name: /Abrir PDF na nota/ })).toHaveCount(2)
})

for (const method of ['Ctrl+V', 'menu', 'adaptar', 'original']) test('Colar via ' + method + ' respeita a escolha de recuo logo após Enter', async ({ page, app }) => {
  const { editor, paste } = await openNote(page,
    '6. Origem\n7. Seguinte\n\nSeparador\n\n1. Pai\n   - Destino\n\nFim')
  await editor.getByText('Origem', { exact: true }).click()
  await editor.evaluate(async root => {
    const [first, second] = root.querySelectorAll('li > p')
    getSelection()!.setBaseAndExtent(first.firstChild!, 0, second.firstChild!, second.textContent.length)
    await new Promise(requestAnimationFrame)
  })
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain('Seguinte')
  await editor.getByText('Destino', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  const preview = editor.locator('[data-pending-marker]')
  await expect(preview).toBeVisible()
  const previewX = await preview.evaluate(p => p.getBoundingClientRect().left + parseFloat(getComputedStyle(p).paddingInlineStart))
  if (method === 'adaptar' || method === 'original') {
    await preview.click({ button: 'right' })
    await page.getByRole('button', { name: 'Opções de colagem' }).click()
    await page.getByRole('button', { name: method === 'original' ? 'Colar como copiado' : 'Adaptar ao recuo do cursor' }).click()
  } else if (method === 'menu') {
    await preview.click({ button: 'right' })
    await paste.click()
  } else {
    await page.keyboard.press('Control+v')
  }
  await expect(editor.locator('p')).toHaveText(['Origem', 'Seguinte', 'Separador', 'Pai', 'Destino', 'Origem', 'Seguinte', 'Fim'])
  const automatic = method === 'Ctrl+V' || method === 'menu'
  for (const [label, marker] of [['Origem', automatic ? 'f.' : '6.'], ['Seguinte', automatic ? 'g.' : '7.']]) {
    const line = editor.getByText(label, { exact: true }).last()
    await expect(line.locator('..')).toHaveAttribute('data-list-marker', marker)
    const sourceX = (await textPoint(editor.getByText(label, { exact: true }).first(), 0)).x - 1
    const expectedX = method === 'original' ? sourceX : previewX
    expect(Math.abs((await textPoint(line, 0)).x - 1 - expectedX)).toBeLessThan(1)
  }
})
