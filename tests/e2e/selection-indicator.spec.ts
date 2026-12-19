import { mediaPath } from '../synthetic/paths'
import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const picture = 'ebbaaa3a-884f-4164-a87d-9eb835dc6035.png'
const photo = (name: string) => '<img src="../assets/' + picture + '" alt="' + name + '" width="64">'

async function openNote(page: Page, blocks: string[], dataDir?: string) {
  if (dataDir) await copyFile('build/icon.png', join(dataDir, 'assets', picture))
  await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, blocks.join('\n\n'))
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toBeEditable()
  const image = (name: string) => editor.getByAltText(name, { exact: true })
  if (dataDir) await expect(image('Primeira')).toHaveCSS('width', '64px')
  const indicator = page.locator('.selection-indicator')
  const arrow = indicator.getByRole('button', { name: 'Opções da seleção' })
  const menu = page.getByRole('group', { name: 'Opções da seleção' })
  const choose = async (name: string) => {
    await arrow.click()
    await menu.getByRole('button', { name, exact: true }).click()
    await expect(menu).toBeHidden()
  }
  return { editor, image, indicator, arrow, menu, choose }
}

test('a contagem considera as imagens e o recorte inclui o texto intercalado e limpa o indicador', async ({ page, dataDir }) => {
  const { editor, image, indicator } = await openNote(page, [
    'Antes', photo('Primeira'), 'Texto entre as imagens', 'Outra linha', photo('Segunda'), 'Depois',
  ], dataDir)
  await image('Primeira').click()
  await expect(indicator).toBeHidden()
  await image('Segunda').click({ modifiers: ['Shift'] })
  await expect(indicator.getByText('2 imagens selecionadas', { exact: true })).toBeVisible()
  await expect(indicator).not.toContainText(/linhas|mista|[↑↓]/i)
  await page.keyboard.press('Control+c')
  await expect(indicator).toBeVisible()
  await page.keyboard.press('Control+x')
  await expect(indicator).toBeHidden()
  await expect(editor.locator('img[data-page-image], .media-range-selected')).toHaveCount(0)
  await expect(editor).not.toContainText('Texto entre as imagens')
  await expect(editor).not.toContainText('Outra linha')
  await expect(editor).toContainText('Antes')
  await expect(editor).toContainText('Depois')
  await page.keyboard.press('Control+z')
  await expect(editor.locator('img[data-page-image]')).toHaveCount(2)
  await expect(editor).toContainText('Texto entre as imagens')
})

