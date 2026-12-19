import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow } from './tree'

const zoomButton = (page: Page) => page.getByRole('button', { name: /^Zoom da nota/ })
const editorOf = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const activeSnapshot = (page: Page) => page.evaluate(async () => {
  const api = window.desktop
  return api.readPage((await api.preferences()).lastPageId!)
})

async function textWidth(element: Locator) {
  return element.evaluate(el => {
    const range = document.createRange()
    // Measure the lettering independently of the heading's on-screen fold button.
    range.selectNodeContents(document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!)
    return range.getBoundingClientRect().width
  })
}

test('teclado e roda ampliam apenas a página e preservam a seleção, o Markdown e os tamanhos de impressão', async ({ page, app }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const original = await activeSnapshot(page)
  const editor = editorOf(page)
  const heading = editor.getByRole('heading', { name: 'Direitos fundamentais' })
  const title = page.locator('.page-name button')
  const zoom = zoomButton(page)
  await expect(zoom).toHaveText('100%')
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const before = { text: await textWidth(heading), title: await textWidth(title), tree: await treeRow(page, 'Artigo 5º').boundingBox() }
  await heading.click()
  await heading.evaluate(el => {
    const text = el.firstChild!
    getSelection()!.setBaseAndExtent(text, 0, text, 1)
  })
  const selection = () => page.evaluate(() => getSelection()?.toString())
  await expect.poll(selection).toBe('D')
  await page.keyboard.press('Control+=')
  await page.keyboard.press('Control+Shift+Equal')
  await expect(zoom).toHaveText('120%')
  expect(Math.abs(await textWidth(heading) - before.text * 1.2)).toBeLessThan(2)
  expect(Math.abs(await textWidth(title) - before.title * 1.2)).toBeLessThan(2)
  expect((await treeRow(page, 'Artigo 5º').boundingBox())?.width).toBe(before.tree?.width)
  expect(await selection()).toBe('D')
  await page.emulateMedia({ media: 'print' })
  expect(await textWidth(heading)).toBeCloseTo(before.text, 1)
  await expect(heading.locator('.heading-fold-toggle')).toBeHidden()
  await page.emulateMedia({ media: 'screen' })

  const box = (await heading.boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  const wheel = async (deltaY: number) => {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: box.x + 8, y: box.y + 8, deltaX: 0, deltaY, modifiers: 2 })
  }
  await wheel(-120)
  await expect(zoom).toHaveText('130%')
  await wheel(120)
  await expect(zoom).toHaveText('120%')
  await page.keyboard.press('Control+-')
  await expect(zoom).toHaveText('110%')
  await page.keyboard.press('Control+0')
  await expect(zoom).toHaveText('100%')
  expect(await selection()).toBe('D')
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())).toBe(1)
  expect(await activeSnapshot(page)).toEqual(original)
})

test('o zoom geral e a exceção de uma página persistem e o controle respeita os limites', async ({ page }) => {
  const original = await activeSnapshot(page)
  const zoom = zoomButton(page)
  const slider = page.getByRole('slider', { name: 'Zoom da nota', exact: true })
  const own = page.getByRole('checkbox', { name: 'Zoom só nesta nota' })
  await editorOf(page).press('Control+=')
  await expect(zoom).toHaveText('110%')
  await zoom.click()
  await expect(own).not.toBeChecked()
  await own.check()
  await slider.press('End')
  await expect(zoom).toHaveText('200%')
  await slider.press('Escape')
  await editorOf(page).press('Control+=')
  await expect(zoom).toHaveText('200%')
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(zoom).toHaveText('110%')
  await zoom.click()
  await expect(own).not.toBeChecked()
  await slider.press('Home')
  await slider.press('Escape')
  await editorOf(page).press('Control+-')
  await expect(zoom).toHaveText('50%')
  await page.reload()
  await expect(zoom).toHaveText('50%')
  await page.getByRole('tab', { name: 'Artigo 5º', exact: true }).click()
  await expect(zoom).toHaveText('200%')
  await zoom.click()
  await expect(own).toBeChecked()
  await page.getByRole('button', { name: 'Restaurar zoom da nota padrão' }).click()
  await expect(zoom).toHaveText('100%')
  await own.uncheck()
  await expect(zoom).toHaveText('50%')
  await expect.poll(() => page.evaluate(async () => (await window.desktop.preferences()).pageZoomOverrides)).toEqual({})
  expect(await activeSnapshot(page)).toEqual(original)
})

for (const [alignment, side, delta] of [
  ['left', 'direita', -120],
  ['center', 'direita', -60],
  ['right', 'esquerda', 120],
] as const) test('o arraste com zoom respeita a posição da nota (' + alignment + ')', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.evaluate(pageAlignment => window.desktop.setPreferences({ pageAlignment, pageWidth: 520, pageZoom: 150 }), alignment)
  await page.reload()
  await expect(zoomButton(page)).toHaveText('150%')
  const edge = page.getByRole('separator', { name: 'Largura do texto, borda ' + side })
  const paper = page.locator('.paper')
  const before = (await paper.boundingBox())!.width
  expect(before).toBeCloseTo(780, 0)
  const box = (await edge.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + 12)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + delta, box.y + 12, { steps: 4 })
  await page.mouse.up()
  await expect(edge).toHaveAttribute('aria-valuenow', '440')
  expect((await paper.boundingBox())!.width).toBeCloseTo(before - 120, 0)
  await page.setViewportSize({ width: 720, height: 680 })
  const overflow = await page.locator('.paper-scroll').evaluate(el => el.scrollWidth - el.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
})

test('Ctrl+roda mantém a passagem sob o ponteiro visível em notas longas', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 })
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const paragraphs = Array.from({ length: 140 }, (_, i) => 'Parágrafo ' + i + '. ' + 'Texto para leitura. '.repeat(8))
    await api.savePage(id, paragraphs.join('\n\n'), (await api.readPage(id)).revision)
  })
  await page.reload()
  const line = editorOf(page).locator('p').nth(90)
  await line.scrollIntoViewIfNeeded()
  const before = (await line.boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  for (const zoom of [110, 120, 130, 140, 150]) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel', x: before.x + 4, y: before.y + 12, deltaX: 0, deltaY: -120, modifiers: 2,
    })
    await expect(zoomButton(page)).toHaveText(zoom + '%')
  }
  expect(Math.abs((await line.boundingBox())!.y - before.y)).toBeLessThan(10)
})
