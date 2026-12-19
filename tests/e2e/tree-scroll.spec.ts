import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { childNames, treeRow } from './tree'

async function seedBranches(page: Page) {
  await page.evaluate(async () => {
    const api = window.desktop
    const archive = await api.create('notebook', null, 'Arquivo longo')
    await api.move(archive.id, null, 0)
    const section = await api.create('notebook', archive.id, 'Seção única')
    const cards = await api.create('notebook', section.id, 'Fichas')
    for (let i = 1; i <= 20; i++) {
      await api.create('page', cards.id, 'Ficha ' + i, 'Texto da ficha ' + i)
    }
    for (let i = 1; i <= 8; i++) {
      await api.create('page', archive.id, 'Apêndice ' + i)
    }
    await api.setPreferences({ expanded: [archive.id, section.id] })
  })
  await page.reload()
  await treeRow(page, 'Ficha 1').waitFor()
  return {
    outer: page.getByRole('group', { name: 'Itens de Arquivo longo', exact: true }),
    middle: page.getByRole('group', { name: 'Itens de Seção única', exact: true }),
    inner: page.getByRole('group', { name: 'Itens de Fichas', exact: true }),
  }
}

const scrollTop = (locator: Locator) => locator.evaluate((el) => el.scrollTop)
const dimensions = (locator: Locator) => locator.evaluate((el) => ({
  height: el.clientHeight,
  content: el.scrollHeight,
}))

test('o ramo longo rola com a roda sem deslocar o caderno pai ou criar rolagem em um ramo curto', async ({ page }) => {
  const { outer, middle, inner } = await seedBranches(page)
  const first = treeRow(page, 'Ficha 1')
  const row = await first.boundingBox()
  const local = await dimensions(inner)
  expect(local.height).toBe(8 * row!.height)
  expect(local.content).toBeGreaterThan(local.height)
  const parent = await dimensions(outer)
  expect(parent.height).toBe(local.height)
  expect(parent.content).toBeGreaterThan(parent.height)
  const intermediate = await dimensions(middle)
  expect(intermediate.height).toBe(intermediate.content)

  const nextRoot = treeRow(page, 'Estudos')
  const nextRootY = (await nextRoot.boundingBox())!.y
  await first.hover()
  await page.mouse.wheel(0, 90)
  await expect.poll(() => scrollTop(inner)).toBeGreaterThan(0)
  expect(await scrollTop(outer)).toBe(0)
  expect((await nextRoot.boundingBox())!.y).toBe(nextRootY)

  await page.evaluate(async () => {
    const items = await window.desktop.list()
    const appendix = items.find((item) => item.name === 'Apêndice 8')!
    const projects = items.find((item) => item.name === 'Projetos')!
    await window.desktop.move(appendix.id, projects.id, 0)
  })
  await page.reload()
  const eightSiblings = await dimensions(outer)
  expect(eightSiblings.height).toBe(eightSiblings.content)
  expect(eightSiblings.height).toBeGreaterThan(8 * row!.height)
})

test('arrastar na borda compartilhada rola o grupo interno primeiro e transfere a rolagem ao pai', async ({ page }) => {
  const { outer, inner } = await seedBranches(page)
  const source = treeRow(page, 'Projetos')
  const transfer = await page.evaluateHandle(() => new DataTransfer())
  await source.dispatchEvent('dragstart', { dataTransfer: transfer })
  const rect = await outer.boundingBox()
  await page.evaluate(({ transfer, x, y }) => {
    document.elementFromPoint(x, y)!.dispatchEvent(new DragEvent('dragover', {
      bubbles: true, cancelable: true, dataTransfer: transfer, clientX: x, clientY: y,
    }))
  }, { transfer, x: rect!.x + 90, y: rect!.y + rect!.height - 3 })
  await expect.poll(() => scrollTop(inner)).toBeGreaterThan(0)
  expect(await scrollTop(outer)).toBe(0)
  await inner.evaluate((el) => { el.scrollTop = el.scrollHeight })
  await expect.poll(() => scrollTop(outer)).toBeGreaterThan(0)
  await source.dispatchEvent('dragend', { dataTransfer: transfer })
})

test('rolar o caderno sob o ponteiro parado atualiza a indicação e aceita a soltura na nova linha', async ({ page }) => {
  const { inner } = await seedBranches(page)
  const start = (await treeRow(page, 'Ficha 1').boundingBox())!
  const target = (await treeRow(page, 'Ficha 3').boundingBox())!
  const x = start.x + 90, y = target.y + 5
  await page.mouse.move(x, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, y, { steps: 6 })
  await page.mouse.move(x + 1, y)
  const hint = page.locator('.drop-hint')
  await expect(hint).toContainText('Antes de Ficha 3')
  // No new pointer movement between scrolling and releasing the button.
  await inner.evaluate((el, height) => el.scrollBy(0, height), target.height)
  await expect(hint).toContainText('Antes de Ficha 4')
  await expect(treeRow(page, 'Ficha 4')).toHaveClass(/above/)
  await page.mouse.up()
  await expect.poll(async () => (await childNames(page, 'Fichas')).slice(0, 4))
    .toEqual(['Ficha 2', 'Ficha 3', 'Ficha 1', 'Ficha 4'])
})