test('Esc fecha o menu antes de limpar a seleção de objetos e só atua sem modificadores', async ({ page, dataDir }) => {
  const pdf = 'd040986d-ec9a-41bc-8272-3b2c2cb5028b.pdf'
  await copyFile(mediaPath('duas-paginas.pdf'), join(dataDir, 'assets', pdf))
  const { editor, image, indicator, arrow, menu } = await openNote(page, [
    'Antes', photo('Primeira'), 'Entre', '<figure data-notarium="document"><a href="../assets/' + pdf + '">Guia</a></figure>',
  ], dataDir)
  await image('Primeira').click()
  await editor.locator('figure.document-file strong').click({ modifiers: ['Control'] })
  await expect(indicator.getByText('2 objetos selecionados', { exact: true })).toBeVisible()
  await arrow.click()
  await expect(menu).toBeVisible()
  const resize = menu.getByRole('button', { name: 'Redimensionar', exact: true })
  await resize.press('ArrowRight')
  const sizes = page.getByRole('menu', { name: 'Redimensionar' })
  await expect(sizes.getByRole('menuitem', { name: 'Tamanho dos objetos…' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(resize).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(menu.getByRole('button', { name: 'Copiar objetos selecionados para nota…' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(editor.locator('.media-range-selected')).toHaveCount(2)
  await page.keyboard.press('Shift+Escape')
  await expect(indicator).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(indicator).toBeHidden()
  await expect(editor.locator('.media-range-selected, .ProseMirror-selectednode')).toHaveCount(0)
  await expect(editor.locator('img[data-page-image], figure.document-file')).toHaveCount(2)
})

test('o indicador redimensiona apenas as imagens compatíveis escolhidas com Ctrl em uma seleção mista', async ({ page, dataDir }) => {
  const { editor, image, arrow, menu } = await openNote(page, [
    photo('Primeira'), 'Texto intercalado', photo('Fora da seleção'),
    '<figure data-notarium="document"><a href="https://example.com/notas.txt">Notas</a></figure>', photo('Última'),
  ], dataDir)
  const resize = menu.getByRole('button', { name: 'Redimensionar', exact: true })
  await image('Primeira').click()
  await editor.locator('figure.document-file strong').click({ modifiers: ['Control'] })
  await arrow.click()
  await expect(menu).toBeVisible()
  await expect(resize).toHaveCount(0)
  await page.keyboard.press('Escape')
  await image('Última').click({ modifiers: ['Control'] })
  await arrow.click()
  await resize.click()
  await page.getByRole('menuitem', { name: 'Tamanho dos objetos…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Tamanho dos objetos' })
  await dialog.getByRole('button', { name: '75%' }).click()
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(menu).toBeHidden()
  for (const name of ['Primeira', 'Última']) await expect(image(name)).toHaveAttribute('data-width-percent', '75')
  await expect(image('Fora da seleção')).toHaveAttribute('width', '64')
  await expect(editor.locator('figure.document-file')).not.toHaveAttribute('data-width-percent')
  await expect(editor).toContainText('Texto intercalado')
  await editor.press('Control+z')
  await expect(editor.locator('img[data-page-image][width="64"]')).toHaveCount(3)
})

test('o indicador mantém a cópia e oculta o redimensionamento em modo somente leitura', async ({ page, dataDir }) => {
  const { editor, image, arrow, menu } = await openNote(page, [photo('Primeira'), photo('Segunda')], dataDir)
  await image('Primeira').click()
  await image('Segunda').click({ modifiers: ['Shift'] })
  await page.getByRole('button', { name: 'Modo somente leitura', exact: true }).click()
  await expect(editor).toHaveAttribute('aria-readonly', 'true')
  await arrow.click()
  await expect(menu.getByRole('button', { name: 'Copiar objetos selecionados para nota…' })).toBeVisible()
  await expect(menu.getByRole('button', { name: 'Redimensionar' })).toHaveCount(0)
})

test('início, fim e último item distinguem a ordem da nota da ordem de escolha e preservam os contornos', async ({ page, dataDir }) => {
  const gap = Array.from({ length: 60 }, (_, i) => 'Parágrafo ' + i)
  const { editor, image, indicator, choose } = await openNote(page, [
    'Antes', photo('Primeira'), ...gap, photo('Segunda'), ...gap, photo('Terceira'), 'Depois',
  ], dataDir)
  await image('Primeira').click()
  await image('Terceira').click({ modifiers: ['Control'] })
  await image('Segunda').click({ modifiers: ['Control'] })
  for (const [action, target] of [
    ['Ir ao início da seleção', 'Primeira'],
    ['Ir ao final da seleção', 'Terceira'],
    ['Ir ao último item selecionado', 'Segunda'],
  ]) {
    await choose(action)
    await expect(image(target)).toBeInViewport({ ratio: 0.5 })
    await expect(editor.locator('.media-range-selected')).toHaveCount(3)
    await expect(indicator.getByText('3 imagens selecionadas', { exact: true })).toBeVisible()
  }
  await choose('Limpar seleção')
  await expect(indicator).toBeHidden()
  await expect(editor.locator('.media-range-selected, .ProseMirror-selectednode')).toHaveCount(0)
  await expect(editor.locator('img[data-page-image]')).toHaveCount(3)
})

test('a preferência oculta o indicador de linhas e mantém a seleção e o recorte disponíveis', async ({ page }) => {
  const { editor, indicator } = await openNote(page, ['Linha A', 'Linha B'])
  const select = async () => {
    await editor.getByText('Linha A', { exact: true }).click()
    await page.keyboard.press('Control+a')
  }
  await select()
  await expect(indicator.getByText('2 linhas selecionadas', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByRole('searchbox').fill('indicador de seleção')
  await dialog.getByRole('switch', { name: 'Mostrar indicador de seleção' }).uncheck()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toBeHidden()
  await select()
  await expect(indicator).toBeHidden()
  await page.keyboard.press('Control+x')
  await expect(editor).toHaveText('')
  await expect(indicator).toBeHidden()
})
