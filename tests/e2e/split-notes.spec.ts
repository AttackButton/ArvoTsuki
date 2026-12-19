import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow } from './tree'

const pane = (page: Page, id: number) => page.locator('article[data-pane="' + id + '"]')
const body = (page: Page, id: number) => pane(page, id).getByRole('textbox', { name: 'Conteúdo da nota' })
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })
const action = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true })
async function split(page: Page, name = 'Artigo 5º') {
  await tab(page, name).click({ button: 'right' })
  await action(page, 'Dividir aba').click()
  await action(page, 'Dividir à direita').click()
  await expect(pane(page, 1)).toBeVisible()
}
async function append(page: Page, area: Locator, text: string) {
  await area.press('Control+End')
  await page.keyboard.insertText(text)
  await expect(area).toContainText(text)
}

test('vistas da mesma nota editam e desfazem juntas com rolagem independente', async ({ page }) => {
  const id = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, Array.from({ length: 130 }, (_, i) => 'Parágrafo ' + i).join('\n\n'), (await api.readPage(id)).revision)
    return id
  })
  await page.reload()
  await split(page)
  const main = body(page, 0), side = body(page, 1)
  await append(page, side, 'final da divisão')
  await expect(main).toContainText('final da divisão')
  await expect.poll(() => pane(page, 1).evaluate(el => el.scrollTop)).toBeGreaterThan(1000)
  await expect.poll(() => pane(page, 0).evaluate(el => el.scrollTop)).toBe(0)
  await main.press('Control+Home')
  await page.keyboard.insertText('Começo da nota ')
  await expect(side).toContainText('Começo da nota')
  expect(await pane(page, 1).evaluate(el => el.scrollTop)).toBeGreaterThan(1000)
  await page.keyboard.press('Control+z')
  await expect(side).not.toContainText('Começo da nota')
  await side.press('Control+y')
  await expect(main).toContainText('Começo da nota')
  await side.press('Control+s')
  const saved = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
  await expect.poll(saved).toContain('Começo da nota')
  expect(await saved()).toContain('final da divisão')
  await side.press('Control+w')
  await expect(pane(page, 1)).toHaveCount(0)
  await expect(main).toContainText('final da divisão')
  await expect(tab(page, 'Artigo 5º')).toHaveAttribute('aria-selected', 'true')
  await page.reload()
  await expect(main).toContainText('Começo da nota')
  await expect(main).toContainText('final da divisão')
})

test('dividir uma aba inativa mantém a navegação e fechar todas pelo espaço livre preserva as abas', async ({ page }) => {
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  const article = tab(page, 'Artigo 5º'), project = tab(page, 'ArcoVerde')
  await expect(project).toHaveAttribute('aria-selected', 'true')
  await split(page)
  await expect(article.locator('[data-split-id="1"]')).toBeVisible()
  await expect(project).toHaveAttribute('aria-selected', 'true')
  await expect(body(page, 1)).toContainText('Direitos fundamentais')
  await expect(body(page, 0)).toContainText('Ideias')
  await append(page, body(page, 1), 'texto lateral')
  await expect(project).toHaveAttribute('aria-selected', 'true')
  await article.click()
  await expect(body(page, 0)).toContainText('texto lateral')
  await project.click()
  await expect(body(page, 0)).toContainText('Ideias')
  await expect(body(page, 1)).toContainText('texto lateral')
  const tabs = page.locator('.page-tabs')
  const size = (await tabs.boundingBox())!
  await tabs.click({ button: 'right', position: { x: size.width - 6, y: size.height / 2 } })
  await action(page, 'Fechar todas as divisões').click()
  await expect(pane(page, 1)).toHaveCount(0)
  await expect(article.locator('[data-split-id]')).toHaveCount(0)
  await expect(project).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab')).toHaveCount(2)
})

