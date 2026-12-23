import type { Locator, Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function open(page: Page, markdown: string, fontSize = 12) {
  await page.evaluate(async ({ markdown, fontSize }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    await api.setPreferences({ fontSize })
  }, { markdown, fontSize })
  await page.reload()
  const body = editor(page)
  await expect(body.locator('li[data-list-marker]').first()).toBeVisible()
  return body
}

// Pseudo-elements have no DOM rect. Recreate each first line offscreen with
// its resolved font and line height. A zero-height inline box records the
// baseline, even when the marker and heading use different font metrics.
async function geometry(body: Locator) {
  return body.evaluate(async el => {
    await document.fonts.ready
    const context = document.createElement('canvas').getContext('2d')!
    const sample = document.createElement('div')
    sample.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;white-space:pre'
    const text = document.createTextNode('')
    const pin = document.createElement('span')
    pin.style.display = 'inline-block'
    sample.append(text, pin)
    document.body.append(sample)
    function metrics(style: CSSStyleDeclaration, label: string, zoom: number) {
      text.data = label
      Object.assign(sample.style, {
        zoom: String(zoom), fontFamily: style.fontFamily, fontWeight: style.fontWeight, fontSize: style.fontSize,
        fontVariantNumeric: style.fontVariantNumeric, lineHeight: style.lineHeight, letterSpacing: style.letterSpacing,
      })
      const origin = sample.getBoundingClientRect()
      const point = pin.getBoundingClientRect()
      const baseline = point.top - origin.top
      context.font = style.fontWeight + ' ' + parseFloat(style.fontSize) * zoom + 'px ' + style.fontFamily
      const ink = context.measureText(label)
      return { baseline, width: point.left - origin.left,
        middle: baseline + (ink.actualBoundingBoxDescent - ink.actualBoundingBoxAscent) / 2 }
    }
    try {
      return [...el.querySelectorAll<HTMLLIElement>('li[data-list-marker]')].map(item => {
        const head = item.firstElementChild!
        const style = getComputedStyle(head)
        const marker = getComputedStyle(item, '::before')
        const label = item.dataset.listMarker!
        const zoom = item.currentCSSZoom || 1
        const block = head.getBoundingClientRect()
        const box = item.getBoundingClientRect()
        const top = box.top + parseFloat(marker.top) * zoom
        const left = box.left + parseFloat(marker.left) * zoom
        const width = parseFloat(marker.width) * zoom
        const glyph = metrics(marker, label, zoom)
        const firstLine = metrics(style, 'H', zoom)
        const bullet = item.parentElement!.tagName === 'UL'
        const anchor = bullet ? 'middle' : 'baseline'
        return {
          label, tag: head.tagName, bullet, position: marker.position, zoom,
          heading: { size: parseFloat(style.fontSize), weight: style.fontWeight, family: style.fontFamily },
          marker: { size: parseFloat(marker.fontSize), weight: marker.fontWeight, family: marker.fontFamily },
          alignment: top + glyph[anchor] - block.top - firstLine[anchor],
          lines: block.height / (parseFloat(style.lineHeight) * zoom),
          column: block.left, gap: block.left - left - width, spare: width - glyph.width,
          inset: left - item.parentElement!.getBoundingClientRect().left,
        }
      })
    } finally { sample.remove() }
  })
}

function verify(rows: Awaited<ReturnType<typeof geometry>>) {
  for (const row of rows) {
    const where = row.tag + ' ' + row.label + ' (' + row.zoom + '×)'
    expect(row.position, where).toBe('absolute')
    expect(row.marker.size, where).toBeCloseTo(row.heading.size, 1)
    if (row.bullet) expect(row.marker.family, where).toContain('Folio Bullets')
    else if (row.tag !== 'P') {
      expect(row.marker.family, where).toBe(row.heading.family)
      expect(row.marker.weight, where).toBe(row.heading.weight)
    } else expect(row.marker.weight, where).toBe('600')
    expect(Math.abs(row.alignment), where).toBeLessThan(2)
    expect(row.gap, where).toBeGreaterThanOrEqual(-0.5)
    expect(row.spare, where).toBeGreaterThanOrEqual(-1)
    expect(row.inset, where).toBeGreaterThanOrEqual(-1)
  }
}

test('bullet, decimal, letra e romano acompanham H1 a H6 e voltam ao tamanho do parágrafo', async ({ page }) => {
  const body = await open(page, '- Horizonte\n\n<ol><li><p>Horta</p></li>' +
    '<li data-marker-style="lower-alpha"><p>História</p></li>' +
    '<li data-marker-style="upper-roman"><p>Harmonia</p></li></ol>')
  const initial = await geometry(body)
  expect(initial.map(row => row.label)).toEqual(['•', '1.', 'b.', 'III.'])
  verify(initial)
  for (const level of [1, 2, 3, 4, 5, 6, 0]) {
    await body.getByText('Horizonte', { exact: true }).click()
    await page.keyboard.press('Control+a')
    await page.getByRole('button', { name: 'Estilo do parágrafo' }).click()
    await page.getByRole('group', { name: 'Opções de formatação' })
      .getByRole('button', { name: level ? 'Título ' + level : 'Parágrafo', exact: true }).click()
    await expect(body.locator('li > ' + (level ? 'h' + level : 'p'))).toHaveCount(4)
    await page.keyboard.press('Escape')
    const rows = await geometry(body)
    expect(rows.map(row => row.label)).toEqual(initial.map(row => row.label))
    verify(rows)
    if (!level) expect(rows.map(row => row.marker)).toEqual(initial.map(row => row.marker))
  }
})

test('número largo alinha à primeira linha do título sem alterar a fonte do irmão ou dos filhos', async ({ page, app, dataDir }) => {
  await page.evaluate(() => window.desktop.setPreferences({ fontFamily: 'monospace', lineHeight: 1.9 }))
  const title = 'História e fundamentos do direito em uma exposição detalhada sobre os princípios, os objetivos e as aplicações'
  const body = await open(page, '<ol start="9999"><li><h1>' + title + '</h1>' +
    '<ul><li><p>Hipótese</p></li></ul></li><li><p>Conclusão</p></li></ol>', 15)
  const initial = await geometry(body)
  expect(initial.map(row => row.label)).toEqual(['9999.', '◦', '10000.'])
  function check(rows: typeof initial) {
    verify(rows)
    const [first, child, next] = rows
    expect(first.lines).toBeGreaterThan(1.5)
    expect(first.marker.size).toBeGreaterThan(next.marker.size)
    expect(child.marker.size).toBe(next.marker.size)
    expect(child.column).toBeGreaterThan(first.column)
    expect(first.column).toBeCloseTo(next.column, 0)
  }
  check(initial)
  await body.getByText('Hipótese', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  await page.keyboard.press('Control+b')
  await expect(body.locator('strong')).toHaveText('Hipótese')
  expect((await geometry(body)).map(row => row.marker)).toEqual(initial.map(row => row.marker))
  await page.keyboard.press('Control+=')
  await expect(page.getByRole('button', { name: /^Zoom da nota/ })).toHaveText('110%')
  const enlarged = await geometry(body)
  expect(enlarged[0].zoom).toBeCloseTo(1.1)
  check(enlarged)
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const next = editor(await reopened.firstWindow())
    await expect(next.locator('li > h1')).toHaveText(title)
    await expect(next.locator('strong')).toHaveText('Hipótese')
    const rows = await geometry(next)
    expect(rows.map(row => row.label)).toEqual(initial.map(row => row.label))
    check(rows)
  } finally { await closeTestApp(reopened) }
})
