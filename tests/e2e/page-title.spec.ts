import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, launch, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow } from './tree'
import { headerControls } from './header'

const nameLine = (page: Page) => page.locator('.paper .page-name')
const dateLine = (page: Page) => page.locator('.paper .page-created-at')
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota', exact: true })

async function editName(page: Page) {
  await nameLine(page).getByRole('button').dblclick()
  return nameLine(page).getByRole('textbox', { name: 'Nome da nota', exact: true })
}

test('nome e data são independentes e começam nessa ordem acima do Markdown', async ({ page, dataDir }) => {
  const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
  const path = join(dataDir, 'pages', id + '.md')
  const original = await readFile(path)
  const header = headerControls(page)
  await expect(header.button).toHaveAttribute('aria-expanded', 'false')
  await expect(header.name).toBeHidden()
  await header.button.click()
  await expect(header.name).toBeChecked()
  await expect(header.date).toBeChecked()
  await expect(nameLine(page)).toHaveText('Artigo 5º')
  await expect(dateLine(page)).toBeVisible()
  const nameBounds = await nameLine(page).boundingBox()
  const dateBounds = await dateLine(page).boundingBox()
  const editorBounds = await editor(page).boundingBox()
  expect(nameBounds!.y + nameBounds!.height).toBeLessThanOrEqual(dateBounds!.y)
  expect(dateBounds!.y + dateBounds!.height).toBeLessThanOrEqual(editorBounds!.y)
  const heading = editor(page).getByRole('heading', { name: 'Direitos fundamentais' })
  await heading.click()
  await expect(header.button).toHaveAttribute('aria-expanded', 'false')
  await heading.evaluate((element) => {
    const text = element.firstChild!
    window.getSelection()!.setBaseAndExtent(text, 0, text, text.textContent!.length)
  })
  await header.button.click()
  await header.name.uncheck()
  await expect(nameLine(page)).toHaveCount(0)
  await expect(dateLine(page)).toBeVisible()
  await expect(editor(page)).toBeFocused()
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('Direitos fundamentais')
  await header.date.uncheck()
  await expect(nameLine(page)).toHaveCount(0)
  await expect(dateLine(page)).toHaveCount(0)
  await header.name.check()
  await expect(nameLine(page)).toHaveText('Artigo 5º')
  await expect(dateLine(page)).toHaveCount(0)
  await expect(heading).toBeVisible()
  await editor(page).press('Control+s')
  expect(await readFile(path)).toEqual(original)
})

test('o menu Cabeçalho aceita teclado, mantém as opções abertas e devolve o foco com Escape', async ({ page }) => {
  const header = headerControls(page)
  for (const key of ['Enter', 'Space']) {
    await header.button.press(key)
    await expect(header.button).toHaveAttribute('aria-expanded', 'true')
    await expect(header.name).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(header.date).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(header.path).toBeFocused()
    await page.keyboard.press('Space')
    await expect(header.path).toBeChecked({ checked: key === 'Enter' })
    await page.keyboard.press('ArrowUp')
    await expect(header.date).toBeFocused()
    await page.keyboard.press('Space')
    await expect(header.date).toBeChecked({ checked: key === 'Space' })
    await page.keyboard.press('Escape')
    await expect(header.button).toHaveAttribute('aria-expanded', 'false')
    await expect(header.button).toBeFocused()
    await expect(header.date).toBeHidden()
  }
})

test('o cabeçalho oculta as tags sem perder vínculos nem esconder o botão das abas', async ({ page }) => {
  const header = headerControls(page)
  const line = page.getByRole('group', { name: 'Tags da nota', exact: true })
  const launcher = page.getByRole('button', { name: 'Adicionar tag', exact: true })
  await expect(line).toHaveCount(0)
  const initial = await page.evaluate(async () => {
    const api = window.desktop
    const pageId = (await api.preferences()).lastPageId!
    return api.updateTags((await api.tags()).revision, { type: 'create', path: 'Estudo/Revisão', pageId })
  })
  await page.reload()
  await expect(line).toContainText('Estudo/Revisão')
  await header.button.press('Enter')
  await expect(header.name).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(header.tags).toBeFocused()
  await expect(header.tags).toBeChecked()
  await page.keyboard.press('Space')
  await expect(line).toHaveCount(0)
  await expect(header.date).toBeChecked()
  await expect(header.name).toBeChecked()
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(async () => (await window.desktop.preferences()).showPageTags)).toBe(false)
  await page.reload()
  await expect(launcher).toBeVisible()
  await expect(line).toHaveCount(0)
  await header.button.click()
  await expect(header.tags).not.toBeChecked()
  await header.tags.check()
  await expect(line).toContainText('Estudo/Revisão')
  expect(await page.evaluate(() => window.desktop.tags())).toEqual(initial)
})

