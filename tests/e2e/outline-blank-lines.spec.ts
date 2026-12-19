import { expect, test } from './electronFixture'

test('aah atravessa um parágrafo vazio recuado por seta, inclusive de volta e após reabrir', async ({ page }) => {
  const markdown = [
    '<p data-indent="3">Antes</p>',
    '- <p data-indent="1">aah</p>',
    '<ul><li data-item-indent="1"><p>Filho</p></li></ul>',
    '<ul><li data-item-indent="2"><p>Detalhe</p></li><li data-item-indent="2"><p data-indent="1">Outro detalhe</p></li></ul>',
    '<ul><li data-item-indent="1"><p data-indent="1">Continuação</p></li></ul>',
    '<ul><li data-item-indent="1"><p data-indent="2">aaaaaaaa</p></li></ul>',
    '<p data-indent="1"></p>',
    '<p data-indent="1"></p>',
    '1. Ideias para o meu espaço de anotações. 123',
    'Depois',
  ].join('\n\n')
  const id = await page.evaluate(async source => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, source, (await api.readPage(id)).revision)
    return id
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const rows = editor.locator('p')
  const branch = ['aah', 'Filho', 'Detalhe', 'Outro detalhe', 'Continuação', 'aaaaaaaa']
  const after = ['Ideias para o meu espaço de anotações. 123', 'Depois']
  async function position(blanksBefore: number) {
    await expect(rows).toHaveText(['Antes', ...Array(blanksBefore).fill(''), ...branch,
      ...Array(2 - blanksBefore).fill(''), ...after])
    await expect(editor.locator(':scope > p[data-indent="1"]').filter({ hasText: /^$/ })).toHaveCount(2)
  }
  async function editHead() {
    await editor.getByText('aah', { exact: true }).click()
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowRight')
    expect(await page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset]))
      .toEqual(['aah', 1])
  }
  await position(0)
  await editHead()
  await page.keyboard.down('Alt')
  await page.keyboard.press('ArrowDown')
  await position(1)
  await page.keyboard.press('ArrowDown')
  await position(2)
  await page.keyboard.press('ArrowUp')
  await position(1)
  await page.keyboard.up('Alt')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => {
    const md = (await window.desktop.readPage(id)).markdown
    return md.indexOf('<p data-indent="1"></p>') >= 0 && md.indexOf('<p data-indent="1"></p>') < md.indexOf('aah')
  }, id)).toBe(true)
  await page.reload()
  await position(1)
  await editHead()
  await page.keyboard.press('Alt+ArrowUp')
  await position(0)
})
