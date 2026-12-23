import type { Locator } from '@playwright/test'
import { expect, test } from './studyFixture'
import { treeRow } from './tree'

const source = '<ol><li><p>Raiz original</p><ol start="7">' +
  '<li data-marker-style="upper-alpha"><p>Antes</p></li>' +
  '<li data-marker-style="upper-alpha"><p>Alfa</p><ul><li><p><strong><em><s><u>' +
  '<mark data-color="#ffe082"><span style="font-family:Georgia;font-size:18pt;color:#aa3355">Filho</span>' +
  '</mark></u></s></em></strong></p>' +
  '<ol start="3"><li data-marker-style="decimal"><p>Neto</p></li></ol></li></ul></li>' +
  '<li data-marker-style="upper-alpha"><p>Beta</p></li>' +
  '<li data-marker-style="upper-alpha"><p>Depois</p></li></ol></li></ol>'
const names = ['Alfa', 'Filho', 'Neto', 'Beta']

function rows(editor: Locator, names: string[]) {
  return editor.evaluate((root, names) => {
    const paragraphs = [...root.querySelectorAll('p')].filter(p => names.includes(p.textContent))
    return paragraphs.map(p => {
      const range = document.createRange()
      range.selectNodeContents(p)
      const item = p.closest('li')
      const ancestors = []
      for (let parent = item?.parentElement?.closest('li'); parent; parent = parent.parentElement?.closest('li')) {
        const text = parent.querySelector('p')?.textContent
        if (text && names.includes(text)) ancestors.push(text)
      }
      return {
        text: p.textContent,
        marker: item?.getAttribute('data-list-marker') ?? null,
        ancestors,
        left: range.getBoundingClientRect().left - root.getBoundingClientRect().left,
      }
    })
  }, names)
}

test('cola uma hierarquia de outra página somando três recuos e preservando marcadores manuais', async ({ page }) => {
  const destinationId = await page.evaluate(async source => {
    const api = window.desktop
    const current = (await api.preferences()).lastPageId!
    const destination = (await api.list()).find(item => item.name === 'ArcoVerde')!.id
    await api.savePage(current, source, (await api.readPage(current)).revision)
    await api.savePage(destination, 'Referência\n\nDestino\n', (await api.readPage(destination)).revision)
    return destination
  }, source)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.getByText('Alfa', { exact: true }).click()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const original = await rows(editor, names)
  expect(original.map(row => row.text)).toEqual(names)
  expect(original.map(row => row.marker)).toEqual(['H.', '▪', '3.', 'I.'])
  expect(original.map(row => row.ancestors)).toEqual([[], ['Alfa'], ['Filho', 'Alfa'], []])
  await editor.evaluate(async root => {
    const lines = [...root.querySelectorAll('p')]
    const first = lines.find(p => p.textContent === 'Alfa')!.firstChild!
    const last = lines.find(p => p.textContent === 'Beta')!.firstChild!
    getSelection()!.setBaseAndExtent(first, 0, last, last.textContent!.length)
    await new Promise(requestAnimationFrame)
  })
  // Chromium dispatches the editor's normal copy and paste handlers with a private clipboard.
  const clipboard = await editor.evaluateHandle(root => {
    const data = new DataTransfer()
    root.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }))
    return data
  })
  expect(await clipboard.evaluate(data => data.getData('text/html'))).toContain('Alfa')
  await treeRow(page, 'ArcoVerde').click()
  await editor.getByText('Referência', { exact: true }).click()
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab')
  await page.keyboard.press('Control+;')
  const [reference] = await rows(editor, ['Referência'])
  expect(reference.marker).toBeTruthy()
  expect(Math.abs(reference.left - original[0].left)).toBeGreaterThan(1)
  await editor.getByText('Destino', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab')
  const blank = editor.locator(':scope > p[data-indent="3"]').last()
  await expect(blank).toHaveText('')
  await editor.evaluate((root, data) => {
    root.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
  }, clipboard)
  const verify = async () => {
    await expect(editor.locator('p')).toHaveText(['Referência', 'Destino', ...names])
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    const pasted = await rows(editor, names)
    expect(pasted.map(row => row.marker)).toEqual(['H.', '♢', '3.', 'I.'])
    expect(pasted.map(row => row.ancestors)).toEqual(original.map(row => row.ancestors))
    const styled = editor.locator('p').filter({ hasText: /^Filho$/ })
    for (const tag of ['strong', 'em', 's', 'u']) await expect(styled.locator(tag)).toHaveText('Filho')
    await expect(styled.locator('mark')).toHaveAttribute('data-color', '#ffe082')
    const span = styled.locator('span')
    await expect(span).toHaveCSS('font-family', 'Georgia')
    await expect(span).toHaveCSS('font-size', '24px')
    await expect(span).toHaveCSS('color', 'rgb(170, 51, 85)')
    const step = await editor.evaluate(root => parseFloat(getComputedStyle(root).getPropertyValue('--folio-line-step')))
    for (const [i, row] of pasted.entries()) {
      expect(Math.abs(row.left - original[i].left - 3 * step), row.text).toBeLessThan(1)
    }
  }
  await verify()
  await page.keyboard.press('Control+z')
  await expect(editor.locator('p')).toHaveText(['Referência', 'Destino', ''])
  await expect(blank).toHaveText('')
  await page.keyboard.press('Control+y')
  await verify()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, destinationId))
    .toContain('Beta')
  await page.reload()
  await verify()
})

