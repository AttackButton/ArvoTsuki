import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

const opened = ['Tópico 10', 'Árvore', 'Zebra', 'Tópico 2', 'Caderno', 'Ética']
const byParent = ['Tópico 10', 'Tópico 2', 'Árvore', 'Ética', 'Zebra', 'Caderno']
const byRoot = ['Tópico 10', 'Tópico 2', 'Zebra', 'Caderno', 'Árvore', 'Ética']
const alphabetical = ['Árvore', 'Caderno', 'Ética', 'Tópico 2', 'Tópico 10', 'Zebra']

async function openTestTabs(page: Page) {
  await page.evaluate(async names => {
    const api = window.desktop
    const tree = await api.list()
    const projects = tree.find(item => item.name === 'Projetos')!
    const studies = tree.find(item => item.name === 'Estudos')!
    const first = await api.create('notebook', projects.id, 'Aulas')
    const second = await api.create('notebook', projects.id, 'Aulas')
    const parents = [first, studies, second, first, second, studies]
    const ids: string[] = []
    for (const [index, name] of names.entries()) {
      const note = await api.create('page', parents[index].id, name, 'Texto de ' + name)
      ids.push(note.id)
    }
    await api.setPreferences({
      openPageIds: ids,
      lastPageId: ids[3],
      recentlyClosedPageIds: [tree.find(item => item.name === 'Artigo 5º')!.id],
    })
  }, opened)
  await page.reload()
  await expect(page.getByRole('tab')).toHaveText(opened)
}

async function openOrganization(page: Page) {
  await page.getByRole('button', { name: 'Menu de abas' }).click()
  await page.getByRole('menuitem', { name: 'Organizar abas' }).click()
  return page.getByRole('menu', { name: 'Organizar abas' })
}

async function organize(page: Page, command: string) {
  const menu = await openOrganization(page)
  await menu.getByRole('menuitem', { name: command, exact: true }).click()
}

async function expectTabSpacing(page: Page) {
  const gaps = await page.getByRole('tab').evaluateAll(tabs => {
    const boxes = tabs.map(tab => tab.parentElement!.getBoundingClientRect())
    return boxes.slice(1).map((box, index) => box.left - boxes[index].right)
  })
  expect([...new Set(gaps)]).toEqual([3])
}

