import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openNote(page: Page, markdown: string) {
  await page.evaluate(async source => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, source, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toBeEditable()
  await editor.locator('p').first().click()
  return editor
}

async function selectRows(editor: Locator, first: number, last: number, reverse = false) {
  await editor.evaluate(async (root, { first, last, reverse }) => {
    const lines = root.querySelectorAll('p')
    const start = lines[first].firstChild!, end = lines[last].firstChild!
    const length = end.textContent!.length
    if (reverse) getSelection()!.setBaseAndExtent(end, length, start, 0)
    else getSelection()!.setBaseAndExtent(start, 0, end, length)
    await new Promise(requestAnimationFrame)
  }, { first, last, reverse })
}

async function clipboardRows(app: ElectronApplication) {
  return (await app.evaluate(({ clipboard }) => clipboard.readText())).split(/\r?\n/)
}

async function saveAndReload(page: Page) {
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
}

for (const method of ['Ctrl+A', 'seleção de texto']) {
  test(`Ctrl+X após ${method} de todos os níveis deixa apenas um parágrafo vazio e cola a hierarquia`, async ({ page, app }) => {
    const editor = await openNote(page, '5. Raiz\n   - Ramo\n     - Folha\n6. Final')
    const original = async () => {
      await expect(editor.locator('p')).toHaveText(['Raiz', 'Ramo', 'Folha', 'Final'])
      await expect(editor.locator('ol > li > ul > li > ul > li > p')).toHaveText('Folha')
      await expect(editor.locator('ol > li').first()).toHaveAttribute('data-list-marker', '5.')
      await expect(editor.locator('ol > li').last()).toHaveAttribute('data-list-marker', '6.')
    }
    const empty = async () => {
      await expect(editor.locator('li, [data-pending-marker]')).toHaveCount(0)
      await expect(editor.locator(':scope > p')).toHaveText([''])
    }
    await original()
    if (method === 'Ctrl+A') await page.keyboard.press('Control+a')
    else await selectRows(editor, 0, 3)
    await app.evaluate(({ clipboard }) => clipboard.clear())
    await page.keyboard.press('Control+x')
    await expect.poll(() => clipboardRows(app)).toEqual([
      '5. Raiz', expect.stringMatching(/^  \S+ Ramo$/), expect.stringMatching(/^    \S+ Folha$/), '6. Final',
    ])
    await empty()
    await page.keyboard.press('Control+z')
    await original()
    await page.keyboard.press('Control+y')
    await empty()
    await saveAndReload(page)
    await empty()
    await editor.locator('p').click()
    await page.keyboard.press('Control+v')
    await original()
  })
}

for (const menu of [false, true]) {
  test(`${menu ? 'Editar → Recortar' : 'Ctrl+X'} retira linhas inteiras sem deixar marcadores vazios nem mover o filho de fora`, async ({ page, app }) => {
    const editor = await openNote(page, '1. Antes\n2. Pai\n   - Filho\n     - Neto\n3. Depois')
    const child = editor.getByText('Neto', { exact: true })
    const column = () => child.evaluate(p => {
      const range = document.createRange()
      range.selectNodeContents(p)
      return range.getBoundingClientRect().left - p.closest('[contenteditable=true]')!.getBoundingClientRect().left
    })
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    const left = await column()
    const remaining = async () => {
      await expect(editor.locator('li > p')).toHaveText(['Antes', 'Neto', 'Depois'])
      await expect(editor.locator('li')).toHaveCount(3)
      expect(Math.abs(await column() - left)).toBeLessThan(1)
    }
    await selectRows(editor, 1, 2, menu)
    await app.evaluate(({ clipboard }) => clipboard.clear())
    if (menu) {
      await page.getByRole('button', { name: 'Editar', exact: true }).click()
      await page.getByRole('group', { name: 'Editar' }).getByRole('button', { name: 'Recortar', exact: true }).click()
    } else await page.keyboard.press('Control+x')
    await expect.poll(() => clipboardRows(app)).toEqual(['2. Pai', expect.stringMatching(/^  \S+ Filho$/)])
    await remaining()
    await page.keyboard.press('Control+z')
    await expect(editor.locator('li > p')).toHaveText(['Antes', 'Pai', 'Filho', 'Neto', 'Depois'])
    await expect(editor.locator('ol > li > ul > li > ul > li > p')).toHaveText('Neto')
    await page.keyboard.press('Control+y')
    await remaining()
    await saveAndReload(page)
    await remaining()
  })
}

test('Ctrl+X até a última folha da nota remove os marcadores mesmo com uma continuação vazia', async ({ page, app }) => {
  const editor = await openNote(page, '<ol><li><p>Raiz</p><ul><li><p>Ramo</p>' +
    '<ul><li><p>Folha</p></li></ul><p></p></li></ul></li></ol>')
  await expect(editor.locator('p')).toHaveText(['Raiz', 'Ramo', 'Folha', ''])
  await selectRows(editor, 0, 2)
  await app.evaluate(({ clipboard }) => clipboard.clear())
  await page.keyboard.press('Control+x')
  await expect.poll(() => clipboardRows(app)).toEqual([
    '1. Raiz', expect.stringMatching(/^  \S+ Ramo$/), expect.stringMatching(/^    \S+ Folha$/),
  ])
  await expect(editor.locator('li')).toHaveCount(0)
  await expect(editor.locator('p')).toHaveText([''])
  await page.keyboard.press('Control+z')
  await expect(editor.locator('li > p:first-child')).toHaveText(['Raiz', 'Ramo', 'Folha'])
  await expect(editor.locator('li > ul + p')).toHaveText('')
})
