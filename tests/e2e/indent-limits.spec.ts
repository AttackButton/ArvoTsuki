import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const content = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const overflow = (element: Locator) => element.evaluate(el => el.scrollWidth - el.clientWidth)

async function openNote(page: Page, markdown: string, width = 320) {
  await page.setViewportSize({ width: 1440, height: 900 })
  const id = await page.evaluate(async ({ markdown, width }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    await api.setPreferences({ pageWidth: width })
    return id
  }, { markdown, width })
  await page.reload()
  await expect(content(page)).toBeVisible()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  return id
}

function textLayout(line: Locator) {
  return line.evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const style = getComputedStyle(el)
    const canvas = document.createElement('canvas').getContext('2d')!
    canvas.font = style.fontSize + ' ' + style.fontFamily
    const rects = [...range.getClientRects()]
    return {
      rows: rects.length,
      longestInDigits: Math.max(...rects.map(rect => rect.width)) / canvas.measureText('0').width,
    }
  })
}

test('Tab preserva uma coluna de leitura e a barra horizontal desaparece ao caber novamente', async ({ page }) => {
  const unbroken = 'semEspaço'.repeat(28)
  const repeated = '0123456789'.repeat(12)
  const id = await openNote(page, unbroken + '\n\n- ' + repeated)
  const editor = content(page)
  const ordinary = editor.locator(':scope > p')
  const item = editor.locator('li')
  const text = item.locator('p')
  const shallow = await textLayout(ordinary)
  expect(shallow.rows).toBeGreaterThan(1)
  expect(await overflow(editor)).toBeLessThanOrEqual(1)
  const pageName = page.locator('.page-name')
  const headerX = (await pageName.boundingBox())!.x

  await text.click()
  await page.keyboard.press('Home')
  for (let i = 0; i < 18; i++) await page.keyboard.press('Tab')
  await expect(item).toHaveAttribute('data-item-indent', '15')
  await expect(page.getByRole('status').filter({ hasText: 'Limite de 16 níveis de recuo atingido.' })).toBeVisible()
  expect(await overflow(editor)).toBeGreaterThan(50)
  expect(await overflow(page.locator('.paper-scroll'))).toBeLessThanOrEqual(1)
  const deep = await textLayout(text)
  expect(deep.longestInDigits).toBeGreaterThan(22)
  expect(deep.rows).toBeGreaterThan(1)
  expect(await textLayout(ordinary)).toEqual(shallow)
  const caretInView = () => editor.evaluate(el => {
    const range = getSelection()?.getRangeAt(0)
    if (!range || !range.collapsed || !el.contains(range.startContainer)) return false
    const caret = range.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    return caret.left >= box.left - 1 && caret.right <= box.right + 1
  })
  await expect.poll(caretInView).toBe(true)
  expect(await editor.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
  expect((await pageName.boundingBox())!.x).toBe(headerX)

  await page.keyboard.press('Control+s')
  const snapshot = await page.evaluate(id => window.desktop.readPage(id), id)
  await page.getByRole('button', { name: 'Largura do texto', exact: true }).click()
  await page.getByRole('slider', { name: 'Largura do texto' }).press('End')
  await page.keyboard.press('Escape')
  await expect.poll(() => overflow(editor)).toBeLessThanOrEqual(1)
  const widthButton = page.getByRole('button', { name: 'Largura do texto', exact: true })
  await widthButton.click()
  await page.getByRole('slider', { name: 'Largura do texto' }).press('Home')
  await page.keyboard.press('Escape')
  await expect.poll(() => overflow(editor)).toBeGreaterThan(50)
  await page.reload()
  await expect(item).toHaveAttribute('data-item-indent', '15')
  await editor.press('Control+=')
  await expect(page.getByRole('button', { name: /^Zoom da nota/ })).toHaveText('110%')
  await expect.poll(() => overflow(editor)).toBeGreaterThan(50)
  await page.emulateMedia({ media: 'print' })
  await expect(editor).toHaveCSS('overflow-x', 'visible')
  await page.emulateMedia({ media: 'screen' })
  expect(await page.evaluate(id => window.desktop.readPage(id), id)).toEqual(snapshot)
  await text.click()
  for (let i = 0; i < 15; i++) await page.keyboard.press('Shift+Tab')
  await expect.poll(() => overflow(editor)).toBeLessThanOrEqual(1)
  expect(await editor.evaluate(el => el.scrollLeft)).toBe(0)
})

test('o filho mais profundo limita o ramo inteiro sem impedir o recuo independente da linha', async ({ page }) => {
  await openNote(page, '<ul><li data-item-indent="13"><p>Pai</p><ol><li><p>Filho</p></li></ol></li></ul>', 1000)
  const editor = content(page)
  const owner = editor.locator(':scope > ul > li')
  const inside = editor.locator('ol > li > p')
  const textX = () => inside.evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return range.getBoundingClientRect().left
  })
  await owner.locator(':scope > p').click()
  await page.keyboard.press('Tab')
  await expect(owner).toHaveAttribute('data-item-indent', '14')
  const limitX = await textX()
  await page.keyboard.press('Alt+ArrowRight')
  await expect(owner).toHaveAttribute('data-item-indent', '14')
  expect(await textX()).toBe(limitX)
  await page.keyboard.press('Control+z')
  await expect(owner).toHaveAttribute('data-item-indent', '13')
  await page.keyboard.press('Control+y')
  await expect(owner).toHaveAttribute('data-item-indent', '14')
  await page.getByRole('checkbox', { name: 'Incluir subitens', exact: true }).uncheck()
  await page.getByRole('button', { name: /^Aumentar recuo/ }).click()
  await expect(owner).toHaveAttribute('data-line-indent', '1')
  expect(await textX()).toBe(limitX)
})

