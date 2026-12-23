import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { childNames, treeRow } from './tree'

async function seed(page: Page, position: number, autoHide = true) {
  await page.evaluate(async ({ position, autoHide }) => {
    const api = window.desktop
    const archive = await api.create('notebook', null, 'Arquivo')
    const cards = await api.create('notebook', archive.id, 'Fichas')
    for (let i = 1; i <= 16; i++) await api.create(i === 4 ? 'notebook' : 'page', cards.id, 'Ficha ' + i)
    for (let i = 1; i <= 10; i++) await api.create('page', archive.id, 'Anexo ' + i)
    await api.move(cards.id, archive.id, position)
    for (let i = 1; i <= 48; i++) await api.create('notebook', null, 'Volume ' + i)
    await api.move(archive.id, null, 24)
    await api.setPreferences({ expanded: [archive.id, cards.id], autoHideLibraryScrollbars: autoHide })
  }, { position, autoHide })
  await page.reload()
  return page.getByRole('group', { name: 'Itens de Fichas', exact: true })
}

async function drag(page: Page, source: string, x: number, y: number) {
  const start = (await treeRow(page, source).boundingBox())!
  await page.mouse.move(x, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, y, { steps: 6 })
}

for (const top of [true, false]) test('soltar ' + (top ? 'um caderno no topo' : 'uma nota no fim') +
  ' do ramo preserva a linha parcialmente visível e as barras da árvore', async ({ page }) => {
  const branch = await seed(page, 5, top)
  const point = await branch.evaluate((inner, top) => {
    const parent = inner.parentElement!.closest<HTMLElement>('.tree-branch-scroll')!
    const root = parent.closest<HTMLElement>('.tree-scroll')!
    inner.scrollTop = top ? 0 : inner.scrollHeight
    parent.scrollTop += inner.getBoundingClientRect().top - parent.getBoundingClientRect().top
    const tree = root.getBoundingClientRect()
    const edge = top ? tree.top : tree.bottom
    // Clip all but eight pixels of the first or last row at the shared edge.
    const rows = inner.querySelectorAll('.tree-row')
    const row = rows[top ? 0 : rows.length - 1]
    const bounds = row.getBoundingClientRect()
    root.scrollTop += (top ? bounds.bottom - 8 : bounds.top + 8) - edge
    const clipped = row.getBoundingClientRect()
    return { x: bounds.left + 100, y: edge + (top ? 3 : -3),
      visible: Math.min(clipped.bottom, tree.bottom) - Math.max(clipped.top, tree.top) }
  }, top)
  expect(Math.abs(point.visible - 8)).toBeLessThan(1)
  const ports = () => branch.evaluate(inner => {
    const parent = inner.parentElement!.closest<HTMLElement>('.tree-branch-scroll')!
    return [parent.closest('.tree-scroll')!, parent, inner].map(port => {
      const style = getComputedStyle(port)
      return { scroll: port.scrollTop, overflow: style.overflowY, width: style.scrollbarWidth,
        thumb: style.scrollbarColor, extent: port.scrollHeight - port.clientHeight }
    })
  })
  const initial = await ports()
  for (const port of initial.slice(0, 2)) {
    expect(port.scroll).toBeGreaterThan(0)
    expect(port.scroll).toBeLessThan(port.extent)
  }
  const names = await childNames(page, 'Fichas')
  const source = top ? 'Ficha 4' : 'Ficha 13'
  const target = top ? 'Ficha 1' : 'Ficha 16'
  const expected = names.filter(name => name !== source)
  expected.splice(expected.indexOf(target) + Number(top), 0, source)
  // Pause on the first fully visible row, outside the scrolling zone.
  await drag(page, source, point.x, point.y + (top ? 33 : -33))
  const hint = page.locator('.drop-hint')
  const label = top ? 'Depois de Ficha 2' : 'Antes de Ficha 15'
  await expect(hint).toContainText(label)
  await page.waitForTimeout(3100)
  const current = await ports()
  expect(current.map(port => port.scroll)).toEqual(initial.map(port => port.scroll))
  for (const port of current) {
    expect(port.extent).toBeGreaterThan(0)
    expect(port.overflow).toMatch(/auto|scroll/)
    expect(port.width).not.toBe('none')
    expect(port.thumb).not.toMatch(/^(?:rgba\([^)]+, 0\)|color\([^)]+ \/ 0\)|transparent) /)
  }
  await expect(hint).toContainText(label)
  // Enter the zone and release immediately, with no intervening locator queries.
  await page.mouse.move(point.x, point.y)
  await page.mouse.up()
  await expect.poll(() => childNames(page, 'Fichas')).toEqual(expected)
  await page.reload()
  await expect(branch.locator(':scope > .tree-node > .tree-row .tree-name')).toHaveText(expected)
})