test('renomear pelo topo ou com F2 conserva o UUID, o cabeçalho de data e os bytes do arquivo', async ({
  page, dataDir,
}) => {
  const id = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ includePageDateInMarkdown: true })
    await api.savePage(id, null, (await api.readPage(id)).revision)
    return id
  })
  await page.reload()
  const path = join(dataDir, 'pages', id + '.md')
  const before = await readFile(path)
  expect(before.toString('utf8')).toMatch(/<!-- notarium:created-at=[^\n]+-->\n\n# Direitos fundamentais/)
  await nameLine(page).getByRole('button').click()
  await expect(nameLine(page).getByRole('textbox')).toHaveCount(0)
  const name = await editName(page)
  await expect(name).toBeFocused()
  expect(await name.evaluate((el: HTMLInputElement) => el.value.slice(el.selectionStart!, el.selectionEnd!))).toBe('Artigo 5º')
  await name.fill('Garantias constitucionais')
  await name.press('Enter')
  await expect(nameLine(page)).toHaveText('Garantias constitucionais')
  const row = treeRow(page, 'Garantias constitucionais')
  await expect(row).toBeVisible()
  await expect(page.getByRole('tab', { name: /Garantias constitucionais$/ })).toHaveAttribute('aria-selected', 'true')
  await row.press('F2')
  const dialog = page.getByRole('dialog', { name: 'Renomear' })
  await dialog.getByLabel('Nome').fill('Revisão do artigo 5º')
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(nameLine(page)).toHaveText('Revisão do artigo 5º')
  await expect(page.getByRole('tab', { name: /Revisão do artigo 5º$/ })).toHaveAttribute('aria-selected', 'true')
  await editor(page).press('Control+s')
  const saved = await page.evaluate(async id => ({
    name: (await window.desktop.list()).find(node => node.id === id)?.name,
    note: await window.desktop.readPage(id),
  }), id)
  expect(saved.name).toBe('Revisão do artigo 5º')
  expect(saved.note.markdown).toMatch(/^# Direitos fundamentais/)
  expect(await readFile(path)).toEqual(before)
})

test('o nome no cabeçalho entra em edição por Enter e Espaço com foco no título', async ({ page }) => {
  const display = nameLine(page).getByRole('button', { name: 'Artigo 5º' })
  for (const key of ['Enter', 'Space']) {
    await display.press(key)
    const input = nameLine(page).getByRole('textbox', { name: 'Nome da nota' })
    await expect(input).toBeFocused()
    await input.fill('Não confirmar')
    await input.press('Escape')
    await expect(display).toBeVisible()
    await expect(editor(page)).toBeFocused()
  }
})

test('Esc descarta o rascunho e trocar de aba confirma o nome na página que estava em edição', async ({ page }) => {
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(nameLine(page)).toHaveText('ArcoVerde')
  const article = page.getByRole('tab', { name: /Artigo 5º$/ })
  await article.click()
  const input = await editName(page)
  await input.fill('Descartado')
  await input.press('Escape')
  await expect(nameLine(page)).toHaveText('Artigo 5º')
  await expect(article).toHaveAttribute('aria-selected', 'true')
  await expect(treeRow(page, 'Descartado')).toHaveCount(0)
  await (await editName(page)).fill('Artigo revisado')
  const project = page.getByRole('tab', { name: 'ArcoVerde', exact: true })
  await project.click()
  await expect(project).toHaveAttribute('aria-selected', 'true')
  await expect(nameLine(page)).toHaveText('ArcoVerde')
  await expect(treeRow(page, 'Artigo revisado')).toBeVisible()
  await page.getByRole('tab', { name: /Artigo revisado$/ }).click()
  await expect(nameLine(page)).toHaveText('Artigo revisado')
  await expect(editor(page).getByRole('heading', { name: 'Direitos fundamentais' })).toBeVisible()
})

test('a escolha de ocultar o nome e mostrar a data vale em todas as abas e volta após reiniciar', async ({
  page, app, dataDir,
}) => {
  const header = headerControls(page)
  await header.button.click()
  await header.name.uncheck()
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(nameLine(page)).toHaveCount(0)
  await expect(dateLine(page)).toBeVisible()
  const stopped = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await stopped
  const reopened = await launch(dataDir)
  try {
    const win = await reopened.firstWindow()
    const reopenedHeader = headerControls(win)
    await reopenedHeader.button.click()
    await expect(reopenedHeader.name).not.toBeChecked()
    await expect(reopenedHeader.date).toBeChecked()
    await expect(nameLine(win)).toHaveCount(0)
    await expect(dateLine(win)).toBeVisible()
    await reopenedHeader.name.check()
    await expect(nameLine(win)).toHaveText('ArcoVerde')
    await win.getByRole('tab', { name: /Artigo 5º$/ }).click()
    await expect(nameLine(win)).toHaveText('Artigo 5º')
  } finally {
    await reopened.close()
  }
})

test('um nome vazio pode ser corrigido no campo e o fechamento normal salva o novo nome ainda em edição', async ({
  page, app, dataDir,
}) => {
  const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
  const path = join(dataDir, 'pages', id + '.md')
  const before = await readFile(path)
  const input = await editName(page)
  await input.fill('   ')
  await input.press('Enter')
  await expect(input).toBeFocused()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(treeRow(page, 'Artigo 5º')).toBeVisible()
  await input.fill('Garantias em estudo')
  const stopped = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await stopped
  const reopened = await launch(dataDir)
  try {
    const win = await reopened.firstWindow()
    await expect(nameLine(win)).toHaveText('Garantias em estudo')
    await expect(treeRow(win, 'Garantias em estudo')).toBeVisible()
    await expect(win.getByRole('tab', { name: /Garantias em estudo$/ })).toHaveAttribute('aria-selected', 'true')
    expect(await readFile(path)).toEqual(before)
  } finally {
    await reopened.close()
  }
})
