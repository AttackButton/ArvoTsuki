import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

async function openScrollableWorkspace(page: Page) {
  await page.setViewportSize({ width: 850, height: 600 })
  await page.evaluate(async () => {
    const api = window.desktop
    const folder = (await api.list()).find(item => item.name === 'Projetos')!
    const text = ['<p data-indent="14">Linha com recuo longo</p>',
      ...Array.from({ length: 40 }, (_, i) => 'Parágrafo ' + i)].join('\n\n')
    const ids = []
    for (let i = 1; i <= 10; i++) {
      const note = await api.create('page', folder.id, 'Documento ' + i, i === 1 ? text : '')
      ids.push(note.id)
    }
    await api.setPreferences({ openPageIds: ids, lastPageId: ids[0], pageWidth: 320 })
  })
  await page.mouse.move(1, 1)
  await page.reload()
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Documento 1')
  return {
    tree: page.getByRole('tree'),
    branch: page.getByRole('group', { name: 'Itens de Projetos' }),
    toolbar: page.getByRole('toolbar', { name: 'Formatação' }),
    tabs: page.locator('.tab-scrollbar'),
    paper: page.locator('.paper-scroll'),
    reading: page.getByRole('region', { name: 'Rolagem horizontal da nota' }),
  }
}

// scrollbar-color lists the thumb first. Check its alpha without pinning the theme's RGB values.
async function expectThumb(element: Locator, visible: boolean) {
  const transparent = /^(?:rgba\([^)]+, 0\)|color\([^)]+ \/ 0\)|transparent) /
  await expect(element).not.toHaveCSS('scrollbar-color', 'auto')
  if (visible) await expect(element).not.toHaveCSS('scrollbar-color', transparent)
  else await expect(element).toHaveCSS('scrollbar-color', transparent)
}

test('o painel e a barra de ferramentas revelam a rolagem sem deslocar o conteúdo e a nota mantém a referência vertical', async ({ page }) => {
  const { tree, branch, toolbar, paper, reading } = await openScrollableWorkspace(page)
  for (const area of [tree, branch, paper]) {
    await expect.poll(() => area.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  }
  expect(await toolbar.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  const dimensions = async () => [
    await tree.evaluate(el => el.clientWidth),
    await branch.evaluate(el => el.clientWidth),
    await toolbar.evaluate(el => el.clientHeight),
  ]
  const initial = await dimensions()
  await expectThumb(tree, false)
  await expectThumb(branch, false)
  await expectThumb(toolbar, false)
  await expectThumb(paper, true)
  await expect(reading).toBeInViewport()
  await expectThumb(reading, false)
  const normal = await paper.evaluate(el => getComputedStyle(el).scrollbarColor)
  const bounds = (await paper.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width - 4, bounds.y + 35)
  await expect(paper).not.toHaveCSS('scrollbar-color', normal)
  await expectThumb(reading, true)

  await page.getByRole('heading', { name: 'Cadernos', exact: true }).hover()
  await expectThumb(tree, true)
  await expectThumb(branch, true)
  await expectThumb(reading, false)
  await expect(paper).toHaveCSS('scrollbar-color', normal)
  await expectThumb(toolbar, false)
  expect(await dimensions()).toEqual(initial)

  await toolbar.hover()
  await expectThumb(toolbar, true)
  await expectThumb(tree, false)
  await expectThumb(branch, false)
  await expectThumb(paper, true)
  expect(await dimensions()).toEqual(initial)
  await page.mouse.move(1, 1)
  await expectThumb(toolbar, false)
})

test('o teclado revela as barras com foco e a preferência de movimento reduzido evita transições', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { tree, branch, toolbar, tabs, reading } = await openScrollableWorkspace(page)
  for (const element of [tree, branch, toolbar, tabs, reading])
    await expect(element).toHaveCSS('transition-duration', '0s')
  await tree.press('ArrowDown')
  await expectThumb(tree, true)
  await expectThumb(branch, true)
  await page.getByRole('tab', { selected: true }).focus()
  await expect(tabs).toHaveCSS('opacity', '1')
  await expectThumb(tree, false)
  await reading.focus()
  await expectThumb(reading, true)
  await expect(tabs).toHaveCSS('opacity', '0')
})

test('as preferências de ocultação do painel e das barras horizontais são independentes e persistem', async ({ page }) => {
  const { tree, branch, toolbar, tabs, paper, reading } = await openScrollableWorkspace(page)
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  const library = dialog.getByRole('checkbox', { name: 'Ocultar automaticamente as barras do painel de cadernos' })
  const horizontal = dialog.getByRole('checkbox', { name: 'Ocultar automaticamente as barras horizontais' })
  async function settings() {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    await dialog.getByRole('searchbox').fill('barras')
  }
  async function save() {
    await dialog.getByRole('button', { name: 'Salvar' }).click()
    await expect(dialog).toBeHidden()
    await page.mouse.move(1, 1)
  }

  await settings()
  await expect(library).toBeChecked()
  await expect(horizontal).toBeChecked()
  await library.uncheck()
  await save()
  await expectThumb(tree, true)
  await expectThumb(branch, true)
  await expectThumb(toolbar, false)
  await expect(tabs).toHaveCSS('opacity', '0')
  await expectThumb(reading, false)
  await expectThumb(paper, true)

  await page.reload()
  await settings()
  await expect(library).not.toBeChecked()
  await expect(horizontal).toBeChecked()
  await library.check()
  await horizontal.uncheck()
  await save()
  await page.reload()
  await expectThumb(tree, false)
  await expectThumb(branch, false)
  await expectThumb(toolbar, true)
  await expect(tabs).toBeVisible()
  await expect(tabs).toHaveCSS('opacity', '1')
  await expectThumb(reading, true)
  await expectThumb(paper, true)
})