test('uma divisão continua aberta quando outra nota ocupa a aba de origem', async ({ page }) => {
  await split(page)
  await treeRow(page, 'ArcoVerde').click()
  await expect(body(page, 0)).toContainText('Ideias')
  await expect(tab(page, 'Artigo 5º')).toHaveCount(0)
  await append(page, body(page, 1), 'continua na divisão')
  await pane(page, 1).getByRole('button', { name: 'Abrir nas abas' }).click()
  await expect(body(page, 0)).toContainText('continua na divisão')
  await tab(page, 'ArcoVerde').click({ button: 'right' })
  await action(page, 'Fechar todas as divisões').click()
  await expect(pane(page, 1)).toHaveCount(0)
  await expect(page.getByRole('tab')).toHaveCount(2)
  await expect(tab(page, 'Artigo 5º')).toHaveAttribute('aria-selected', 'true')
})

test('o título ativa o editor no cursor anterior e só a seta abre a lista de abas', async ({ page }) => {
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await split(page)
  const main = body(page, 0), side = body(page, 1)
  const title = pane(page, 1).locator('.split-title')
  const selector = pane(page, 1).getByRole('combobox', { name: 'Trocar nota da divisão' })
  const arrow = (await selector.boundingBox())!
  const name = (await title.boundingBox())!
  expect(arrow.x).toBeGreaterThanOrEqual(name.x + name.width)
  expect(arrow.width).toBeLessThanOrEqual(28)
  await side.press('Control+End')
  await pane(page, 0).locator('.split-title').click()
  await expect(main).toBeFocused()
  const colors = () => pane(page, 1).locator('.split-focus').evaluate(el =>
    [getComputedStyle(el).backgroundColor, getComputedStyle(el.parentElement!).backgroundColor])
  const initial = await colors()
  await title.hover()
  expect(await colors()).toEqual(initial)
  await page.mouse.down()
  expect(await colors()).toEqual(initial)
  await page.mouse.up()
  await expect(side).toBeFocused()
  expect(await colors()).toEqual(initial)
  await expect(pane(page, 1)).toHaveAttribute('data-pane-active', 'true')
  await page.keyboard.insertText(' fim da divisão')
  await expect(side).toHaveText(/fim da divisão$/)
  await expect(main).not.toContainText('fim da divisão')
  await expect(tab(page, 'ArcoVerde')).toHaveAttribute('aria-selected', 'true')
  await selector.click()
  await expect(selector.locator('option:checked')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(selector).toBeFocused()
  await pane(page, 0).locator('.split-label').click()
  await expect(main).toBeFocused()
  await pane(page, 1).locator('.split-focus').press('Enter')
  await expect(side).toBeFocused()
})

test('a lista de abas da divisão cabe na borda direita, abre acima ou abaixo e permite alcançar a última nota', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const ids = [id]
    for (let i = 1; i <= 14; i++) {
      const name = 'Referência ' + i + ' com um título bem mais longo que a largura disponível no painel'
      ids.push((await api.create('page', null, name, 'Texto de referência ' + i)).id)
    }
    await api.setPreferences({ openPageIds: ids, lastPageId: id })
  })
  await page.reload()
  await split(page)
  await pane(page, 1).getByRole('button', { name: 'Dividir painel' }).click()
  await page.getByRole('button', { name: 'Dividir abaixo' }).click()
  await expect(pane(page, 2)).toBeVisible()
  await page.setViewportSize({ width: 725, height: 490 })
  for (const id of [1, 2]) {
    const selector = pane(page, id).getByRole('combobox', { name: 'Trocar nota da divisão' })
    await selector.click()
    const selected = selector.locator('option:checked')
    await expect(selected).toBeFocused()
    await expect(selected).toBeInViewport({ ratio: 1 })
    const anchor = (await selector.boundingBox())!
    const row = (await selected.boundingBox())!
    expect(row.x).toBeLessThan(anchor.x)
    expect(row.x + row.width).toBeGreaterThan(anchor.x)
    expect(row.x + row.width).toBeLessThan(725 - 8)
    if (id === 1) expect(row.y).toBeGreaterThan(anchor.y + anchor.height)
    else expect(row.y + row.height).toBeLessThan(anchor.y)
    await page.keyboard.press('End')
    const last = selector.locator('option').last()
    await expect(last).toBeFocused()
    await expect(last).toBeInViewport({ ratio: 1 })
    await page.keyboard.press(id === 1 ? 'Escape' : 'Enter')
  }
  await expect(body(page, 2)).toContainText('Texto de referência 14')
  await expect(body(page, 1)).toContainText('Direitos fundamentais')
  await expect(tab(page, 'Artigo 5º')).toHaveAttribute('aria-selected', 'true')
})