test('notas antigas acima do limite e linhas literais compridas continuam acessíveis', async ({ page }) => {
  const code = 'tabela[' + 'a'.repeat(400) + ']'
  const source = '<p data-indent="25">Linha antiga</p>\n\n```texto\n' + code + '\n```\n'
  const id = await openNote(page, source)
  const editor = content(page)
  const line = editor.getByText('Linha antiga', { exact: true })
  const pre = editor.locator('pre')
  await expect(line).toHaveAttribute('data-indent', '25')
  await expect(pre.locator('code')).toHaveText(code)
  expect(await overflow(pre)).toBeGreaterThan(100)
  expect((await page.evaluate(id => window.desktop.readPage(id), id)).markdown).toBe(source)
  await line.click()
  await page.keyboard.press('Tab')
  await expect(line).toHaveAttribute('data-indent', '25')
  await page.keyboard.press('Shift+Tab')
  await expect(line).toHaveAttribute('data-indent', '24')
  for (let i = 0; i < 24; i++) await page.keyboard.press('Shift+Tab')
  await expect.poll(() => overflow(editor)).toBeLessThanOrEqual(1)
  expect(await overflow(pre)).toBeGreaterThan(100)
})

test('a barra horizontal pode ser usada com o mouse durante a leitura de uma nota longa', async ({ page }) => {
  const longNote = ['<p data-indent="14">Primeira linha bastante recuada</p>',
    ...Array.from({ length: 100 }, (_, i) => 'Parágrafo ' + i)].join('\n\n')
  await openNote(page, longNote)
  const editor = content(page)
  const bar = page.getByRole('region', { name: 'Rolagem horizontal da nota' })
  const article = page.locator('.paper-scroll')
  const editorX = () => editor.evaluate(el => el.scrollLeft)
  await expect(bar).toBeInViewport()
  await expect(editor).toHaveCSS('scrollbar-width', 'none')
  const thumb = await bar.boundingBox()
  const trackY = thumb!.y + thumb!.height - 3
  await page.mouse.move(thumb!.x + 36, trackY)
  await page.mouse.down()
  await page.mouse.move(thumb!.x + 124, trackY, { steps: 8 })
  await page.mouse.up()
  await expect.poll(editorX).toBeGreaterThan(50)
  expect(await article.evaluate(el => el.scrollTop)).toBe(0)
  await article.evaluate(el => { el.scrollTop = el.scrollHeight / 2 })
  await expect(bar).toBeInViewport()
  expect((await bar.boundingBox())!.y).toBeCloseTo(thumb!.y, 0)
  await editor.evaluate(el => { el.scrollLeft = 0 })
  await expect.poll(() => bar.evaluate(el => el.scrollLeft)).toBe(0)
  await article.evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect(bar).toBeInViewport()
  const end = (await editor.boundingBox())!
  const bottomBar = (await bar.boundingBox())!
  expect(Math.abs(bottomBar.y + bottomBar.height - end.y - end.height)).toBeLessThan(2)
  await page.emulateMedia({ media: 'print' })
  await expect(bar).not.toBeVisible()
  await page.emulateMedia({ media: 'screen' })
  await editor.getByText('Primeira linha bastante recuada').click()
  for (let i = 0; i < 14; i++) await page.keyboard.press('Shift+Tab')
  await expect(bar).not.toBeVisible()
  await expect.poll(() => overflow(editor)).toBeLessThanOrEqual(1)
})