for (const nested of [true, false]) {
  const place = nested ? 'linha vazia recuada sob um pai mais à direita' : 'meio de um parágrafo recuado'
  test('Adaptar ao recuo do cursor alinha um bloco de níveis mistos em ' + place, async ({ page, app }) => {
    const selected = ['Romano', 'Decimal', 'Bullet', 'Letra']
    const outline = '<ol><li data-item-indent="4" data-line-indent="-4"><p>Origem</p>'
      + '<ol start="6"><li data-line-indent="-3" data-marker-style="lower-roman"><p>Romano</p></li></ol>'
      + '<ol><li data-item-indent="2" data-line-indent="-4" data-marker-style="decimal"><p>Decimal</p>'
      + '<ul><li data-line-indent="-7" data-marker-style="circle"><p>Bullet</p></li></ul></li></ol>'
      + '<ol><li data-line-indent="-2" data-marker-style="lower-alpha"><p data-indent="1">Letra</p></li></ol></li></ol>'
    const destination = nested ? '<ol><li data-item-indent="7"><p>Pai</p>'
      + '<ol><li data-line-indent="-4"><p></p></li></ol></li></ol>' : '<p data-indent="6">AntesDepois</p>'
    await page.evaluate(async ({ outline, destination }) => {
      const api = window.desktop
      const ids = [(await api.preferences()).lastPageId!, (await api.list()).find(item => item.name === 'ArcoVerde')!.id]
      for (const [i, text] of [outline, destination].entries()) {
        await api.savePage(ids[i], text, (await api.readPage(ids[i])).revision)
      }
    }, { outline, destination })
    await page.reload()
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await editor.getByText('Romano', { exact: true }).click()
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    const original = await rows(editor, selected)
    expect(original.map(row => row.marker)).toEqual(['vi.', '1.', '◦', 'a.'])
    await page.keyboard.press('Home')
    await page.keyboard.press('Control+Shift+End')
    await page.keyboard.press('Control+c')
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain('Letra')

    await treeRow(page, 'ArcoVerde').click()
    const target = editor.locator('p').last()
    await expect(target).toHaveText(nested ? '' : 'AntesDepois')
    await target.click()
    await page.keyboard.press('Home')
    const destinationLeft = await target.evaluate(p => {
      const range = document.createRange()
      range.selectNodeContents(p)
      return range.getBoundingClientRect().left - p.closest('[contenteditable=true]')!.getBoundingClientRect().left
    })
    if (!nested) {
      await target.evaluate(async p => {
        getSelection()!.collapse(p.firstChild, 'Antes'.length)
        await new Promise(requestAnimationFrame)
      })
      expect(await page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset]))
        .toEqual(['AntesDepois', 'Antes'.length])
    }
    await page.keyboard.press('Shift+F10')
    await page.getByRole('button', { name: 'Opções de colagem', exact: true }).click()
    await page.getByRole('button', { name: 'Adaptar ao recuo do cursor', exact: true }).click()
    const expected = nested ? ['Pai', ...selected] : ['Antes', ...selected, 'Depois']
    const verify = async () => {
      await expect(editor.locator('p')).toHaveText(expected)
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      const pasted = await rows(editor, selected)
      for (const [i, row] of pasted.entries()) {
        expect(row.marker).toBe(original[i].marker)
        const expectedLeft = destinationLeft + original[i].left - original[0].left
        expect(Math.abs(row.left - expectedLeft), `${row.text}: ${row.left}px, esperado ${expectedLeft}px`).toBeLessThan(1)
      }
    }
    await verify()
    await page.keyboard.press('Control+z')
    await expect(editor.locator('p')).toHaveText(nested ? ['Pai', ''] : ['AntesDepois'])
    await page.keyboard.press('Control+y')
    await page.keyboard.press('Control+s')
    await expect(page.locator('.save-state')).toHaveClass(/saved/)
    await page.reload()
    await verify()
  })
}
