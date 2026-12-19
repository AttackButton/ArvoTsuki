import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { openTreeNoteInNewTab } from './tree'

const isolate = 'Isolar divisões desta nota'
const restore = 'Mostrar todas as divisões'
const pane = (page: Page, id: number) => page.locator('article[data-pane="' + id + '"]')
const body = (page: Page, id: number) => pane(page, id).getByRole('textbox', { name: 'Conteúdo da nota' })
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })
const action = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true })
const showAll = (page: Page) => page.locator('.doc-nav').getByRole('button', { name: restore, exact: true })

async function fromTitle(page: Page, id: number, name: string) {
  await pane(page, id).locator('.split-title').click({ button: 'right' })
  const menu = page.getByRole('group', { name: 'Dividir painel', exact: true })
  await menu.getByRole('button', { name, exact: true }).click()
}

async function start(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  for (const [index, name] of ['Artigo 5º', 'ArcoVerde'].entries()) {
    await tab(page, name).click({ button: 'right' })
    await action(page, 'Dividir aba').click()
    await action(page, 'Dividir à direita').click()
    await expect(pane(page, index + 1)).toBeVisible()
  }
  await expect(showAll(page)).toHaveCount(0)
}

test('isolar pela aba inativa mantém a navegação livre e restaura os tamanhos, o editor e a rolagem', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const note = (await api.list()).find(item => item.name === 'ArcoVerde')!
    const text = Array.from({ length: 130 }, (_, i) => 'Projeto ' + i).join('\n\n')
    await api.savePage(note.id, text, (await api.readPage(note.id)).revision)
  })
  await start(page)
  await fromTitle(page, 1, 'Dividir abaixo')
  await expect(pane(page, 3)).toBeVisible()
  const dividers = page.getByRole('separator', { name: 'Redimensionar divisão' })
  await dividers.first().press('Shift+ArrowLeft')
  const layout = () => Promise.all([0, 1, 2, 3].map(id => pane(page, id).boundingBox()))
  const side = body(page, 2)
  const original = await side.elementHandle()
  await side.press('Control+End')
  await page.keyboard.insertText(' antes de ocultar')
  await expect(body(page, 0)).toContainText('antes de ocultar')
  await pane(page, 2).evaluate(el => { el.scrollTop = 900 })
  const before = await layout()

  await tab(page, 'Artigo 5º').click({ button: 'right' })
  await action(page, isolate).click()
  await expect(showAll(page)).toBeVisible()
  await expect(tab(page, 'ArcoVerde')).toHaveAttribute('aria-selected', 'true')
  await expect(pane(page, 2)).toHaveCount(0)
  await expect(dividers).toHaveCount(2)
  await expect(body(page, 1)).toContainText('Direitos fundamentais')
  await expect(body(page, 3)).toContainText('Direitos fundamentais')
  await dividers.first().press('Shift+ArrowRight')
  await fromTitle(page, 3, 'Colocar painéis lado a lado')
  await expect(dividers.last()).toHaveAttribute('aria-orientation', 'vertical')
  await tab(page, 'Artigo 5º').click()
  await expect(body(page, 0)).toContainText('Direitos fundamentais')
  await tab(page, 'ArcoVerde').click()
  await expect(body(page, 0)).toContainText('antes de ocultar')
  await body(page, 0).press('Control+End')
  await page.keyboard.insertText(' durante o isolamento')
  await expect(pane(page, 2)).toHaveCount(0)

  await showAll(page).click()
  await expect(showAll(page)).toHaveCount(0)
  await expect.poll(layout).toEqual(before)
  expect(await side.evaluate((el, previous) => el === previous, original)).toBe(true)
  await expect(side).toContainText('antes de ocultar durante o isolamento')
  expect(await pane(page, 2).evaluate(el => el.scrollTop)).toBe(900)
})

test('criar ou escolher uma divisão de outra nota restaura as demais sem perder a escolha', async ({ page }) => {
  await start(page)
  await fromTitle(page, 1, isolate)
  await tab(page, 'ArcoVerde').click({ button: 'right' })
  await action(page, 'Dividir aba').click()
  await action(page, 'Dividir abaixo').click()
  await expect(body(page, 3)).toContainText('Ideias')
  await expect(body(page, 2)).toContainText('Ideias')
  await expect(showAll(page)).toHaveCount(0)
  await fromTitle(page, 2, isolate)
  await expect(pane(page, 1)).toHaveCount(0)
  await pane(page, 2).getByRole('combobox', { name: 'Trocar nota da divisão' }).selectOption({ label: 'Artigo 5º' })
  await expect(body(page, 2)).toContainText('Direitos fundamentais')
  await expect(body(page, 1)).toContainText('Direitos fundamentais')
  await expect(body(page, 3)).toContainText('Ideias')
  await expect(showAll(page)).toHaveCount(0)
})

test('o título isola a nota, outra aba troca o isolamento e ambos os menus restauram todas', async ({ page }) => {
  await start(page)
  await fromTitle(page, 2, isolate)
  await expect(pane(page, 1)).toHaveCount(0)
  await expect(body(page, 2)).toContainText('Ideias')
  await tab(page, 'Artigo 5º').click({ button: 'right' })
  await action(page, isolate).press('Enter')
  await expect(pane(page, 2)).toHaveCount(0)
  await expect(body(page, 1)).toContainText('Direitos fundamentais')
  await expect(tab(page, 'ArcoVerde')).toHaveAttribute('aria-selected', 'true')
  await fromTitle(page, 1, restore)
  await expect(body(page, 2)).toContainText('Ideias')
  await expect(showAll(page)).toHaveCount(0)
  await fromTitle(page, 1, isolate)
  await expect(pane(page, 2)).toHaveCount(0)
  await tab(page, 'ArcoVerde').click({ button: 'right' })
  await action(page, restore).click()
  await expect(page.locator('article[data-pane]')).toHaveCount(3)
  await expect(showAll(page)).toHaveCount(0)
})

test('fechar a última divisão isolada revela as demais e encerra o isolamento', async ({ page }) => {
  await start(page)
  await fromTitle(page, 1, isolate)
  await expect(pane(page, 2)).toHaveCount(0)
  await fromTitle(page, 1, 'Dividir abaixo')
  await expect(body(page, 3)).toContainText('Direitos fundamentais')
  await pane(page, 1).getByRole('button', { name: 'Fechar divisão' }).click()
  await expect(pane(page, 1)).toHaveCount(0)
  await expect(showAll(page)).toBeVisible()
  await expect(pane(page, 2)).toHaveCount(0)
  await body(page, 3).press('Control+w')
  await expect(pane(page, 3)).toHaveCount(0)
  await expect(body(page, 2)).toContainText('Ideias')
  await expect(showAll(page)).toHaveCount(0)
  await expect(page.getByRole('tab')).toHaveCount(2)
})
