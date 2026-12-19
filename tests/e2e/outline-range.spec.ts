import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const asset = '84ef4072-66f8-455b-9302-4b6d1b7aaf2d.png'
const video = '[![Aula](https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg)](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'
const image = (alt: string) => '<img src="../assets/' + asset + '" alt="' + alt + '" width="64">'

async function seed(page: Page, dataDir: string, blocks: string[]) {
  await page.route('https://i.ytimg.com/**', route => route.abort('internetdisconnected'))
  await copyFile(join(process.cwd(), 'build', 'icon.png'), join(dataDir, 'assets', asset))
  const id = await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    return id
  }, blocks.join('\n\n') + '\n')
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor.getByText('Antes', { exact: true })).toBeVisible()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  return { id, editor }
}

// The empty model paragraph that shares a row with a video has no separate visual line.
function rows(editor: Locator) {
  return editor.locator('p:not([data-media-head]), figure.youtube-card').evaluateAll(blocks => {
    let blanks = 0
    return blocks.map(el => ({
      name: el.matches('figure') ? el.getAttribute('data-title')! :
        el.querySelector('img[data-page-image]')?.getAttribute('alt') || el.textContent || 'vazia ' + ++blanks,
      x: el.getBoundingClientRect().left + (parseFloat(getComputedStyle(el).paddingLeft) || 0),
    }))
  })
}

async function checkRows(editor: Locator, names: string[], columns: Map<string, number>) {
  await expect(async () => {
    const actual = await rows(editor)
    expect(actual.map(row => row.name)).toEqual(names)
    for (const { name, x } of actual) {
      expect(Math.abs(x - columns.get(name)!), 'posição horizontal de ' + name).toBeLessThan(1)
    }
  }).toPass({ timeout: 3000 })
}

function columnsAfter(rows: { name: string; x: number }[], moved: string[] = [], step = 0) {
  return new Map(rows.map(row => [row.name, row.x + (moved.includes(row.name) ? step : 0)]))
}

function lineStep(editor: Locator) {
  return editor.evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--folio-line-step')))
}

test('uma imagem leva sua filha até a primeira linha vazia recuada, com outra imagem mais abaixo', async ({ page, dataDir }) => {
  const { editor } = await seed(page, dataDir, ['Antes', '<p>' + image('Figura A') + '</p>',
    '<p data-indent="1">Legenda</p>', '<p data-indent="2"></p>',
    '<p data-indent="3">' + image('Figura B') + '</p>', 'Depois'])
  const initial = await rows(editor)
  const names = ['Antes', 'Figura A', 'Legenda', 'vazia 1', 'Figura B', 'Depois']
  const columns = columnsAfter(initial)
  await checkRows(editor, names, columns)
  const figure = editor.getByAltText('Figura A')
  await figure.click()
  await expect(figure).toHaveClass(/ProseMirror-selectednode/)
  await page.keyboard.press('Alt+ArrowRight')
  await checkRows(editor, names, columnsAfter(initial, ['Figura A', 'Legenda'], await lineStep(editor)))
  await page.keyboard.press('Alt+ArrowLeft')
  await checkRows(editor, names, columns)
  await page.keyboard.press('Alt+ArrowUp')
  await checkRows(editor, ['Figura A', 'Legenda', 'Antes', 'vazia 1', 'Figura B', 'Depois'], columns)
  await page.keyboard.press('Control+z')
  await checkRows(editor, names, columns)
})