async function expectPaperTab(page: Page) {
  const current = page.locator('.page-tab.current')
  const paper = await page.locator('.paper-scroll').evaluate(el => {
    const background = getComputedStyle(el).backgroundColor
    return background === 'rgba(0, 0, 0, 0)' ? getComputedStyle(el.closest('.document')!).backgroundColor : background
  })
  await expect(current).toHaveCSS('background-color', paper)
  await expect(current).toHaveCSS('box-shadow', 'none')
  await expect(current).toHaveCSS('border-bottom-width', '2px')
  await expect(current).not.toHaveCSS('border-bottom-color', 'rgba(0, 0, 0, 0)')
  const fill = await current.evaluate(el => getComputedStyle(el).backgroundColor)
  expect(await page.locator('.doc-nav').evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(fill)
}

async function expectBands(page: Page, pattern: number[]) {
  await expectTabSpacing(page)
  await expectPaperTab(page)
  const samples = await page.locator('.page-tab').evaluateAll(tabs => tabs.map(tab => ({
    tone: Number(tab.getAttribute('data-group-tone')),
    active: tab.classList.contains('current'),
    fill: getComputedStyle(tab).backgroundColor,
  })))
  expect(samples.map(s => s.tone)).toEqual(pattern)
  const bands = [0, 1].map(tone => samples.filter(s => !s.active && s.tone === tone).map(s => s.fill))
  for (const band of bands) expect(new Set(band).size).toBe(1)
  expect(bands[0][0]).not.toBe(bands[1][0])
  expect(bands.flat()).not.toContain(samples.find(s => s.active)!.fill)
  const dividers = await page.locator('.page-tab').evaluateAll(tabs =>
    tabs.map(tab => getComputedStyle(tab, '::before').content !== 'none'))
  expect(dividers).toEqual(samples.map((s, i) => i > 0 && !s.active && !samples[i - 1].active))
}

test('a aba atual acompanha o fundo da nota ao mudar a seleção, o tema e o modo noturno', async ({ page }) => {
  await openTestTabs(page)
  const active = page.getByRole('tab', { selected: true })
  const inactive = page.locator('.page-tab:not(.current)').first()
  await expectPaperTab(page)
  await active.hover()
  await expect(active).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await page.getByRole('tab', { name: 'Árvore' }).click()
  await expect(active).toHaveText('Árvore')
  await expectPaperTab(page)
  await expect(inactive).toHaveCSS('border-bottom-color', 'rgba(0, 0, 0, 0)')
  await page.getByRole('button', { name: 'Usar tema claro' }).click()
  await expectPaperTab(page)
  const rail = page.locator('.doc-nav')
  const surface = await rail.evaluate(el => getComputedStyle(el).backgroundColor)
  await page.getByRole('button', { name: 'Modo noturno', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-night-mode', 'true')
  await expectPaperTab(page)
  await expect(rail).toHaveCSS('background-color', surface)
})

test('organização agrupa cadernos homônimos por identidade e preserva a aba, a edição e o histórico', async ({ page }) => {
  await openTestTabs(page)
  const tree = await page.evaluate(() => window.desktop.list())
  const tabs = page.getByRole('tab')
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toHaveText('Texto de Tópico 2')
  await editor.fill('Minha revisão do tópico')

  await tabs.first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Organizar abas' }).press('ArrowRight')
  await page.getByRole('menuitem', { name: 'Agrupar por caderno imediato' }).press('Enter')
  await expect(tabs).toHaveText(byParent)
  await organize(page, 'Agrupar por caderno principal')
  await expect(tabs).toHaveText(byRoot)
  await organize(page, 'Ordenar por nome (A–Z)')
  await expect(tabs).toHaveText(alphabetical)
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Tópico 2')
  await expect(editor).toHaveText('Minha revisão do tópico')
  await editor.press('Control+z')
  await expect(editor).toHaveText('Texto de Tópico 2')
  await editor.press('Control+s')
  expect(await page.evaluate(() => window.desktop.list())).toEqual(tree)

  await page.reload()
  await expect(tabs).toHaveText(alphabetical)
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Tópico 2')
  await page.keyboard.press('Control+Shift+t')
  await expect(tabs).toHaveText([...alphabetical, 'Artigo 5º'])
})

test('as cores alternam por bloco nos dois temas sem alterar o espaçamento ou a ordem das abas', async ({ page }) => {
  await openTestTabs(page)
  await expectTabSpacing(page)
  const tabs = page.getByRole('tab')
  const checkbox = page.getByRole('menuitemcheckbox', { name: /^Colorir grupos de abas/ })
  await openOrganization(page)
  await expect(checkbox).not.toBeChecked()
  await checkbox.press('Space')
  await expect(checkbox).toBeChecked()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(tabs).toHaveText(opened)
  await expectBands(page, [0, 1, 0, 1, 0, 1])

  await organize(page, 'Agrupar por caderno imediato')
  await expect(tabs).toHaveText(byParent)
  await expectBands(page, [0, 0, 1, 1, 0, 0])
  await page.getByRole('button', { name: 'Usar tema claro' }).click()
  await expectBands(page, [0, 0, 1, 1, 0, 0])
  await organize(page, 'Agrupar por caderno principal')
  await expect(tabs).toHaveText(byRoot)
  await expectBands(page, [0, 0, 0, 0, 1, 1])
  await organize(page, 'Ordenar por nome (A–Z)')
  await expect(tabs).toHaveText(alphabetical)
  await page.reload()
  await expect(tabs).toHaveText(alphabetical)
  await expectBands(page, [0, 1, 0, 1, 1, 1])

  await openOrganization(page)
  await expect(checkbox).toBeChecked()
  await checkbox.click()
  await expect(checkbox).not.toBeChecked()
  await page.reload()
  await expect(tabs).toHaveText(alphabetical)
  await expectTabSpacing(page)
  const inactive = await page.getByRole('tab', { selected: false }).evaluateAll(elements =>
    elements.map(tab => getComputedStyle(tab.parentElement!).backgroundColor))
  expect(new Set(inactive).size).toBe(1)
})