for (const top of [true, false]) test('arraste contínuo ' + (top ? 'para cima' : 'para baixo') +
  ' passa do filho ao pai e à raiz com uma pausa entre listas e para ao recuar', async ({ page }) => {
  // Leave one row to scroll in the parent before handing off to the root.
  const branch = await seed(page, top ? 0 : 9)
  const direction = top ? -1 : 1
  const point = await branch.evaluate((inner, top) => {
    const parent = inner.parentElement!.closest<HTMLElement>('.tree-branch-scroll')!
    const root = parent.closest<HTMLElement>('.tree-scroll')!
    const edge = (el: Element) => el.getBoundingClientRect()[top ? 'top' : 'bottom']
    const height = inner.querySelector('.tree-row')!.getBoundingClientRect().height
    inner.scrollTop = top ? height : inner.scrollHeight - inner.clientHeight - height
    parent.scrollTop += edge(inner) - edge(parent)
    root.scrollTop += edge(parent) - edge(root)
    return { x: inner.getBoundingClientRect().left + 100, y: edge(root) + (top ? 2 : -2), root: root.scrollTop }
  }, top)
  // Measure the transitions in the renderer, not through Playwright polling latency.
  const trace = await branch.evaluateHandle(inner => {
    const parent = inner.parentElement!.closest<HTMLElement>('.tree-branch-scroll')!
    const root = parent.closest<HTMLElement>('.tree-scroll')!
    return [inner, parent, root].map(port => {
      const times: number[] = []
      let last = port.scrollTop
      port.addEventListener('scroll', () => {
        if (last !== port.scrollTop) times.push(performance.now())
        last = port.scrollTop
      })
      return times
    })
  })
  const source = top ? 'Ficha 4' : 'Ficha 13'
  await drag(page, source, point.x, point.y)
  const root = page.getByRole('tree')
  const offset = () => root.evaluate(el => el.scrollTop)
  await expect.poll(async () => direction * (await offset() - point.root),
    { intervals: [16, 32], timeout: 10000 }).toBeGreaterThan(8)
  await page.mouse.move(point.x, point.y - direction * 140)
  const stopped = await offset()
  await page.waitForTimeout(550)
  expect(await offset()).toBe(stopped)
  const [child, parent, tree] = await trace.jsonValue()
  expect(child.length).toBeGreaterThan(2)
  expect(parent.length).toBeGreaterThan(2)
  expect(parent[0] - child.at(-1)!).toBeGreaterThan(200)
  expect(tree[0] - parent.at(-1)!).toBeGreaterThan(200)

  const target = (await treeRow(page, top ? 'Ficha 1' : 'Ficha 16').boundingBox())!
  await page.mouse.move(point.x, target.y + (top ? 5 : target.height - 5))
  await expect(page.locator('.drop-hint')).toContainText(top ? 'Antes de Ficha 1' : 'Depois de Ficha 16')
  await page.mouse.up()
  await expect.poll(async () => (await childNames(page, 'Fichas')).at(top ? 0 : -1)).toBe(source)
})