test('uma seleção invertida move só a faixa nas quatro direções e conserva mídias, recuos e marcadores ao reabrir',
  async ({ page, dataDir }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    const { id, editor } = await seed(page, dataDir, ['Antes', 'Início',
      '<ol start="7"><li data-marker-style="upper-roman"><p>' + image('Figura A') + '</p></li></ol>',
      '<p></p>', '<p data-indent="2"></p>', video, '<p data-indent="1">' + image('Figura B') + '</p>',
      '**Última**', '<p data-indent="3">Fora da faixa</p>', 'Depois'])
    const group = ['Início', 'Figura A', 'vazia 1', 'vazia 2', 'Aula', 'Figura B', 'Última']
    const original = ['Antes', ...group, 'Fora da faixa', 'Depois']
    const afterDown = ['Antes', 'Fora da faixa', ...group, 'Depois']
    const initial = await rows(editor)
    const columns = columnsAfter(initial)
    const indented = columnsAfter(initial, group, await lineStep(editor))
    await checkRows(editor, original, columns)

    // Drag from inside the final bold word back into the first paragraph.
    const textPoint = (name: string, offset: number) => editor.getByText(name, { exact: true }).evaluate((el, at) => {
      const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!
      const range = document.createRange()
      range.setStart(text, at)
      range.setEnd(text, at + 1)
      const box = range.getBoundingClientRect()
      return { x: box.left + 1, y: box.top + box.height / 2 }
    }, offset)
    const start = await textPoint('Última', 4)
    const end = await textPoint('Início', 2)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 8 })
    await page.mouse.up()
    const keepSelection = () => expect.poll(() => page.evaluate(() => {
      const s = getSelection()!
      return [s.anchorNode?.textContent, s.anchorOffset, s.focusNode?.textContent, s.focusOffset]
    })).toEqual(['Última', 4, 'Início', 2])
    await keepSelection()
    await page.keyboard.press('Alt+ArrowRight')
    await checkRows(editor, original, indented)
    await keepSelection()
    await page.keyboard.press('Alt+ArrowDown')
    await checkRows(editor, afterDown, indented)
    await keepSelection()
    await page.keyboard.press('Alt+ArrowUp')
    await checkRows(editor, original, indented)
    await keepSelection()
    await page.keyboard.press('Alt+ArrowLeft')
    await checkRows(editor, original, columns)
    await keepSelection()
    await page.keyboard.press('Control+z')
    await checkRows(editor, original, indented)
    await keepSelection()
    await page.keyboard.press('Control+y')
    await checkRows(editor, original, columns)
    await keepSelection()
    await page.keyboard.press('Alt+ArrowDown')
    await checkRows(editor, afterDown, columns)
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(async id => {
      const text = (await window.desktop.readPage(id)).markdown
      return text.indexOf('Fora da faixa') >= 0 && text.indexOf('Fora da faixa') < text.indexOf('Início')
    }, id)).toBe(true)
    await page.reload()
    await checkRows(editor, afterDown, columns)
    await expect(editor.locator('li[data-marker-style="upper-roman"]')).toHaveAttribute('data-list-marker', 'VII.')
    await expect(editor.locator('strong').filter({ hasText: 'Última' })).toHaveCount(1)
    await expect(editor.locator('img[alt^="Figura"][width="64"]')).toHaveCount(2)
    await expect(editor.getByRole('link', { name: /Abrir no YouTube/ })).toHaveText('Aula')
  })

test('uma seleção entre imagens inclui as linhas vazias e o vídeo sem precisar de texto nas pontas', async ({ page, dataDir }) => {
  const { editor } = await seed(page, dataDir, ['Antes', '<p>' + image('Figura A') + '</p>',
    '<p></p>', video, '<p>' + image('Figura B') + '</p>', 'Depois'])
  const initial = await rows(editor)
  await editor.getByAltText('Figura A').click()
  await editor.getByAltText('Figura B').click({ modifiers: ['Shift'] })
  await page.keyboard.press('Alt+ArrowUp')
  await checkRows(editor, ['Figura A', 'vazia 1', 'Aula', 'Figura B', 'Antes', 'Depois'], columnsAfter(initial))
  await page.keyboard.press('Alt+ArrowDown')
  await checkRows(editor, ['Antes', 'Figura A', 'vazia 1', 'Aula', 'Figura B', 'Depois'], columnsAfter(initial))
  await editor.locator('figure figcaption').click({ position: { x: 4, y: 4 } })
  await editor.getByAltText('Figura A').click({ modifiers: ['Shift'] })
  await page.keyboard.press('Alt+ArrowDown')
  await checkRows(editor, ['Antes', 'Figura B', 'Figura A', 'vazia 1', 'Aula', 'Depois'], columnsAfter(initial))
})