test('arrastar a última nota para antes de um caderno expandido preserva o destino perto da borda inferior', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const height = document.querySelector('.tree-scroll')!.clientHeight
    const row = document.querySelector('.tree-row')!.getBoundingClientRect().height
    for (let i = 0; i < height / row; i++) await api.create('notebook', null, 'Volume ' + i)
    const book = await api.create('notebook', null, 'Livro')
    await api.create('page', book.id, 'Rascunho')
    await api.create('page', book.id, 'Revisão')
    const chapters = await api.create('notebook', book.id, 'Capítulos')
    await api.create('page', chapters.id, 'Introdução')
    for (let i = 0; i < 6; i++) await api.create('notebook', null, 'Anexo ' + i)
    await api.setPreferences({ expanded: [book.id, chapters.id] })
  })
  await page.reload()
  const tree = page.getByRole('tree')
  const source = treeRow(page, 'Rascunho')
  const folder = treeRow(page, 'Capítulos')
  await treeRow(page, 'Introdução').evaluate(el => el.scrollIntoView({ block: 'center' }))
  await source.dragTo(treeRow(page, 'Livro'))
  const book = page.getByRole('group', { name: 'Itens de Livro', exact: true })
  const rows = book.locator(':scope > .tree-node > .tree-row .tree-name')
  await expect(rows).toHaveText(['Revisão', 'Capítulos', 'Rascunho'])

  const height = (await dimensions(tree)).height
  const start = (await source.boundingBox())!
  const x = start.x + 90
  await page.mouse.move(x, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(x + 10, start.y + start.height / 2, { steps: 3 })
  await page.mouse.move(x, start.y - start.height, { steps: 4 })
  const hint = page.locator('.drop-hint')
  await expect(hint).toBeVisible()
  expect((await dimensions(tree)).height).toBe(height)
  const y = await folder.evaluate(el => {
    const tree = el.closest('.tree-scroll')!
    const target = tree.getBoundingClientRect().bottom - 30
    tree.scrollTop += el.getBoundingClientRect().top + 5 - target
    return el.getBoundingClientRect().top + 5
  })
  await page.mouse.move(x, y)
  await page.mouse.move(x + 1, y)
  await expect(hint).toContainText('Antes de Capítulos')
  const top = await scrollTop(tree)
  // Stay beyond the edge scroll delay to catch an overly wide activation zone.
  await page.waitForTimeout(420)
  await expect(hint).toContainText('Antes de Capítulos')
  await page.mouse.up()
  expect(await scrollTop(tree)).toBe(top)
  await expect.poll(() => childNames(page, 'Livro')).toEqual(['Revisão', 'Rascunho', 'Capítulos'])
  await page.reload()
  await expect(rows).toHaveText(['Revisão', 'Rascunho', 'Capítulos'])
})

test('as setas revelam a linha, e F2 renomeia apenas o item com foco sem alterar o documento aberto', async ({ page }) => {
  const { inner } = await seedBranches(page)
  const row = (name: string) => treeRow(page, name)
  await row('Ficha 1').click()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toHaveText('Texto da ficha 1')
  await row('Ficha 2').click({ modifiers: ['Shift'] })
  await expect(page.getByRole('treeitem', { selected: true })).toHaveCount(2)
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowDown')
  const focused = row('Ficha 11')
  await expect(focused).toBeFocused()
  expect(await scrollTop(inner)).toBeGreaterThan(0)
  await expect(focused).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('F2')
  const dialog = page.getByRole('dialog', { name: 'Renomear', exact: true })
  await expect(dialog.getByLabel('Nome')).toHaveValue('Ficha 11')
  await dialog.getByLabel('Nome').fill('Ficha revisada')
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(row('Ficha revisada')).toBeFocused()
  await expect(row('Ficha 1')).toHaveAttribute('aria-selected', 'true')
  await expect(row('Ficha 2')).toHaveAttribute('aria-selected', 'true')
  await expect(editor).toHaveText('Texto da ficha 1')
  await editor.press('F2')
  await expect(dialog).toHaveCount(0)
  const archive = row('Arquivo longo')
  await archive.press('F2')
  await expect(dialog.getByLabel('Nome')).toHaveValue('Arquivo longo')
  await dialog.getByLabel('Nome').fill('Caderno revisado')
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(row('Caderno revisado')).toHaveAttribute('aria-expanded', 'true')
  await expect(editor).toHaveText('Texto da ficha 1')
  await row('Caderno revisado').click({ button: 'right' })
  const rename = page.getByRole('button', { name: 'Renomear', exact: true })
  await expect(rename).toHaveAttribute('aria-keyshortcuts', 'F2')
  await expect(rename.locator('kbd')).toHaveText('F2')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Ferramentas' }).click()
  await page.getByRole('button', { name: 'Atalhos de teclado' }).click()
  const help = page.getByRole('dialog', { name: 'Atalhos de teclado' })
  await expect(help.getByText('Renomear o item com foco na árvore de cadernos')).toBeVisible()
  await expect(help.getByText('F2', { exact: true })).toBeVisible()
})
