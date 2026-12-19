import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow } from './tree'

async function noteWithPictures(page: Page) {
  const { origin, destination } = await page.evaluate(async () => {
    const api = window.desktop
    const origin = (await api.preferences()).lastPageId!
    const destination = (await api.list()).find(item => item.name === 'ArcoVerde' && item.kind === 'page')!.id
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 48
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(bytes => resolve(bytes!)))
    const { src } = await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()) })
    // Three separate occurrences of one attachment. A transfer must use the
    // actual selected positions in note order, even for a reversed Ctrl pick.
    const image = (label: string) => '![' + label + '](' + src + ')'
    const markdown = ['Prólogo', image('Primeira'), '**Legenda intercalada**', image('Segunda'),
      'Fora do intervalo', image('Terceira')].join('\n\n') + '\n'
    await api.savePage(origin, markdown, (await api.readPage(origin)).revision)
    return { origin, destination }
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const image = (name: string) => editor.getByAltText(name, { exact: true })
  const menu = page.getByRole('button', { name: 'Opções da seleção', exact: true })
  const markdown = (id: string) => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
  const choose = async (action: 'Copiar' | 'Mover') => {
    await menu.click()
    const label = action + ' objetos selecionados para nota'
    await page.getByText(label + '…', { exact: true }).click()
    const dialog = page.getByRole('dialog', { name: label, exact: true })
    await dialog.getByRole('searchbox', { name: 'Pesquisar notas de destino' }).fill('ArcoVerde')
    await dialog.getByRole('radio', { name: /Projetos.*ArcoVerde/ }).check()
    return dialog
  }
  await expect(image('Primeira')).toHaveJSProperty('naturalWidth', 96)
  return { editor, image, menu, choose, source: () => markdown(origin), target: () => markdown(destination) }
}

test('cancelar conserva as duas notas e copiar com Ctrl envia apenas as imagens escolhidas, mantendo a seleção', async ({ page }) => {
  const { editor, image, menu, choose, source, target } = await noteWithPictures(page)
  const before = await source()
  const originalTarget = await target()
  await image('Terceira').click()
  await image('Primeira').click({ modifiers: ['Control'] })
  await expect(page.getByText('2 imagens selecionadas', { exact: true })).toBeVisible()
  const cancel = await choose('Mover')
  await cancel.getByRole('button', { name: 'Cancelar', exact: true }).click()
  await expect(cancel).toBeHidden()
  expect(await source()).toBe(before)
  expect(await target()).toBe(originalTarget)
  await expect(editor.locator('.media-range-selected')).toHaveCount(2)
  const copy = await choose('Copiar')
  await copy.getByRole('button', { name: 'Copiar', exact: true }).click()
  await expect(copy).toBeHidden()
  await expect(menu).toBeVisible()
  await expect(editor.locator('.media-range-selected')).toHaveCount(2)
  await expect.poll(target).toMatch(/Ideias para o meu espaço de anotações[\s\S]*Primeira[\s\S]*Terceira/)
  expect(await target()).not.toMatch(/Prólogo|Legenda intercalada|Segunda|Fora do intervalo/)
  expect(await source()).toBe(before)
  await treeRow(page, 'ArcoVerde').click()
  await expect(editor.locator('img[data-page-image]')).toHaveCount(2)
  await expect(image('Primeira')).toHaveJSProperty('naturalWidth', 96)
  await expect(image('Terceira')).toHaveJSProperty('naturalWidth', 96)
})

for (const include of [true, false]) {
  test('mover com Shift para uma nota aberta limpa o indicador e ' +
    (include ? 'leva por padrão o texto selecionado' : 'permite manter o texto na origem'), async ({ page }) => {
    const { editor, image, menu, choose, source, target } = await noteWithPictures(page)
    await openTreeNoteInNewTab(page, 'ArcoVerde')
    await editor.press('Control+End')
    await page.keyboard.type(' Edição na aba de destino.')
    await page.getByRole('tab', { name: 'Artigo 5º', exact: true }).click()
    await image('Primeira').click()
    await image('Segunda').click({ modifiers: ['Shift'] })
    await expect(page.getByText('2 imagens selecionadas', { exact: true })).toBeVisible()
    const move = await choose('Mover')
    const lines = move.getByRole('checkbox', { name: 'Incluir também as linhas selecionadas' })
    await expect(lines).toBeChecked()
    if (!include) await lines.uncheck()
    await move.getByRole('button', { name: 'Mover', exact: true }).click()
    await expect(move).toBeHidden()
    await expect(menu).toBeHidden()
    await expect(page.getByText('2 imagens selecionadas', { exact: true })).toBeHidden()
    await expect(editor.locator('.media-range-selected')).toHaveCount(0)
    await expect(editor.locator('img[data-page-image]')).toHaveCount(1)
    await expect(image('Terceira')).toBeVisible()
    await expect(editor.locator('strong')).toHaveCount(include ? 0 : 1)
    await expect.poll(source).not.toMatch(/Primeira|Segunda/)
    expect(await source()).toMatch(/Prólogo[\s\S]*Fora do intervalo[\s\S]*Terceira/)
    expect((await source()).includes('**Legenda intercalada**')).toBe(!include)
    await expect.poll(target).toMatch(/Edição na aba de destino\.[\s\S]*Primeira[\s\S]*Segunda/)
    expect((await target()).includes('**Legenda intercalada**')).toBe(include)
    expect(await target()).not.toMatch(/Prólogo|Fora do intervalo|Terceira/)
    await page.getByRole('tab', { name: 'ArcoVerde', exact: true }).click()
    await expect(editor.locator('img[data-page-image]')).toHaveCount(2)
    await expect(image('Primeira')).toHaveJSProperty('naturalWidth', 96)
    await expect(image('Segunda')).toHaveJSProperty('naturalWidth', 96)
    await expect(editor.locator('strong').filter({ hasText: 'Legenda intercalada' })).toHaveCount(include ? 1 : 0)
  })
}