test('o seletor da divisão troca a nota no lugar, com o modo de leitura compartilhado', async ({ page }) => {
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await split(page, 'ArcoVerde')
  const selector = pane(page, 1).getByRole('combobox', { name: 'Trocar nota da divisão' })
  await selector.selectOption({ label: 'Artigo 5º' })
  await expect(body(page, 1)).toContainText('Direitos fundamentais')
  await expect(body(page, 0)).toContainText('Ideias')
  await expect(tab(page, 'Artigo 5º').locator('.tab-split')).toHaveCount(1)
  await body(page, 1).press('Control+Shift+m')
  await expect(body(page, 1)).toHaveAttribute('aria-readonly', 'true')
  await expect(body(page, 0)).toHaveAttribute('aria-readonly', 'false')
  await tab(page, 'Artigo 5º').click()
  await expect(body(page, 0)).toHaveAttribute('aria-readonly', 'true')
  await body(page, 0).press('Control+Shift+m')
  await expect(body(page, 1)).toHaveAttribute('aria-readonly', 'false')
})

test('um conflito de gravação na divisão mantém a edição recuperável sem alterar o original', async ({ page, dataDir }) => {
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await split(page)
  const id = await page.evaluate(async () => (await window.desktop.list()).find(n => n.name === 'Artigo 5º')!.id)
  const path = join(dataDir, 'pages', id + '.md')
  await writeFile(path, 'Texto alterado no disco\n')
  await body(page, 1).fill('Rascunho da divisão')
  await tab(page, 'ArcoVerde').click({ button: 'right' })
  await action(page, 'Fechar todas as divisões').click()
  const recovery = page.getByRole('button', { name: 'Salvar cópia' })
  await expect(recovery).toBeVisible()
  await expect(body(page, 1)).toHaveText('Rascunho da divisão')
  await recovery.click()
  await expect(tab(page, 'Artigo 5º (cópia)')).toHaveAttribute('aria-selected', 'true')
  await expect(body(page, 0)).toHaveText('Rascunho da divisão')
  await expect(pane(page, 1)).toHaveCount(0)
  await expect(tab(page, 'ArcoVerde')).toBeVisible()
  expect(await readFile(path, 'utf8')).toBe('Texto alterado no disco\n')
})

test('botão direito no título da divisão revela a aba de origem inclusive se ela já estiver ativa e fora da faixa', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const ids = [id]
    for (let n = 0; n < 12; n++) ids.push((await api.create('page', null, 'Material de referência ' + n, 'Exemplo')).id)
    await api.setPreferences({ openPageIds: ids, lastPageId: id })
  })
  await page.reload()
  const original = tab(page, 'Artigo 5º')
  const strip = page.locator('.page-tabs')
  await split(page)
  const menu = page.getByRole('group', { name: 'Dividir painel', exact: true })
  const go = async () => {
    await pane(page, 1).locator('.split-title').click({ button: 'right' })
    await menu.getByRole('button', { name: 'Ir para a aba de origem', exact: true }).click()
    await expect(original).toHaveAttribute('aria-selected', 'true')
    await expect(original).toBeInViewport({ ratio: 0.98 })
    await expect(page.locator('article[data-pane]')).toHaveCount(2)
    await expect(page.getByRole('tab')).toHaveCount(13)
  }
  await tab(page, 'Material de referência 11').click()
  await expect(body(page, 0)).toHaveText('Exemplo')
  await go()
  await strip.evaluate(el => { el.scrollLeft = el.scrollWidth })
  await expect(original).not.toBeInViewport()
  await go()
  await original.click({ button: 'middle' })
  await expect(original).toHaveCount(0)
  await pane(page, 1).locator('.split-title').click({ button: 'right' })
  await menu.getByRole('button', { name: 'Abrir nas abas', exact: true }).click()
  await expect(original).toHaveAttribute('aria-selected', 'true')
  await expect(original).toBeInViewport({ ratio: 0.98 })
  await expect(body(page, 1)).toContainText('Direitos fundamentais')
})

