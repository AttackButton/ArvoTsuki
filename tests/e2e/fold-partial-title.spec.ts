import type { Editor } from '@tiptap/core'
import { expect, test } from './electronFixture'

const name = 'Planejar'
const edits = [
  { from: 0, to: 3, key: 'Delete' },
  { from: 5, to: 8, key: 'Backspace' },
  { from: 2, to: 6, key: 'digitar' },
  { from: 3, to: 6, key: 'Control+x' },
]

test('voltar ao início do primeiro título e selecionar um caractere mantém o ramo fechado', async ({ page, app }) => {
  const first = '👩🏽‍💻'
  await page.evaluate(async first => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, '18888. ## ' + first + ' Plano\n\nCorpo\n\n## Fim', (await api.readPage(id)).revision)
  }, first)
  await page.reload()
  const note = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await note.getByRole('button', { name: 'Recolher seção: ' + first + ' Plano' }).click()
  const heading = note.locator('li h2')
  await heading.click()
  for (const key of ['Home', 'ArrowRight', 'ArrowLeft', 'Shift+ArrowRight', 'Control+c'])
    await page.keyboard.press(key)
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(first)
  await page.keyboard.press('Delete')
  await expect(heading).toHaveText('Plano')
  await expect(note.getByText('Corpo', { exact: true })).toBeHidden()
  await page.keyboard.press('Control+z')
  await expect(heading).toHaveText(first + ' Plano')
})

for (const [label, marker] of [['simples', ''], ['com bullet', '- '], ['numerado', '1. ']]) {
  test('edição parcial do título ' + label + ' mantém a seção e o subtítulo fechados', async ({ page, app }) => {
    await page.evaluate(async markdown => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      await api.savePage(id, markdown, (await api.readPage(id)).revision)
    }, ['Antes', marker + '## ' + name, 'Corpo', '### Etapa', 'Detalhe', '## Fim'].join('\n\n'))
    await page.reload()
    const note = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    const button = (name: string) => note.getByRole('button', { name, exact: true })
    for (const title of ['Etapa', name]) await button('Recolher seção: ' + title).click()
    const heading = note.locator('h2').first()
    const content = () => note.evaluate(el => (el as HTMLElement & { editor: Editor }).editor.getJSON())
    const offsets = () => note.evaluate(el => {
      const { $anchor, $head } = (el as HTMLElement & { editor: Editor }).editor.state.selection
      return [$anchor.parentOffset, $head.parentOffset]
    })
    const original = await content()
    const clipboard = () => app.evaluate(({ clipboard }) => clipboard.readText())

    for (const { from, to, key } of edits) {
      for (const reverse of [false, true]) {
        await heading.click()
        await page.keyboard.press('Home')
        const anchor = reverse ? to : from
        const head = reverse ? from : to
        for (let i = 0; i < anchor; i++) await page.keyboard.press('ArrowRight')
        for (let i = from; i < to; i++) await page.keyboard.press(reverse ? 'Shift+ArrowLeft' : 'Shift+ArrowRight')
        await expect.poll(offsets).toEqual([anchor, head])
        if (key === 'Delete') {
          await page.keyboard.press('Control+c')
          await expect.poll(clipboard).toBe(name.slice(from, to))
        }
        const replacement = key === 'digitar' ? 'XYZ' : ''
        if (replacement) await page.keyboard.type(replacement)
        else await page.keyboard.press(key)
        if (key === 'Control+x') await expect.poll(clipboard).toBe(name.slice(from, to))
        const expected = name.slice(0, from) + replacement + name.slice(to)
        await expect(heading).toHaveText(expected)
        await expect(button('Expandir seção: ' + expected)).toBeVisible()
        await expect(note.locator('li h2')).toHaveCount(marker ? 1 : 0)
        await expect(note.locator('p,h2,h3')).toHaveText(['Antes', expected, 'Corpo', 'Etapa', 'Detalhe', 'Fim'])
        await expect(note.locator('h3')).toBeHidden()
        await page.keyboard.press('Control+z')
        await expect.poll(content).toEqual(original)
        await expect(button('Expandir seção: ' + name)).toBeVisible()
      }
    }
    await button('Expandir seção: ' + name).click()
    await expect(button('Expandir seção: Etapa')).toBeVisible()
    await expect(note.getByText('Detalhe', { exact: true })).toBeHidden()
  })
}
