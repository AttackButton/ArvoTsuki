import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { openTreeNoteInNewTab } from './tree'

function menus(page: Page) {
  const main = page.getByRole('menu', { name: 'Menu de abas', exact: true })
  const open = main.getByRole('menuitem', { name: /^Abas abertas/ })
  const list = page.getByRole('menu', { name: 'Abas abertas', exact: true })
  return {
    toggle: page.getByRole('button', { name: 'Menu de abas', exact: true }),
    main, open, list, rows: list.getByRole('menuitem'), current: list.locator('[aria-current="page"]'),
  }
}

async function expectSideMenu(page: Page) {
  const { main, list } = menus(page)
  await expect(main).toBeInViewport({ ratio: 1 })
  await expect(list).toBeInViewport({ ratio: 1 })
  const parent = (await main.boundingBox())!
  const child = (await list.boundingBox())!
  expect(child.x >= parent.x + parent.width || child.x + child.width <= parent.x).toBe(true)
}

test('o hover em Abas abertas preserva a aba ativa e permite alcançar a última aba fora da faixa', async ({ page }) => {
  await page.setViewportSize({ width: 1150, height: 640 })
  await page.evaluate(async () => {
    const api = window.desktop
    const items = await api.list()
    const folder = items.find(item => item.name === 'Projetos')!
    const ids = [items.find(item => item.name === 'Artigo 5º')!.id]
    for (let n = 20; n > 0; n--) {
      const note = await api.create('page', folder.id, 'Capítulo ' + n, 'Notas do capítulo ' + n)
      ids.push(note.id)
    }
    await api.setPreferences({ openPageIds: ids, lastPageId: ids[0] })
  })
  await page.reload()
  const tabs = page.getByRole('tab')
  await expect(tabs).toHaveCount(21)
  await expect(tabs.last()).not.toBeInViewport()
  const titles = await tabs.evaluateAll(nodes => nodes.map(node => node.getAttribute('title')))
  const paths = ['Estudos / Direito / Constitucional / Artigo 5º',
    ...Array.from({ length: 20 }, (_, index) => 'Projetos / Capítulo ' + (20 - index))]
  await tabs.nth(1).click({ button: 'right' })
  const { main, open, list, rows, current } = menus(page)
  await open.hover()
  await expectSideMenu(page)
  await expect(rows).toHaveCount(paths.length)
  expect(await rows.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')))).toEqual(paths)
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
  await expect(current).toHaveAccessibleName(paths[0]!)
  await expect(current.locator('.tree-current-icon')).toBeVisible()
  await expect(list.locator('.tree-current-icon')).toHaveCount(1)
  const neutral = await rows.nth(2).evaluate(row => getComputedStyle(row).backgroundColor)
  await expect(current).not.toHaveCSS('background-color', neutral)
  await rows.last().click()
  await expect(main).toBeHidden()
  await expect(list).toBeHidden()
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true')
  await expect(tabs.last()).toBeInViewport({ ratio: 0.98 })
  await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' })).toHaveText('Notas do capítulo 1')
  expect(await tabs.evaluateAll(nodes => nodes.map(node => node.getAttribute('title')))).toEqual(titles)
  await tabs.last().click({ button: 'right' })
  await open.hover()
  await expect(current).toHaveAccessibleName(paths.at(-1)!)
  await expect(current).toBeInViewport({ ratio: 0.98 })
  await page.keyboard.press('Escape')
  await expect(open).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(tabs.last()).toBeFocused()
})

test('o painel aberto junto à borda direita distingue homônimas e respeita a preferência do símbolo', async ({ page }) => {
  await page.setViewportSize({ width: 850, height: 610 })
  await page.evaluate(async () => {
    const api = window.desktop
    const folder = (await api.list()).find(item => item.name === 'Projetos')!
    const first = await api.create('page', folder.id, 'Revisão', 'Primeiro rascunho')
    const second = await api.create('page', folder.id, 'Revisão', 'Segundo rascunho')
    await api.setPreferences({ openPageIds: [second.id, first.id], lastPageId: first.id, showCurrentPageIcon: false })
  })
  await page.reload()
  const { toggle, open, rows, current, list } = menus(page)
  await expect(page.getByRole('tab').first()).toHaveAttribute('title', 'Projetos › Revisão (2/2)')
  await toggle.click()
  await open.click()
  await expectSideMenu(page)
  await expect(rows).toHaveCount(2)
  await expect(current).toHaveAccessibleName('Projetos / Revisão (1/2)')
  await expect(list.locator('.tree-current-icon')).toHaveCount(0)
  await expect(rows.first()).toHaveAccessibleName('Projetos / Revisão (2/2)')
  await rows.first().click()
  await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' })).toHaveText('Segundo rascunho')
  await expect(page.getByRole('tab').first()).toHaveAttribute('aria-selected', 'true')
})

test('o teclado entra na aba ativa, volta ao menu principal e alterna entre abas abertas', async ({ page }) => {
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  const { toggle, main, open, list, rows, current } = menus(page)
  await toggle.press('ArrowDown')
  await open.press('ArrowRight')
  await expect(current).toBeFocused()
  await expect(current).toHaveAccessibleName('Projetos / ArcoVerde')
  await page.keyboard.press('ArrowUp')
  await expect(rows.first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(list).toBeHidden()
  await expect(open).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(current).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(open).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(main).toBeHidden()
  await expect(toggle).toBeFocused()
  await toggle.press('ArrowDown')
  await open.press('ArrowRight')
  await page.keyboard.press('Home')
  await expect(rows.first()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Artigo 5º')
  await expect(main).toBeHidden()
  await expect(list).toBeHidden()
})

test('sem abas abertas, a lista fica desativada e a última aba fechada continua disponível', async ({ page }) => {
  const { toggle, open, main, list } = menus(page)
  await page.getByRole('tab').click({ button: 'middle' })
  await expect(page.getByRole('tab')).toHaveCount(0)
  await toggle.click()
  await expect(open).toBeDisabled()
  await expect(list).toBeHidden()
  await main.getByRole('menuitem', { name: 'Reabrir última aba fechada' }).click()
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Artigo 5º')
})