test('fechar pela aba inativa preserva as divisões de outra nota de mesmo nome e as duas abas', async ({ page }) => {
  const [first, second] = await page.evaluate(async () => {
    const api = window.desktop
    const a = await api.create('page', null, 'Roteiro', 'Primeiro roteiro')
    const b = await api.create('page', null, 'Roteiro', 'Segundo roteiro')
    await api.setPreferences({ openPageIds: [a.id, b.id], lastPageId: b.id })
    return [a.id, b.id]
  })
  await page.reload()
  const a = page.locator('#page-tab-' + first), b = page.locator('#page-tab-' + second)
  for (const [index, source] of [a, b, a].entries()) {
    await source.click({ button: 'right' })
    await action(page, 'Dividir aba').click()
    await action(page, 'Dividir à direita').click()
    await expect(body(page, index + 1)).toContainText(source === a ? 'Primeiro' : 'Segundo')
  }
  await append(page, body(page, 3), 'texto salvo')
  await a.click({ button: 'right' })
  await action(page, 'Fechar divisões desta nota').press('Enter')
  await expect(pane(page, 1)).toHaveCount(0)
  await expect(pane(page, 3)).toHaveCount(0)
  await expect(body(page, 2)).toContainText('Segundo roteiro')
  await expect(b).toHaveAttribute('aria-selected', 'true')
  await expect(b.locator('[data-split-id="2"]')).toBeVisible()
  await expect(a.locator('.tab-split')).toHaveCount(0)
  await expect(page.getByRole('tab')).toHaveCount(2)
  expect(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, first)).toContain('texto salvo')
  await a.click({ button: 'right' })
  await expect(action(page, 'Fechar divisões desta nota')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await pane(page, 0).locator('.split-header').click({ button: 'right' })
  await page.getByRole('button', { name: 'Fechar divisões desta nota', exact: true }).click()
  await expect(pane(page, 2)).toHaveCount(0)
  await expect(body(page, 0)).toContainText('Segundo roteiro')
})

test('fechar outras divisões da nota mantém o painel clicado, a rolagem e as demais notas', async ({ page }) => {
  const id = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const text = Array.from({ length: 150 }, (_, i) => 'Trecho ' + i).join('\n\n')
    await api.savePage(id, text, (await api.readPage(id)).revision)
    return id
  })
  await page.reload()
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await split(page)
  const menu = page.getByRole('group', { name: 'Dividir painel', exact: true })
  const others = menu.getByRole('button', { name: 'Fechar outras divisões desta nota', exact: true })
  await pane(page, 1).locator('.split-header').click({ button: 'right' })
  await expect(others).toHaveCount(0)
  await menu.getByRole('button', { name: 'Dividir abaixo' }).click()
  await expect(pane(page, 2)).toBeVisible()
  await split(page, 'ArcoVerde')
  await expect(body(page, 3)).toContainText('Ideias')
  await pane(page, 1).locator('.split-header').click({ button: 'right' })
  await menu.getByRole('button', { name: 'Dividir à direita' }).click()
  await expect(pane(page, 4)).toBeVisible()
  await pane(page, 2).evaluate(el => { el.scrollTop = 900 })
  await append(page, body(page, 4), 'trecho revisado')
  // A locator click scrolls the sticky header into the middle of the pane.
  // Click its visible location as a user would, without scrolling the page.
  const title = (await pane(page, 2).locator('.split-title').boundingBox())!
  await page.mouse.click(title.x + 12, title.y + title.height / 2, { button: 'right' })
  await others.click()
  await expect(pane(page, 1)).toHaveCount(0)
  await expect(pane(page, 4)).toHaveCount(0)
  await expect(body(page, 2)).toContainText('trecho revisado')
  await expect(body(page, 2)).toBeFocused()
  expect(await pane(page, 2).evaluate(el => el.scrollTop)).toBe(900)
  await expect(body(page, 3)).toContainText('Ideias')
  await expect(tab(page, 'ArcoVerde')).toHaveAttribute('aria-selected', 'true')
  await expect(tab(page, 'Artigo 5º').locator('.tab-split')).toHaveCount(1)
  expect(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).toContain('trecho revisado')
  await pane(page, 2).locator('.split-title').click({ button: 'right' })
  await expect(menu).toBeVisible()
  await expect(others).toHaveCount(0)
  await expect(menu.getByRole('button', { name: 'Fechar todas as divisões' })).toBeVisible()
})
