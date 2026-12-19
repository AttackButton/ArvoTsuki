import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow } from './tree'

const article = 'Artigo 5º'
const project = 'ArcoVerde'
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const selected = (page: Page) => page.evaluate(() => getSelection()?.toString())

async function prepare(page: Page, extra = '') {
  const id = await page.evaluate(async ({ project, extra }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const other = (await api.list()).find(item => item.name === project && item.kind === 'page')!
    const md = ['Origem', extra, 'Consulte o [projeto](arvotsuki://note/' + other.id + ').', 'Retorno']
    await api.savePage(id, md.filter(Boolean).join('\n\n'), (await api.readPage(id)).revision)
    return id
  }, { project, extra })
  await page.reload()
  await expect(editor(page).getByText('Origem', { exact: true })).toBeVisible()
  return id
}

async function clearWord(page: Page, word: string) {
  await editor(page).locator('p').filter({ hasText: word }).dblclick({ position: { x: 12, y: 10 } })
  await expect.poll(() => selected(page)).toBe(word)
  await page.keyboard.press('Escape')
  await expect.poll(() => selected(page)).toBe('')
}

test('Ctrl+Z ao voltar pela árvore recupera objetos separados após substituir a aba e editar outra nota', async ({ page, dataDir }) => {
  const file = '3ab023eb-3083-4dee-8079-3d0311aa277c.png'
  await copyFile('build/icon.png', join(dataDir, 'assets', file))
  await prepare(page, ['Primeira', 'Fora', 'Última'].map(name =>
    '<img src="../assets/' + file + '" alt="' + name + '" width="64">').join('\n\n'))
  const image = (name: string) => editor(page).getByAltText(name, { exact: true })
  const indicator = page.locator('.selection-indicator')
  await image('Última').click()
  await image('Primeira').click({ modifiers: ['Control'] })
  await expect(indicator).toHaveText('2 imagens selecionadas')
  await page.keyboard.press('Escape')
  await expect(indicator).toBeHidden()

  await treeRow(page, project).click()
  await expect(page.getByRole('tab')).toHaveText([project])
  await editor(page).press('Control+End')
  await page.keyboard.insertText(' Texto do projeto.')
  await expect(editor(page)).toContainText('Texto do projeto.')
  await treeRow(page, article).click()
  await expect(page.getByRole('tab')).toHaveText([article])
  await expect(image('Primeira')).toBeVisible()
  // Press immediately with the focus left by the tree click.
  await page.keyboard.press('Control+z')
  await expect(indicator).toHaveText('2 imagens selecionadas')
  await expect(image('Primeira')).toHaveClass(/media-range-selected/)
  await expect(image('Última')).toHaveClass(/media-range-selected/)
  await expect(image('Fora')).not.toHaveClass(/media-range-selected/)
  await expect(editor(page)).toBeFocused()
})

test('cada aba conserva sua seleção e Ctrl+Y volta ao cursor escolhido após Esc', async ({ page }) => {
  await prepare(page)
  await clearWord(page, 'Origem')
  await editor(page).getByText('Retorno', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await openTreeNoteInNewTab(page, project)
  await clearWord(page, 'Ideias')
  await page.getByRole('tab', { name: article, exact: true }).click()
  await expect(editor(page)).toContainText('Origem')
  await page.keyboard.press('Control+z')
  await expect.poll(() => selected(page)).toBe('Origem')
  await page.keyboard.press('Control+y')
  await expect.poll(() => selected(page)).toBe('')
  await page.keyboard.insertText('X')
  await expect(editor(page)).toContainText('RetornXo')
  await page.getByRole('tab', { name: project, exact: true }).click()
  await expect(editor(page)).toContainText('Ideias para')
  await page.keyboard.press('Control+z')
  await expect.poll(() => selected(page)).toBe('Ideias')
})

test('seguir um link e voltar à nota de origem preserva a seleção e a posição do link', async ({ page }) => {
  await prepare(page)
  await clearWord(page, 'Origem')
  const link = editor(page).getByRole('link', { name: 'projeto', exact: true })
  await link.click({ modifiers: ['Control'] })
  await expect(editor(page)).toContainText('Ideias para')
  await page.getByRole('button', { name: 'Voltar à nota de origem', exact: true }).click()
  await expect(link).toBeVisible()
  const paragraph = () => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest('p')?.textContent)
  await expect.poll(paragraph).toContain('Consulte o projeto')
  await page.keyboard.press('Control+z')
  await expect.poll(() => selected(page)).toBe('Origem')
  await page.keyboard.press('Control+y')
  await expect.poll(paragraph).toContain('Consulte o projeto')
  await expect.poll(() => selected(page)).toBe('')
})

test('a árvore descarta a seleção guardada se o conteúdo mudou enquanto a nota esteve fechada', async ({ page }) => {
  const id = await prepare(page)
  await clearWord(page, 'Origem')
  await treeRow(page, project).click()
  await expect(page.getByRole('tab')).toHaveText([project])
  await page.evaluate(async id => {
    const api = window.desktop
    const { revision, markdown } = await api.readPage(id)
    await api.savePage(id, markdown.replace('Origem', 'Mudado'), revision)
  }, id)
  await treeRow(page, article).click()
  await expect(editor(page)).toContainText('Mudado')
  await expect(page.getByRole('button', { name: 'Desfazer (Ctrl+Z)' })).toBeDisabled()
  await editor(page).press('Control+z')
  await expect.poll(() => selected(page)).toBe('')
  await expect(editor(page)).toContainText('Mudado')
})
