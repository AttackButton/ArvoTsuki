import type { Editor } from '@tiptap/core'
import type { Locator, Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const visible = (note: Locator) => note.locator(':scope > :visible')
const section = ['Projeto', 'Resumo', 'Custos', 'Orçamento', 'Prazos', 'Entrega']
const expanded = ['Projeto', 'Resumo', 'Custos', 'Prazos', 'Entrega']
const destination = ['Destino', '<p data-indent="4"></p>', 'Texto externo']

async function open(page: Page, otherNote: boolean) {
  await page.evaluate(async ({ otherNote, destination }) => {
    const api = window.desktop
    const source = ['Antes', '<h2 data-indent="2">Projeto</h2>', '<p data-indent="2">Resumo</p>',
      '<h3 data-indent="3">Custos</h3>', '<p data-indent="3">Orçamento</p>',
      '<h3 data-indent="3">Prazos</h3>', '<p data-indent="3">Entrega</p>', '## Fim']
    if (!otherNote) source.push(...destination)
    const first = await api.create('page', null, 'Original', source.join('\n\n'))
    const openPageIds = [first.id]
    if (otherNote) openPageIds.push((await api.create('page', null, 'Cópias', destination.join('\n\n'))).id)
    await api.setPreferences({ openPageIds, lastPageId: first.id })
  }, { otherNote, destination })
  await page.reload()
  const note = editor(page)
  for (const label of ['Custos', 'Projeto'])
    await note.getByRole('button', { name: 'Recolher seção: ' + label, exact: true }).click()
  await note.locator('h2').first().click()
  for (const key of otherNote ? ['End', 'Shift+Home'] : ['Control+t']) await page.keyboard.press(key)
  // The visible label alone must transfer the entire closed section.
  expect(await note.evaluate(el => {
    const { doc, selection } = (el as HTMLElement & { editor: Editor }).editor.state
    return doc.textBetween(selection.from, selection.to, '\n')
  })).toBe('Projeto')
  return note
}

for (const cut of [false, true]) for (const otherNote of [false, true]) {
  const action = cut ? 'Ctrl+X' : 'Ctrl+C'
  const target = otherNote ? 'em outra nota' : 'na mesma nota'
  test(action + ' conserva cada subtítulo ao colar ' + target + ' e reabrir', async ({ page, app, dataDir }) => {
    const note = await open(page, otherNote)
    const tail = otherNote ? [] : ['Destino', '', 'Texto externo']
    const original = ['Antes', 'Projeto', 'Fim', ...tail]
    await expect(visible(note)).toHaveText(original)
    await page.keyboard.press(cut ? 'Control+x' : 'Control+c')
    if (cut) {
      const remaining = ['Antes', 'Fim', ...tail]
      await expect(note.locator(':scope > *')).toHaveText(remaining)
      await page.keyboard.press('Control+z')
      await expect(visible(note)).toHaveText(original)
      await note.getByRole('button', { name: 'Expandir seção: Projeto' }).click()
      await expect(visible(note)).toHaveText(['Antes', ...expanded, 'Fim', ...tail])
      await page.keyboard.press('Control+y')
      await expect(note.locator(':scope > *')).toHaveText(remaining)
    } else await expect(visible(note)).toHaveText(original)
    if (otherNote) await page.getByRole('tab', { name: 'Cópias', exact: true }).click()
    const before = otherNote ? [] : cut ? ['Antes', 'Fim'] : ['Antes', 'Projeto', 'Fim']
    const blank = note.locator(':scope > p[data-indent="4"]')
    await blank.click()
    await page.keyboard.press('Control+v')
    const closed = [...before, 'Destino', 'Projeto', 'Texto externo']
    await expect(visible(note)).toHaveText(closed)
    await page.keyboard.press('Control+z')
    await expect(visible(note)).toHaveText([...before, 'Destino', '', 'Texto externo'])
    await expect(blank).toHaveCount(1)
    await page.keyboard.press('Control+y')
    await expect(visible(note)).toHaveText(closed)
    await closeTestApp(app)
    const reopened = await launch(dataDir)
    try {
      const loaded = editor(await reopened.firstWindow())
      await expect(visible(loaded)).toHaveText(closed)
      await loaded.getByRole('button', { name: 'Expandir seção: Projeto' }).last().click()
      await expect(visible(loaded)).toHaveText([...before, 'Destino', ...expanded, 'Texto externo'])
      await loaded.getByRole('button', { name: 'Expandir seção: Custos' }).click()
      await expect(visible(loaded)).toHaveText([...before, 'Destino', ...section, 'Texto externo'])
      for (const [i, text] of section.entries())
        await expect(loaded.getByText(text, { exact: true }).last()).toHaveAttribute('data-indent', i < 2 ? '6' : '7')
    } finally { await closeTestApp(reopened) }
  })
}

test('colar o título em outro recuo mantém a lista interna fechada e adapta só os marcadores automáticos', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const source = ['## Compras', '<ol><li><p>Material</p><ul><li><p>Papel</p></li>' +
      '<li data-marker-style="hollow-spade"><p>Tinta</p></li></ul></li></ol>',
      '## Destino', '<p data-indent="1"></p>', '## Fim']
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ showListFoldControls: true })
    await api.savePage(id, source.join('\n\n'), (await api.readPage(id)).revision)
  })
  await page.reload()
  const note = editor(page)
  const markers = () => note.locator('li').evaluateAll(items => items.map(item => item.getAttribute('data-list-marker')))
  await expect.poll(markers).toEqual(['1.', '◦', '♤'])
  for (const label of ['item: Material', 'seção: Compras'])
    await note.getByRole('button', { name: 'Recolher ' + label, exact: true }).click()
  await note.locator('h2').first().click()
  await page.keyboard.press('Control+t')
  await page.keyboard.press('Control+c')
  await note.locator(':scope > p[data-indent="1"]').click()
  await page.keyboard.press('Control+v')
  await expect.poll(markers).toEqual(['1.', '◦', '♤', 'a.', '▪', '♤'])
  await expect(visible(note)).toHaveText(['Compras', 'Destino', 'Compras', 'Fim'])
  await note.getByRole('button', { name: 'Expandir seção: Compras' }).last().click()
  await expect(note.locator('li:visible > p')).toHaveText(['Material'])
  await note.getByRole('button', { name: 'Expandir item: Material' }).click()
  await expect(note.locator('li:visible > p')).toHaveText(['Material', 'Papel', 'Tinta'])
})

