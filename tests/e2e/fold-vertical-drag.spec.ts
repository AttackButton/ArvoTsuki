import { expect, test } from './electronFixture'

const heading = 'Organizar a documentação e revisar os principais resultados da pesquisa para a próxima reunião de trabalho'
const before = ['Um', 'Dois', 'Três', 'Quatro', 'Cinco', 'Seis']
const after = ['Sete', 'Oito', 'Nove', 'Dez']
const hidden = Array.from({ length: 12 }, (_, i) => 'Detalhe ' + i)
const tail = ['Fim', 'Outro assunto']

for (const direction of [-1, 1]) {
  test('A alça move um título fechado um parágrafo por vez para ' + (direction < 0 ? 'cima' : 'baixo'), async ({ page }) => {
    const source = [...before, '## ' + heading, '### Subtítulo', ...hidden,
      ...after.map(() => '<p></p>'), '## Fim', 'Outro assunto'].join('\n\n')
    await page.evaluate(async markdown => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      await api.savePage(id, markdown, (await api.readPage(id)).revision)
    }, source)
    await page.reload()
    const note = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    const title = note.locator('h2').first()
    await note.getByRole('button', { name: /Recolher seção: Organizar/ }).click()
    const rows = note.locator(':scope > :visible')
    // Type after folding so these paragraphs stay outside the collapsed section.
    for (const [index, text] of after.entries()) {
      await rows.nth(before.length + 1 + index).click()
      await page.keyboard.insertText(text)
    }
    const initial = [...before, heading, ...after, ...tail]
    await expect(rows).toHaveText(initial)
    await title.click()
    await page.keyboard.press('Control+t')
    if (direction > 0) await page.keyboard.press('Control+t')
    await title.hover({ position: { x: 24, y: 16 } })
    const grip = page.locator('.note-move-handle:visible')
    await grip.hover()
    const button = (await grip.boundingBox())!
    const sourceBox = (await title.boundingBox())!
    const width = await title.evaluate(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getBoundingClientRect().width
    })
    const preview = page.locator('.note-move-preview')
    const guide = page.locator('.note-move-guide')
    const opposite = page.locator('.note-move-guide-opposite')
    const badge = page.locator('.note-move-badge')
    const distance = 3
    await page.mouse.down()
    for (let step = 1; step <= distance; step++) {
      const row = (await rows.nth(before.length + direction * step).boundingBox())!
      const edge = direction < 0 ? row.y : row.y + row.height
      const dy = edge - (direction < 0 ? sourceBox.y : sourceBox.y + sourceBox.height)
      await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2 + dy, { steps: 4 })
      await expect(badge).toContainText((direction < 0 ? '↑ ' : '↓ ') + step)
      await expect(guide).toBeVisible()
      await expect(opposite).toBeVisible()
      await expect(preview).toBeVisible()
      const color = await guide.evaluate(el => getComputedStyle(el).backgroundColor)
      await expect(opposite).toHaveCSS('background-color', color)
      await expect(preview).toHaveCSS('border-top-color', color)
      const frame = (await preview.boundingBox())!
      const insertion = (await guide.boundingBox())!
      const other = (await opposite.boundingBox())!
      expect(insertion.width).toBeGreaterThanOrEqual(frame.width)
      expect(other.width).toBeCloseTo(insertion.width, 1)
      expect(frame.width).toBeGreaterThanOrEqual(width - 1)
      expect(Math.abs(frame.height - sourceBox.height)).toBeLessThan(1)
      expect(Math.abs(insertion.y + insertion.height / 2 - edge)).toBeLessThan(1)
      const [top, bottom] = direction < 0 ? [insertion, other] : [other, insertion]
      expect(top.y + top.height).toBeLessThanOrEqual(frame.y)
      expect(bottom.y).toBeGreaterThanOrEqual(frame.y + frame.height)
    }
    await expect(rows).toHaveText(initial)
    await page.mouse.up()
    await expect(page.locator('.note-move-layer')).toBeHidden()
    const moved = [...before, ...after, ...tail]
    const target = before.length + direction * distance
    moved.splice(target, 0, heading)
    await expect(rows).toHaveText(moved)
    await page.keyboard.press('Control+z')
    await expect(rows).toHaveText(initial)
    await page.keyboard.press('Control+y')
    await expect(rows).toHaveText(moved)
    await note.getByRole('button', { name: /Expandir seção: Organizar/ }).click()
    moved.splice(target + 1, 0, 'Subtítulo', ...hidden)
    await expect(rows).toHaveText(moved)
  })
}
