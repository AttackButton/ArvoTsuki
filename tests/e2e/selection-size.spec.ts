import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function sample(page: Page, layout: 'images' | 'mixed' | 'indented' = 'images') {
  const id = await page.evaluate(async layout => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    async function image(name: string, width: number, height: number, indent?: number) {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const blob = await new Promise<Blob>(resolve => canvas.toBlob(data => resolve(data!)))
      const { src } = await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()) })
      if (indent) return '<p data-indent="' + indent + '"><img src="' + src + '" alt="' + name + '" width="369"></p>'
      return '![' + name + '](' + src + ')'
    }
    const site = '<figure data-notarium="website" data-width="460" data-height="370"><a href="https://example.com/">Guia</a></figure>'
    const blocks = layout === 'indented'
      ? ['<ol start="5"><li data-marker-style="lower-alpha"><p>Texto</p></li></ol>',
        await image('A', 160, 90, 6), await image('B', 160, 90, 2), await image('C', 160, 90, 2)]
      : [await image('A', 160, 80), '**Texto** entre as imagens', await image('B', 96, 192),
        ...layout === 'mixed' ? [site] : [await image('C', 350, 300), await image('D', 72, 72)]]
    await api.savePage(id, blocks.join('\n\n') + '\n', (await api.readPage(id)).revision)
    if (layout === 'indented') await api.setPreferences({ pageWidth: 700, pageZoom: 140 })
    return id
  }, layout)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const image = (name: string) => editor.getByAltText(name, { exact: true })
  const menu = page.getByRole('menu', { name: 'Redimensionar', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Tamanho dos objetos', exact: true })
  const open = async (item: Locator) => {
    await item.click({ button: 'right' })
    await page.getByRole('button', { name: 'Redimensionar', exact: true }).click()
    await expect(menu).toBeVisible()
  }
  const a = image('A'), b = image('B')
  const selectPair = async () => {
    await a.click()
    await b.click({ modifiers: ['Shift'] })
  }
  const markdown = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
  await expect(a).toHaveJSProperty('naturalWidth', 160)
  await expect(b).toHaveJSProperty('naturalHeight', layout === 'indented' ? 90 : 192)
  return { editor, a, b, c: image('C'), d: image('D'), menu, dialog, open, selectPair, markdown }
}

test('maiores e menores medidas da seleção ignoram os extremos externos e preservam a referência', async ({ page }) => {
  const { editor, a, b, c, d, menu, open, selectPair, markdown } = await sample(page)
  const original = await markdown()
  const actions = [
    { name: 'Ajustar à maior largura desta seleção', axis: 'width', value: '160', target: b, reference: a },
    { name: 'Ajustar à menor largura desta seleção', axis: 'width', value: '96', target: a, reference: b },
    { name: 'Ajustar à maior altura desta seleção', axis: 'height', value: '192', target: a, reference: b },
    { name: 'Ajustar à menor altura desta seleção', axis: 'height', value: '80', target: b, reference: a },
  ]
  for (const { name, axis, value, target, reference } of actions) {
    await selectPair()
    await open(a)
    await expect(menu.getByRole('menuitem')).toHaveText(['Tamanho dos objetos…', ...actions.map(action => action.name)])
    await expect(menu.locator('kbd, [role="group"], [aria-haspopup], [title]')).toHaveCount(0)
    await menu.getByRole('menuitem', { name, exact: true }).click()
    await expect(target).toHaveAttribute(axis, value)
    for (const other of [reference, c, d]) await expect(other).not.toHaveAttribute(axis)
    await expect(editor.locator('strong')).toHaveText('Texto')
    await editor.press('Control+z')
    await expect(target).not.toHaveAttribute(axis)
    await editor.press('Control+s')
    await expect.poll(markdown).toBe(original)
  }
  await selectPair()
  await open(c)
  await expect(menu.getByRole('menuitem', { name: 'Tamanho do objeto…', exact: true })).toBeVisible()
  await expect(menu).not.toContainText('desta seleção')
})

test('o painel em lote distingue cancelar, aplicar uma porcentagem e restaurar só a seleção', async ({ page }) => {
  const { editor, a, b, c, menu, dialog, open, selectPair } = await sample(page)
  const apply = dialog.getByRole('button', { name: 'Aplicar', exact: true })
  const openDialog = async () => {
    await selectPair()
    await open(b)
    await menu.getByRole('menuitem', { name: 'Tamanho dos objetos…' }).click()
    await expect(apply).toBeDisabled()
  }
  await openDialog()
  await dialog.getByRole('button', { name: '25%' }).click()
  await expect(dialog.getByRole('checkbox')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(a).not.toHaveAttribute('data-width-percent')
  await openDialog()
  await dialog.getByRole('button', { name: '25%' }).click()
  await apply.click()
  for (const item of [a, b]) await expect(item).toHaveAttribute('data-width-percent', '25')
  await expect(c).not.toHaveAttribute('data-width-percent')
  await openDialog()
  await dialog.getByRole('button', { name: 'Restaurar tamanho automático' }).click()
  await apply.click()
  for (const item of [a, b]) await expect(item).not.toHaveAttribute('data-width-percent')
  await editor.press('Control+z')
  for (const item of [a, b]) await expect(item).toHaveAttribute('data-width-percent', '25')
})

test('75% mantém as três imagens com recuos diferentes na mesma largura, inclusive após reabrir', async ({ page }) => {
  await page.setViewportSize({ width: 1560, height: 1050 })
  const { editor, a, b, c, menu, dialog, open, markdown } = await sample(page, 'indented')
  const images = editor.locator('img[data-page-image]')
  await expect(c).toHaveJSProperty('naturalWidth', 160)
  await page.evaluate(() => document.fonts.ready)
  const widths = () => images.evaluateAll(items => items.map(img =>
    img.getBoundingClientRect().width / (img as HTMLElement).currentCSSZoom))
  const rooms = await images.evaluateAll(items => items.map(img => parseFloat(getComputedStyle(img.closest('p')!).width)))
  expect(rooms[0]).toBeLessThan(rooms[1])
  expect(rooms[1]).toBe(rooms[2])
  const check = async (value: number) => {
    const actual = await widths()
    expect(actual).toHaveLength(3)
    for (const width of actual) expect(Math.abs(width - value)).toBeLessThan(1)
  }
  await check(369)
  const resize = async (percentage: number) => {
    await c.click()
    await a.click({ modifiers: ['Shift'] })
    await open(b)
    await menu.getByRole('menuitem', { name: 'Tamanho dos objetos…' }).click()
    await dialog.getByRole('button', { name: percentage + '%' }).click()
  }
  const common = dialog.getByRole('checkbox', { name: /Fixar a mesma largura/ })
  const apply = dialog.getByRole('button', { name: 'Aplicar', exact: true })
  await resize(50)
  await expect(common).toBeChecked()
  await apply.click()
  await check(rooms[1] / 2)
  await editor.press('Control+z')
  await check(369)
  await resize(75)
  await expect(common).toBeChecked()
  await apply.click()
  const target = Math.min(rooms[0], rooms[1] * 0.75)
  await check(target)
  await editor.press('Control+s')
  await expect.poll(async () => (await markdown()).match(/width="\d+"/g)).toEqual(Array(3).fill('width="' + await a.getAttribute('width') + '"'))
  await page.reload()
  await expect(c).toHaveJSProperty('naturalWidth', 160)
  await check(target)
  expect(await images.evaluateAll(items => items.map(img => img.closest('p')!.dataset.indent))).toEqual(['6', '2', '2'])
  await resize(75)
  await common.uncheck()
  await apply.click()
  await expect(editor.locator('img[data-width-percent="75"]')).toHaveCount(3)
  const local = await widths()
  for (const [index, room] of rooms.entries()) expect(Math.abs(local[index] - room * 0.75)).toBeLessThan(1)
  await resize(75)
  await expect(common).not.toBeChecked()
})

test('a alça de movimento acompanha a nova largura das imagens selecionadas sem voltar o mouse à nota', async ({ page }) => {
  const { editor, c, d, menu, dialog, open } = await sample(page)
  await expect(c).toHaveJSProperty('naturalWidth', 350)
  await expect(d).toHaveJSProperty('naturalWidth', 72)
  await c.click()
  await d.click({ modifiers: ['Shift'] })
  await c.hover()
  const handle = page.getByRole('button', { name: 'Mover seleção', exact: true })
  await expect(handle).toBeVisible()
  const initial = (await handle.boundingBox())!
  await open(c)
  await menu.getByRole('menuitem', { name: 'Tamanho dos objetos…' }).click()
  await dialog.getByRole('spinbutton', { name: 'Largura' }).fill('168')
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(editor.locator('img.media-range-selected[width="168"]')).toHaveCount(2)
  await expect(handle).toBeVisible()
  const first = (await c.boundingBox())!
  const current = (await handle.boundingBox())!
  const note = (await editor.boundingBox())!
  expect(current.x).toBeLessThan(initial.x - 100)
  expect(Math.abs(current.x - first.x - first.width)).toBeLessThan(12)
  expect(Math.abs(current.y - first.y)).toBeLessThan(10)
  expect(current.x + current.width).toBeLessThanOrEqual(note.x + note.width)
  // A correctly placed handle must also refer to the updated selection.
  const x = current.x + current.width / 2, y = current.y + current.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 40, y)
  await expect(page.locator('.note-move-badge')).toContainText('2 linhas')
  await page.keyboard.press('Escape')
  await page.mouse.up()
})

test('o retângulo segue as imagens do grupo e só a guia ocupa a coluna, inclusive após redimensionar', async ({ page }) => {
  const { editor, b, c, menu, dialog, open } = await sample(page)
  await expect(c).toHaveJSProperty('naturalWidth', 350)
  // Select in reverse order. The widest image is below the first one.
  await c.click()
  await b.click({ modifiers: ['Shift'] })
  await b.hover()
  const handle = page.getByRole('button', { name: 'Mover seleção', exact: true })
  const frame = page.locator('.note-move-preview')
  const guide = page.locator('.note-move-guide')
  const checkDrag = async () => {
    await expect(handle).toBeVisible()
    const first = (await b.boundingBox())!
    const last = (await c.boundingBox())!
    const left = Math.min(first.x, last.x)
    const width = Math.max(first.x + first.width, last.x + last.width) - left
    const height = last.y + last.height - first.y
    const column = (await editor.boundingBox())!
    const grip = (await handle.boundingBox())!
    const x = grip.x + grip.width / 2, y = grip.y + grip.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (const dx of [0, 40]) {
      await page.mouse.move(x + dx, y - 31)
      await expect(page.locator('.note-move-badge')).toHaveText('2 linhas · ↑ 1' + (dx ? ' · → 1' : ''))
      const box = (await frame.boundingBox())!
      const line = (await guide.boundingBox())!
      expect.soft(Math.abs(box.width - width)).toBeLessThan(1)
      expect.soft(Math.abs(box.height - height)).toBeLessThan(1)
      if (dx) expect(box.x).toBeGreaterThan(left + 20)
      else expect(box.x).toBeCloseTo(left, 0)
      expect.soft(Math.abs(line.x - column.x)).toBeLessThan(8)
      expect.soft(Math.abs(line.x + line.width - column.x - column.width)).toBeLessThan(8)
    }
    await page.keyboard.press('Escape')
    await page.mouse.up()
  }
  await checkDrag()
  await open(b)
  await menu.getByRole('menuitem', { name: 'Tamanho dos objetos…' }).click()
  await dialog.getByRole('spinbutton', { name: 'Largura' }).fill('120')
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(editor.locator('img.media-range-selected[width="120"]')).toHaveCount(2)
  await checkDrag()
})

test('altura digitada em seleção mista afeta só esse eixo do site e persiste junto com o texto formatado', async ({ page }) => {
  const { editor, a, b, menu, dialog, open, markdown } = await sample(page, 'mixed')
  await editor.press('Control+a')
  await open(a)
  await menu.getByRole('menuitem', { name: 'Tamanho dos objetos…' }).click()
  await expect(dialog.getByRole('button', { name: '25%' })).toHaveCount(0)
  const width = dialog.getByRole('spinbutton', { name: 'Largura' })
  await width.fill('215')
  await dialog.getByRole('spinbutton', { name: 'Altura' }).fill('180')
  await expect(width).toHaveValue('')
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  for (const item of [a, b]) await expect(item).toHaveAttribute('height', '180')
  await expect(page.locator('footer')).toContainText('3 objetos redimensionados.')
  await editor.press('Control+s')
  await expect.poll(markdown).toContain('data-width="460" data-height="240"')
  await expect(page.locator('webview')).toHaveCount(0)
  await page.reload()
  for (const item of [a, b]) await expect(item).toHaveAttribute('height', '180')
  await expect(editor.locator('strong')).toHaveText(['Texto', 'Guia'])
})