test('Ctrl+A transfere títulos iguais em estados distintos sem ocultar o parágrafo criado depois de recolher', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const source = await api.create('page', null, 'Origem',
      '# Plano\n\n## Custos\n\nJaneiro\n\n<p></p>\n\n# Plano\n\n## Custos\n\nFevereiro')
    const target = await api.create('page', null, 'Destino', 'Aqui')
    await api.setPreferences({ openPageIds: [source.id, target.id], lastPageId: source.id })
  })
  await page.reload()
  const note = editor(page)
  await note.getByRole('button', { name: 'Recolher seção: Custos' }).first().click()
  await note.locator('p:visible').first().click()
  await page.keyboard.insertText('Fora de Custos')
  await note.getByRole('button', { name: 'Recolher seção: Plano' }).first().click()
  const titles = ['Plano', 'Plano', 'Custos', 'Fevereiro']
  await expect(visible(note)).toHaveText(titles)
  await note.locator('h1').first().click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+c')
  await page.getByRole('tab', { name: 'Destino', exact: true }).click()
  await note.getByText('Aqui', { exact: true }).click()
  for (const key of ['End', 'Enter', 'Control+v']) await page.keyboard.press(key)
  await expect(visible(note)).toHaveText(['Aqui', ...titles])
  await note.getByRole('button', { name: 'Expandir seção: Plano' }).click()
  await expect(visible(note)).toHaveText(['Aqui', 'Plano', 'Custos', 'Fora de Custos', 'Plano', 'Custos', 'Fevereiro'])
  await note.getByRole('button', { name: 'Expandir seção: Custos' }).click()
  await expect(note.getByText('Janeiro', { exact: true })).toBeVisible()
})
