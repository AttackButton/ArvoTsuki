import type { Locator } from '@playwright/test'
import { BULLET_STYLES, CHESS_SUIT_BULLETS, encodeListFormat, STANDARD_LIST_FORMAT } from '../../src/shared/list-format'
import { expect, test } from './studyFixture'

const names = ['Lia', 'Teo', 'Bia', 'Davi', 'Eva', 'Ivo', 'Nina', 'Caio', 'Lua', 'Noa', 'Mia', 'Gael', 'Ana', 'Rui', 'Leo', 'Yara']
const format = encodeListFormat({ ...STANDARD_LIST_FORMAT, bullets: CHESS_SUIT_BULLETS })

// The penultimate item has an empty continuation after the deepest sublist.
const branch = names.reduceRight((child, name, index) => {
  const nested = child ? '<ul>' + child + '</ul>' : ''
  const continuation = index === names.length - 2 ? '<p></p>' : ''
  return '<li><p>' + name + '</p>' + nested + continuation + '</li>'
}, '')
const source = '<ul data-list-format="' + format + '"><li><p>Antes</p></li>' + branch + '</ul>\n\nDepois\n'

async function rows(editor: Locator) {
  return editor.evaluate(async root => {
    await document.fonts.ready
    // Restoring the caret in a deep continuation can scroll the editor horizontally.
    const origin = root.getBoundingClientRect().left - root.scrollLeft
    return [...root.querySelectorAll('p')].filter(p => p.textContent).map(p => {
      const range = document.createRange()
      range.selectNodeContents(p)
      return {
        text: p.textContent,
        marker: p.parentElement!.getAttribute('data-list-marker'),
        left: range.getBoundingClientRect().left - origin,
      }
    })
  })
}

async function expectRows(editor: Locator, expected: Awaited<ReturnType<typeof rows>>) {
  const marked = expected.filter(row => row.marker !== null)
  await expect(editor.locator('li')).toHaveCount(marked.length)
  await expect(editor.locator('li > p:first-child')).toHaveText(marked.map(row => row.text))
  await expect(editor.locator('[data-pending-marker]')).toHaveCount(0)
  const actual = await rows(editor)
  expect(actual.map(row => row.text)).toEqual(expected.map(row => row.text))
  for (const [i, row] of actual.entries()) {
    expect(row.marker, row.text).toBe(expected[i].marker)
    expect(Math.abs(row.left - expected[i].left), row.text).toBeLessThan(1)
  }
}

for (const key of ['Delete', 'Backspace']) {
  for (const [from, to, reverse] of [[1, 16, false], [4, 11, true]] as const) {
    const direction = reverse ? 'de baixo para cima' : 'de cima para baixo'
    test(`${key} apaga os níveis ${from} a ${to} selecionados ${direction} sem deixar bullets vazios`, async ({ page }) => {
      const { id, revision } = await page.evaluate(async markdown => {
        const api = window.desktop
        const id = (await api.preferences()).lastPageId!
        return { id, revision: await api.savePage(id, markdown, (await api.readPage(id)).revision) }
      }, source)
      await page.reload()
      const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
      await expect(editor.locator('li > ul + p')).toHaveText('')
      await editor.getByText('Antes', { exact: true }).click()
      const original = await rows(editor)
      expect(original.map(row => row.text)).toEqual(['Antes', ...names, 'Depois'])
      expect(original.map(row => row.marker)).toEqual([
        BULLET_STYLES[CHESS_SUIT_BULLETS[0]],
        ...names.map((_, i) => BULLET_STYLES[CHESS_SUIT_BULLETS[i % CHESS_SUIT_BULLETS.length]]), null,
      ])
      const remaining = original.filter((_, index) => index < from || index > to)

      await editor.evaluate(async (root, { from, to, reverse }) => {
        // Index zero is the sibling preceding the selected branch.
        const heads = root.querySelectorAll('li > p:first-child')
        const first = heads[from].firstChild!
        const last = heads[to].firstChild!
        const end = last.textContent!.length
        const selection = getSelection()!
        if (reverse) selection.setBaseAndExtent(last, end, first, 0)
        else selection.setBaseAndExtent(first, 0, last, end)
        await new Promise(requestAnimationFrame)
      }, { from, to, reverse })
      await page.keyboard.press(key)
      await expectRows(editor, remaining)
      await expect(editor).toBeFocused()
      expect(await editor.evaluate(root => {
        const selection = getSelection()!
        return root instanceof HTMLElement && root.isContentEditable && selection.isCollapsed && root.contains(selection.anchorNode)
      })).toBe(true)

      await page.keyboard.press('Control+z')
      await expectRows(editor, original)
      await expect(editor.locator('li > ul + p')).toHaveText('')
      await page.keyboard.press('Control+y')
      await expectRows(editor, remaining)
      await page.keyboard.press('Control+s')
      await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).revision, id)).not.toBe(revision)
      await page.reload()
      await expectRows(editor, remaining)
    })
  }
}
