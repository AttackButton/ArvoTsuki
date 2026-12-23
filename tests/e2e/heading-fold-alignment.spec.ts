import type { Locator } from '@playwright/test'
import { expect, test } from './electronFixture'

async function columns(editor: Locator) {
  return editor.evaluate(root => {
    const origin = root.getBoundingClientRect().left
    return Array.from(root.querySelectorAll('h1,h3')).map(line => {
      const text = Array.from(line.childNodes).find(node => node.nodeType === Node.TEXT_NODE)!
      const range = document.createRange()
      range.selectNodeContents(text)
      const x = range.getBoundingClientRect().left - origin
      const item = line.closest('li')
      const style = item && getComputedStyle(item, '::before')
      const marker = item && style
        ? item.getBoundingClientRect().right - parseFloat(style.right) - parseFloat(style.width) - origin
        : null
      return { x, marker, align: style?.textAlign }
    })
  })
}

test('a seta fica antes do número sem deslocar o título ou os irmãos em listas mistas', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ showListFoldControls: true })
    const markdown = [
      '# Plano de leitura',
      '',
      'Introdução',
      '',
      '9. # História',
      '    - Primeira leitura',
      '        1. ### Fontes',
      '            - Arquivo',
      '        2. ### Cartas',
      '10. # Geografia',
      '     - Mapas',
    ].join('\n')
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  })
  await page.reload()
  await expect(editor.locator('h3')).toHaveText(['Fontes', 'Cartas'])
  await page.evaluate(() => document.fonts.ready)
  const before = await columns(editor)
  const [plain, history, sources, letters, geography] = before
  expect(plain.x).toBeCloseTo(0, 1)
  expect(history.marker).toBeCloseTo(plain.x, 1)
  expect(history.align).toBe('left')
  expect(geography).toEqual(history)
  expect(sources.marker).toBeGreaterThan(history.x)
  expect(sources).toEqual(letters)

  const parent = editor.getByText('História', { exact: true }).locator('button')
  const heading = editor.getByText('Fontes', { exact: true })
  const arrow = heading.locator('button')
  await heading.hover()
  await expect(arrow).toHaveCSS('opacity', '1')
  await expect(parent).toHaveCSS('opacity', '0')
  const origin = (await editor.boundingBox())!.x
  const plainArrow = editor.getByText('Plano de leitura', { exact: true }).locator('button')
  for (const button of [plainArrow, parent, arrow]) {
    const box = (await button.boundingBox())!
    expect(box.x + box.width - origin).toBeCloseTo(0, 1)
    const title = (await button.locator('xpath=ancestor::*[self::h1 or self::h3][1]').boundingBox())!
    expect(Math.abs(box.y - title.y)).toBeLessThan(1)
    expect(await button.evaluate(el => {
      const box = el.getBoundingClientRect()
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el
    })).toBe(true)
  }
  expect(await columns(editor)).toEqual(before)
  await arrow.click()
  await editor.getByText('Cartas', { exact: true }).hover()
  await expect(editor.getByText('Arquivo', { exact: true })).toBeHidden()
  await expect(arrow).toHaveCSS('opacity', '1')
  expect(await columns(editor)).toEqual(before)
  await arrow.click()
  await expect(editor.getByText('Arquivo', { exact: true })).toBeVisible()
  expect(await columns(editor)).toEqual(before)
})

test('o foco pelo teclado revela o título fora da tela e permite alternar a seta com zoom', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ pageZoom: 150 })
    const markdown = 'Texto\n\n'.repeat(45) + '## Referências\n\nFonte\n\n' + 'Exemplo\n\n'.repeat(35)
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  })
  await page.reload()
  const heading = editor.getByText('Referências', { exact: true })
  const arrow = heading.locator('button')
  const body = editor.getByText('Fonte', { exact: true })
  await expect(arrow).toBeAttached()
  await expect(heading).not.toBeInViewport()
  await page.mouse.move(5, 5)
  await page.keyboard.press('Escape')
  await arrow.focus()
  await expect(heading).toBeInViewport()
  await expect(arrow).toHaveCSS('opacity', '1')
  await page.keyboard.press('Space')
  await expect(body).toBeHidden()
  await expect(arrow).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(body).toBeVisible()
  await expect(arrow).toBeFocused()
})
