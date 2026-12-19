import { once } from 'node:events'
import type { Page } from '@playwright/test'
import { expect, launch, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow } from './tree'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
type Offset = { top: number; left: number }
const origin = { top: 0, left: 0 }

async function seed(page: Page) {
  const ids = await page.evaluate(async () => {
    const api = window.desktop
    const prefs = await api.preferences()
    const first = prefs.lastPageId!
    const second = (await api.list()).find(item => item.name === 'ArcoVerde' && item.kind === 'page')!.id
    for (const [id, name] of [[first, 'Primeira nota'], [second, 'Segunda nota']]) {
      const paragraphs = Array.from({ length: 140 }, (_, i) => name + ', passagem ' + i)
      paragraphs.unshift('<p data-indent="24">Linha recuada para rolagem horizontal</p>')
      await api.savePage(id, paragraphs.join('\n\n'), (await api.readPage(id)).revision)
    }
    await api.setPreferences({ pageWidth: 320 })
    return { first, second }
  })
  await page.reload()
  await expect(editor(page).getByText('Primeira nota, passagem 0', { exact: true })).toBeVisible()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  return ids
}

async function scroll(page: Page, offset: Offset) {
  await editor(page).evaluate((el, { top, left }) => {
    el.scrollLeft = left
    el.closest('.paper-scroll')!.scrollTop = top
  }, offset)
}

async function at(page: Page, offset: Offset) {
  await expect.poll(() => editor(page).evaluate((el, { top, left }) =>
    Math.max(Math.abs(el.scrollLeft - left), Math.abs(el.closest('.paper-scroll')!.scrollTop - top)), offset))
    .toBeLessThanOrEqual(1)
}

async function tab(page: Page, name: string) {
  const tab = page.getByRole('tab', { name, exact: true })
  await tab.click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
}

test('revelar a aba ativa mantém o trecho em leitura quando o painel estreita a nota', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const lines = Array.from({ length: 100 }, (_, i) => i === 50 ? 'Ponto de leitura' : 'Texto de exemplo. '.repeat(25))
    await api.savePage(id, lines.join('\n\n'), (await api.readPage(id)).revision)
    await api.setPreferences({ panelCollapsed: true, panelWidth: 420, pageWidthMode: 'full' })
  })
  await page.reload()
  const passage = editor(page).getByText('Ponto de leitura', { exact: true })
  await expect(passage).toBeVisible()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await passage.evaluate(el => el.scrollIntoView({ block: 'center' }))
  const top = () => passage.evaluate(el => el.getBoundingClientRect().top)
  const before = await top()
  await page.getByRole('tab', { selected: true }).dblclick()
  await expect(treeRow(page, 'Artigo 5º')).toBeInViewport()
  await expect.poll(async () => Math.abs(await top() - before)).toBeLessThan(2)
  await expect(editor(page)).toBeFocused()
})

test('cada nota recupera as duas rolagens ao trocar de aba e ao reabrir a janela', async ({ app, page, dataDir }) => {
  const ids = await seed(page)
  expect(await page.evaluate(async () => (await window.desktop.preferences()).rememberReadingPosition)).toBe(true)
  const first = { top: 812, left: 77 }, second = { top: 1543, left: 39 }
  await scroll(page, first)
  await at(page, first)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(editor(page).getByText('Segunda nota, passagem 0', { exact: true })).toBeVisible()
  await at(page, origin)
  await scroll(page, second)
  await tab(page, 'Artigo 5º')
  await at(page, first)
  await tab(page, 'ArcoVerde')
  await at(page, second)

  // Close during the debounce so the window-close handshake must capture this scroll.
  const last = { top: 1172, left: 121 }
  await scroll(page, last)
  const exited = once(app.process(), 'exit')
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await Promise.all([closed, exited])
  const reopened = await launch(dataDir)
  try {
    const next = await reopened.firstWindow()
    await expect(next.getByRole('tab', { name: 'ArcoVerde', exact: true })).toHaveAttribute('aria-selected', 'true')
    await at(next, last)
    await tab(next, 'Artigo 5º')
    await at(next, first)
    const saved = await next.evaluate(async () => (await window.desktop.preferences()).readingPositions)
    expect(saved[ids.first]).toMatchObject(first)
    expect(saved[ids.second]).toMatchObject(last)
  } finally { await reopened.close() }
})

test('iniciar sem abas conserva a leitura ao abrir notas pela biblioteca, por Recentes ou pela última sessão', async ({ app, page, dataDir }) => {
  const ids = await seed(page)
  await page.evaluate(() => window.desktop.setPreferences({ restoreTabsOnStartup: false }))
  const first = { top: 835, left: 63 }
  const second = { top: 1250, left: 87 }
  await scroll(page, first)
  await at(page, first)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(editor(page).getByText('Segunda nota, passagem 0', { exact: true })).toBeVisible()
  await scroll(page, second)
  await at(page, second)

  const exited = once(app.process(), 'exit')
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await Promise.all([closed, exited])
  const reopened = await launch(dataDir)
  try {
    const win = await reopened.firstWindow()
    await expect(win.getByRole('heading', { name: 'Biblioteca aberta' })).toBeVisible()
    await expect(win.getByRole('tab')).toHaveCount(0)
    const saved = await win.evaluate(async () => (await window.desktop.preferences()).readingPositions)
    expect(saved[ids.first]).toMatchObject(first)
    expect(saved[ids.second]).toMatchObject(second)

    await treeRow(win, 'Artigo 5º').click()
    await at(win, first)
    const recent = win.getByRole('button', { name: 'Recentes', exact: true })
    const panel = win.getByRole('group', { name: 'Notas recentes' })
    await recent.click()
    await panel.getByRole('button', { name: 'ArcoVerde', exact: true }).click()
    await expect(win.getByRole('tab')).toHaveText(['ArcoVerde'])
    await at(win, second)
    await win.getByRole('button', { name: 'Fechar aba Projetos / ArcoVerde' }).click()
    await expect(win.getByRole('tab')).toHaveCount(0)

    await recent.click()
    await panel.getByRole('button', { name: 'Abrir notas da última sessão', exact: true }).click()
    await expect(win.getByRole('tab')).toHaveText(['Artigo 5º', 'ArcoVerde'])
    await expect(win.getByRole('tab', { name: 'ArcoVerde', exact: true })).toHaveAttribute('aria-selected', 'true')
    await at(win, second)
    await tab(win, 'Artigo 5º')
    await at(win, first)
  } finally { await reopened.close() }
})

test('desligar Lembrar posição de leitura apaga os pontos e abre as notas no início', async ({ page }) => {
  const ids = await seed(page)
  await scroll(page, { top: 650, left: 63 })
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(editor(page).getByText('Segunda nota, passagem 0', { exact: true })).toBeVisible()
  await scroll(page, { top: 920, left: 46 })
  await expect.poll(() => page.evaluate(async () => Object.keys((await window.desktop.preferences()).readingPositions).sort()))
    .toEqual([ids.first, ids.second].sort())
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  const choice = dialog.getByLabel('Lembrar posição de leitura')
  await expect(choice).toBeChecked()
  await choice.uncheck()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await tab(page, 'Artigo 5º')
  await at(page, origin)
  await scroll(page, { top: 300, left: 19 })
  await tab(page, 'ArcoVerde')
  await at(page, origin)
  await page.reload()
  await at(page, origin)
  expect(await page.evaluate(async () => (await window.desktop.preferences()).readingPositions)).toEqual({})
})
