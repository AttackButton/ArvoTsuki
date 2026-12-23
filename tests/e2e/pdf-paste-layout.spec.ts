import { mediaPath } from '../synthetic/paths'
import { pathToFileURL } from 'node:url'
import { expect, test } from './electronFixture'

for (const target of ['linha vazia', 'linha recuada', 'item vazio', 'continuação de lista', 'tarefa numerada', 'após imagem']) {
  test('preserva a coluna do PDF ao colar, abrir, mover e reabrir · ' + target, async ({ app, page }) => {
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    const card = editor.locator('figure.pdf-card')
    const paste = async (file: string) => {
      const url = pathToFileURL(file).href
      await app.evaluate(({ clipboard }, src) => clipboard.writeText(src), url)
      await page.keyboard.press('Control+v')
    }
    await editor.fill('Antes')
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    if (target === 'linha recuada') await page.keyboard.press('Tab')
    if (target === 'item vazio' || target === 'continuação de lista') await page.keyboard.press('Control+.')
    if (target === 'continuação de lista') {
      await page.keyboard.type('Item')
      await page.keyboard.press('Enter')
      await expect(editor.locator('[data-pending-marker]')).toHaveCount(1)
    }
    if (target === 'tarefa numerada') {
      await page.keyboard.press('Control+;')
      await page.getByRole('button', { name: 'Lista de tarefas', exact: true }).click()
      await expect(editor.locator('ol > li[data-task-checked=false]')).toHaveCount(1)
    }
    if (target === 'após imagem') {
      await paste('build/icon.png')
      await expect(editor.getByAltText('icon')).toBeVisible()
      await page.keyboard.press('End')
    }

    const column = await editor.locator('p').last().evaluate(line => {
      const { left, right } = line.getBoundingClientRect()
      return { left: left + parseFloat(getComputedStyle(line).paddingLeft) * line.currentCSSZoom, right }
    })
    await paste(mediaPath('duas-paginas.pdf'))
    const edges = () => card.evaluate(el => {
      const { left, right } = el.getBoundingClientRect()
      return { left, right }
    })
    const folded = await edges()
    expect(folded.left).toBeCloseTo(column.left, 0)
    expect(folded.right).toBeLessThan(column.right)
    const expanded = { left: expect.closeTo(column.left, 0), right: expect.closeTo(column.right, 0) }
    const open = async () => {
      await card.getByRole('button', { name: /Abrir PDF na nota/ }).click()
      await expect(card.locator('canvas').first()).toBeVisible()
      expect(await edges()).toEqual(expanded)
    }
    await open()
    await card.locator('figcaption').click({ position: { x: 4, y: 4 } })
    await page.keyboard.press('Alt+ArrowUp')
    expect(await edges()).toEqual(expanded)
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(async previous => {
      const api = window.desktop
      const { markdown } = await api.readPage((await api.preferences()).lastPageId!)
      return markdown.includes('.pdf') && markdown.indexOf('.pdf') < markdown.indexOf(previous)
    }, target === 'após imagem' ? '![icon]' : target === 'continuação de lista' ? 'Item' : 'Antes')).toBe(true)
    await page.reload()
    await expect(card).toBeVisible()
    expect(await edges()).toEqual(folded)
    if (target === 'tarefa numerada') await expect(editor.locator('ol > li[data-task-checked=false] > figure')).toHaveCount(1)
    if (target === 'item vazio' || target === 'continuação de lista') await expect(editor.locator('ul > li > figure')).toHaveCount(1)
    await open()
  })
}
