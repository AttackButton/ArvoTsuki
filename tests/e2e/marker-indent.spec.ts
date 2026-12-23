import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function open(page: Page, markdown: string) {
  await page.evaluate(async text => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, text, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  await expect(editor(page)).toBeEditable()
}

async function reopen(page: Page) {
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(editor(page)).toBeEditable()
}

// Measure the block margin independently of the heading's fold arrow. It also
// works for empty lines, where there are no letters to measure with a Range.
function columns(body: Locator) {
  return body.evaluate(async el => {
    await document.fonts.ready
    const left = el.getBoundingClientRect().left
    return [...el.querySelectorAll('p,h2')].map(node => {
      const x = (node.getBoundingClientRect().left - left) / node.currentCSSZoom
      return x + parseFloat(getComputedStyle(node).paddingInlineStart)
    })
  })
}

for (const [kind, tag, name, key] of [
  ['bullets', 'ul', /^Lista com bullets/, 'Control+.'],
  ['numeração', 'ol', /^Lista numerada/, 'Control+;'],
] as const) {
  for (const via of ['botão', 'atalho'] as const) {
    test(`${via} de ${kind} restaura linhas comuns, títulos e linhas vazias com os recuos originais`, async ({ page }) => {
      await open(page, [
        'Texto', '<p data-indent="1">Primeiro</p>', '<p data-indent="2">Segundo</p>', '<p></p>',
        '## Tema', '<h2 data-indent="1">Parte</h2>', '<h2 data-indent="2">Detalhe</h2>', '<h2></h2>',
      ].join('\n\n'))
      const body = editor(page)
      const lines = body.locator('p, h2')
      const marked = body.locator(tag + ' > li')
      const button = page.getByRole('button', { name })
      const toggle = async (index: number) => {
        await lines.nth(index).click()
        if (via === 'botão') await button.click()
        else await page.keyboard.press(key)
      }
      await expect(lines).toHaveCount(8)
      const before = await columns(body)
      const restored = async () => {
        await expect(body.locator('li, [data-notarium="unmarked-item"]')).toHaveCount(0)
        await expect(body.locator('p')).toHaveText(['Texto', 'Primeiro', 'Segundo', ''])
        await expect(body.locator('h2')).toHaveText(['Tema', 'Parte', 'Detalhe', ''])
        const after = await columns(body)
        after.forEach((x, i) => expect(Math.abs(x - before[i]), 'linha ' + i).toBeLessThan(1))
        expect(await lines.evaluateAll(rows => rows.map(row => Number(row.getAttribute('data-indent')))))
          .toEqual([0, 1, 2, 0, 0, 1, 2, 0])
      }
      for (let i = 0; i < before.length; i++) await toggle(i)
      await expect(marked).toHaveCount(8)
      // Cover both an immediate toggle and a list loaded from the saved note.
      if (via === 'botão') await reopen(page)
      await expect(marked).toHaveCount(8)
      const active = await columns(body)
      expect(active[0]).toBeGreaterThan(before[0])
      await toggle(0)
      await expect(marked).toHaveCount(7)
      expect((await columns(body))[0]).toBeCloseTo(before[0], 0)
      await page.keyboard.press('Control+z')
      await expect(marked).toHaveCount(8)
      expect((await columns(body))[0]).toBeCloseTo(active[0], 0)
      await page.keyboard.press('Control+y')
      await expect(marked).toHaveCount(7)
      for (let i = 1; i < before.length; i++) await toggle(i)
      await restored()
      await reopen(page)
      await restored()
    })
  }
}

test('desligar o marcador largo do título preserva as colunas dos filhos e irmãos após reabrir', async ({ page }) => {
  await open(page, '18888. ## Plano\n       - Filho\n         1. Neto\n18889. Irmão\n\nMargem')
  const body = editor(page)
  const title = body.locator('h2')
  const before = await columns(body)
  expect(before).toHaveLength(5)
  await title.click()
  await page.getByRole('button', { name: /^Lista numerada/ }).click()
  for (const reload of [false, true]) {
    if (reload) await reopen(page)
    await expect(body.locator('li > h2')).toHaveCount(0)
    await expect(title).toHaveText('Plano')
    await expect(body.locator('li > p')).toHaveText(['Filho', 'Neto', 'Irmão'])
    const after = await columns(body)
    expect(after[0]).toBeCloseTo(before[4], 0)
    for (let i = 1; i < before.length; i++) expect(Math.abs(after[i] - before[i])).toBeLessThan(1)
  }
})

test('alternar um número largo com recuo manual no pai conserva a continuação e a sublista', async ({ page }) => {
  await open(page, '<ol start="18888"><li data-item-indent="1" data-line-indent="-1">' +
    '<h2 data-indent="2">Plano</h2><p>Continuação</p><ul><li><p>Filho</p></li></ul></li>' +
    '<li><p>Irmão</p></li></ol>\n\n<h2 data-indent="2">Referência</h2>')
  const body = editor(page)
  const title = body.locator('h2').first()
  const before = await columns(body)
  expect(before).toHaveLength(5)
  for (let i = 0; i < 2; i++) {
    await title.click()
    await page.keyboard.press('Control+;')
    await expect(body.locator('li > h2')).toHaveCount(0)
    const after = await columns(body)
    expect(after[0]).toBeCloseTo(before[4], 0)
    for (let j = 1; j < before.length; j++) expect(after[j]).toBeCloseTo(before[j], 0)
    await reopen(page)
    await title.click()
    await page.keyboard.press('Control+;')
    await expect(body.locator('li > h2')).toHaveText('Plano')
    const restored = await columns(body)
    restored.forEach((x, index) => expect(x).toBeCloseTo(before[index], 0))
  }
})