test('atingir o fim do filho no meio do painel não desloca o pai nem a raiz', async ({ page }) => {
  const branch = await seed(page, 5)
  const point = await branch.evaluate(inner => {
    const parent = inner.parentElement!.closest<HTMLElement>('.tree-branch-scroll')!
    const root = parent.closest<HTMLElement>('.tree-scroll')!
    const end = inner.scrollHeight - inner.clientHeight
    inner.scrollTop = end - 32
    parent.scrollTop += inner.getBoundingClientRect().bottom - parent.getBoundingClientRect().bottom + 48
    root.scrollTop += inner.getBoundingClientRect().bottom - root.getBoundingClientRect().bottom + 48
    const box = inner.getBoundingClientRect()
    return { x: box.left + 100, y: box.bottom - 2, end, outer: [parent.scrollTop, root.scrollTop] }
  })
  await drag(page, 'Ficha 13', point.x, point.y)
  await expect.poll(async () => Math.abs(await branch.evaluate(el => el.scrollTop) - point.end)).toBeLessThan(1)
  await page.waitForTimeout(850)
  expect(await branch.evaluate(inner => [
    inner.parentElement!.closest('.tree-branch-scroll')!.scrollTop, inner.closest('.tree-scroll')!.scrollTop,
  ])).toEqual(point.outer)
  await expect(page.locator('.drop-hint')).toContainText('Depois de Ficha 16')
  await page.mouse.up()
  await expect.poll(async () => (await childNames(page, 'Fichas')).at(-1)).toBe('Ficha 13')
})

for (const top of [true, false]) test('arrastar até ' + (top ? 'Conteúdo e acima' : 'a Lixeira e abaixo') +
  ' ou na margem da nota rola a raiz sem oferecer um destino fora da árvore', async ({ page }) => {
  await seed(page, 5)
  await page.locator('.paper-scroll .paper').waitFor()
  const source = top ? 'Volume 16' : 'Volume 32'
  await treeRow(page, source).evaluate(el => el.scrollIntoView({ block: 'center' }))
  const order = () => page.evaluate(() => window.desktop.list())
  const before = await order()
  const tree = page.locator('.tree-scroll')
  const offset = () => tree.evaluate(el => el.scrollTop)
  const point = await tree.evaluate((el, top) => {
    const box = el.getBoundingClientRect()
    const middle = (selector: string) => {
      const rect = document.querySelector(selector)!.getBoundingClientRect()
      return rect.top + rect.height / 2
    }
    return {
      x: box.left + 90, y: top ? box.top + 20 : box.bottom - 20,
      control: middle(top ? '.tree-label' : '.library-bottom'),
      beyond: middle(top ? '.library-actions' : '.library-foot'),
      paper: document.querySelector('.paper-scroll .paper')!.getBoundingClientRect().left,
      right: box.right,
    }
  }, top)
  expect(point.paper - 5).toBeGreaterThan(point.right)
  const direction = top ? -1 : 1
  async function expectMotion(x: number, y: number) {
    await page.mouse.move(x, y)
    const from = await offset()
    await expect.poll(async () => direction * (await offset() - from), { intervals: [32] }).toBeGreaterThan(5)
  }
  await drag(page, source, point.x, point.y)
  await expectMotion(point.x, point.y)
  await expectMotion(point.paper - 5, point.y)
  await expect(page.locator('.drop-hint, .tree-insertion')).toHaveCount(0)
  await page.mouse.move(point.paper + 5, point.y)
  const stopped = await offset()
  await page.waitForTimeout(550)
  expect(await offset()).toBe(stopped)
  await expectMotion(point.x, point.control)
  await expectMotion(point.x, point.beyond)
  const controls = top
    ? ['Arquivo', 'Editar', 'Exibir'].map(name => page.locator('.menubar nav').getByText(name, { exact: true }))
    : [page.locator('.statusbar .save-state'), page.locator('.statusbar').getByText(/\d+ palavras/)]
  for (const control of controls) {
    const rect = (await control.boundingBox())!
    await expectMotion(rect.x + rect.width / 2, rect.y + rect.height / 2)
    await expect(page.locator('.drop-hint, .tree-insertion')).toHaveCount(0)
  }
  const remaining = () => tree.evaluate((el, top) =>
    top ? el.scrollTop : el.scrollHeight - el.clientHeight - el.scrollTop, top)
  await expect.poll(remaining, { timeout: 10000 }).toBeLessThan(1)
  const limit = await offset()
  await page.waitForTimeout(500)
  expect(await offset()).toBe(limit)
  await expect(page.locator('.drop-hint, .tree-insertion')).toHaveCount(0)
  await page.mouse.up()
  await expect(page.locator('.tree-drag-preview')).toHaveCount(0)
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.reload()
  expect(await order()).toEqual(before)
})
