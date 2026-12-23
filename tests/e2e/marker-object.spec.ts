import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function open(page: Page, markup: string) {
  await page.evaluate(async html => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    if (html.includes('FIGURA')) {
      const canvas = document.createElement('canvas')
      canvas.width = 320
      canvas.height = 160
      canvas.getContext('2d')!.fillRect(0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!)))
      const { src } = await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()) })
      html = html.replace('FIGURA', '<img src="' + src + '" alt="Mapa">')
    }
    await api.setPreferences({ enableMath: true })
    await api.savePage(id, html, (await api.readPage(id)).revision)
  }, markup)
  await page.reload()
  const item = page.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('li[data-list-marker]').first()
  await expect(item).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  return item
}

// A marker is painted by the li. Measure the pseudo-element in viewport
// coordinates so the same point also exercises the actual mouse hit area.
function marker(item: Locator, pseudo = '::before') {
  return item.evaluate((node, pseudo) => {
    const label = getComputedStyle(node, pseudo)
    const zoom = (node as HTMLElement).currentCSSZoom || 1
    const box = node.getBoundingClientRect()
    const top = parseFloat(label.top) || 0
    return {
      x: box.left + (parseFloat(label.left) + parseFloat(label.width) / 2) * zoom,
      y: box.top + (top + parseFloat(label.height) / 2) * zoom,
      top: top * zoom,
    }
  }, pseudo)
}

async function centered(item: Locator, object: Locator) {
  await expect(object).toBeVisible()
  await expect.poll(async () => {
    const box = (await object.boundingBox())!
    return Math.abs((await marker(item)).y - box.y - box.height / 2)
  }).toBeLessThan(1.5)
}

test('o número acompanha a imagem redimensionada e o clique alcança o marcador com zoom', async ({ page }) => {
  const item = await open(page, '<ol start="7"><li><p>FIGURA</p></li></ol>')
  const image = item.getByAltText('Mapa')
  await expect(item).toHaveAttribute('data-list-marker', '7.')
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(320)
  await centered(item, image)
  await image.click()
  const slider = page.getByRole('slider', { name: 'Largura da imagem', exact: true })
  await slider.hover()
  const grip = (await slider.boundingBox())!
  const before = (await image.boundingBox())!.height
  await page.mouse.down()
  await page.mouse.move(grip.x + grip.width / 2 - 100, grip.y + grip.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await image.boundingBox())!.height).toBeLessThan(before - 30)
  await centered(item, image)
  await page.keyboard.press('Control+=')
  await expect(page.getByRole('button', { name: /^Zoom da nota/ })).toHaveText('110%')
  await centered(item, image)
  const point = await marker(item)
  await page.mouse.click(point.x, point.y)
  await expect(item.locator(':scope > .marker-line-picked')).toHaveCount(1)
  await centered(item, image)
  await expect.poll(async () => Math.abs((await marker(item, '::after')).y - point.y)).toBeLessThan(1.5)
})

test('o bullet acompanha a altura da fórmula de bloco depois de renderizar e reabrir', async ({ page }) => {
  const tex = '\\frac{a}{\\frac{b}{c}}'
  const math = '<div data-notarium-math="block" data-tex="' + tex + '">' + tex + '</div>'
  const item = await open(page, '<ul><li><p></p>' + math + '</li></ul>')
  const formula = item.locator('.math-block')
  await expect(formula.locator('.katex')).toBeVisible()
  await centered(item, formula)
  await page.reload()
  await expect(formula.locator('.katex')).toBeVisible()
  await centered(item, formula)
})

test('o cartão determina o centro sem incluir o subitem e digitar na primeira linha devolve o número ao topo', async ({ page }) => {
  await page.route('https://i.ytimg.com/**', route => route.abort('internetdisconnected'))
  const card = '<figure data-video-id="dQw4w9WgXcQ"><a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">' +
    '<img src="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" alt="Aula" width="280"></a></figure>'
  const item = await open(page, '<ol><li><p></p>' + card + '<ul><li><p>Filho</p></li></ul></li></ol>')
  const video = item.locator('figure.youtube-card')
  await expect(item.getByText('Filho')).toBeVisible()
  await centered(item, video)
  await page.getByRole('textbox', { name: 'Conteúdo da nota' }).focus()
  await item.locator(':scope > [data-media-head]').evaluate(el => getSelection()!.collapse(el, 0))
  await page.keyboard.type('Aula')
  await expect(item.locator(':scope > p')).toHaveText('Aula')
  await expect.poll(async () => Math.abs((await marker(item)).top)).toBeLessThan(1.5)
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('Backspace')
  await centered(item, video)
})

test('imagem junto de texto e tabela alta mantêm o marcador na primeira linha', async ({ page }) => {
  const table = '<table>' + '<tr><td>Exemplo</td></tr>'.repeat(5) + '</table>'
  const item = await open(page, '<ul><li><p>Mapa FIGURA</p></li><li><p></p>' + table + '</li></ul>')
  const next = page.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('li[data-list-marker]').nth(1)
  await expect.poll(() => item.getByAltText('Mapa').evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(320)
  await expect(next.locator('tr')).toHaveCount(5)
  expect((await next.locator('table').boundingBox())!.height).toBeGreaterThan(80)
  expect(Math.abs((await marker(next)).top)).toBeLessThan(1.5)
  // The image raises the line height. The text may be near its lower edge.
  const textMiddle = () => item.locator('p').evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el.firstChild!)
    const first = range.getClientRects()[0]
    return first.top + first.height / 2
  })
  expect(Math.abs((await marker(item)).y - await textMiddle())).toBeLessThan(1.5)
  await page.getByRole('textbox', { name: 'Conteúdo da nota' }).focus()
  await item.locator('p').evaluate(el => getSelection()!.collapse(el.firstChild, 0))
  await page.keyboard.insertText('Legenda da imagem '.repeat(8))
  await expect(item.locator('p')).toContainText('Legenda da imagem')
  expect(Math.abs((await marker(item)).y - await textMiddle())).toBeLessThan(1.5)
})

test('título com imagem, caixa e filho mantém o número alinhado ao arrastar até a margem', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({ taskCheckboxPosition: 'before', taskMarkerReplacement: 'none' }))
  const item = await open(page, '<ol start="19"><li data-task-checked="true"><h1>Mapa FIGURA</h1>' +
    '<ul><li><p>Filho</p></li></ul></li></ol>\n\nFim')
  await expect.poll(() => item.getByAltText('Mapa').evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(320)
  const point = await marker(item)
  const text = await item.locator('h1').evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el.firstChild!)
    const rect = range.getBoundingClientRect()
    return rect.top + rect.height / 2
  })
  expect(Math.abs(point.y - text)).toBeLessThan(1.5)
  for (const control of ['.list-task-checkbox', '.heading-fold-toggle']) {
    const box = (await item.locator(control).boundingBox())!
    expect(Math.abs(box.y + box.height / 2 - point.y), control).toBeLessThan(1.5)
  }
  const end = (await page.getByText('Fim', { exact: true }).boundingBox())!
  await page.mouse.move(end.x + 8, end.y + end.height / 2)
  await page.mouse.down()
  await page.mouse.move(point.x, point.y, { steps: 12 })
  await page.mouse.up()
  await expect(item).toHaveClass(/text-marker-selected/)
  expect(Math.abs((await marker(item, '::after')).y - point.y)).toBeLessThan(1.5)
})
