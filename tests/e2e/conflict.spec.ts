import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect } from './studyFixture'

test('a busca muda somente a cor da fonte e preserva uma nota editada no disco após a prévia', async ({ page, dataDir }) => {
  const ids = await page.evaluate(async () => {
    const api = window.desktop
    const notebook = await api.create('notebook', null, 'Revisão')
    const formatted = await api.create('page', notebook.id, 'Minuta',
      '<p><span style="color:#995522;font-family:Georgia;font-size:18pt">Termo</span> simples.</p>')
    const changed = await api.create('page', notebook.id, 'Parecer', 'Outro termo.')
    await api.setPreferences({ openPageIds: [formatted.id, changed.id], lastPageId: formatted.id })
    return { formatted: formatted.id, changed: changed.id }
  })
  const readOriginal = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, ids.formatted)
  const original = await readOriginal()
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toHaveText('Termo simples.')
  await editor.press('Control+h')
  const panel = page.getByRole('region', { name: 'Localizar e aplicar' })
  await panel.getByLabel('Onde buscar').selectOption('tabs')
  await panel.getByRole('combobox', { name: 'Ação', exact: true }).selectOption('format')
  await panel.getByLabel('Localizar 1', { exact: true }).fill('termo')
  await panel.getByRole('checkbox', { name: 'Cor da fonte' }).check()
  await panel.getByLabel('Hexadecimal da cor da fonte').fill('#226655')
  await panel.getByRole('button', { name: 'Gerar prévia' }).click()
  await expect(panel).toContainText('2 ocorrências em 2 notas')
  const path = join(dataDir, 'pages', ids.changed + '.md')
  const external = 'Parecer atualizado fora do ArcoVerde.\n'
  await writeFile(path, external)
  await panel.getByRole('button', { name: 'Aplicar a todas' }).click()
  const styled = editor.locator('span[style*="color"]').filter({ hasText: 'Termo' })
  await expect(styled).toHaveCSS('color', 'rgb(34, 102, 85)')
  await expect(styled).toHaveCSS('font-family', 'Georgia')
  await expect(styled).toHaveCSS('font-size', '24px')
  await page.getByText('Ver avisos (1)').click()
  await expect(page.locator('.format-summary')).toContainText('Parecer')
  expect(await readFile(path, 'utf8')).toBe(external)
  await page.getByRole('button', { name: 'Desfazer alteração em lote' }).click()
  await expect.poll(readOriginal).toBe(original)
  await expect(styled).toHaveCSS('color', 'rgb(153, 85, 34)')
  expect(await readFile(path, 'utf8')).toBe(external)
})

test('conflito no disco permite cancelar o fechamento e salvar a edição em uma cópia', async ({
  app,
  page,
  dataDir,
}) => {
  const editor = page.locator('.tiptap[contenteditable="true"]')
  await expect(editor.locator('h1')).toHaveText('Direitos fundamentais')
  const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
  const path = join(dataDir, 'pages', id + '.md')
  const external = '# Conteúdo alterado em um editor externo\n'
  await writeFile(path, external)
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('Marcador da minha versao local')

  // Simulate the native "Voltar à nota" choice. The window must remain editable.
  await app.evaluate(({ dialog, BrowserWindow }) => {
    const original = dialog.showMessageBox
    dialog.showMessageBox = async () => {
      dialog.showMessageBox = original
      process.env.FOLIO_CLOSE_DIALOG_SEEN = '1'
      return { response: 0, checkboxChecked: false }
    }
    BrowserWindow.getAllWindows()[0].close()
  })
  await expect.poll(() => app.evaluate(() => process.env.FOLIO_CLOSE_DIALOG_SEEN)).toBe('1')
  await expect(editor).toContainText('Marcador da minha versao local')
  expect(await readFile(path, 'utf8')).toBe(external)

  await page.getByRole('button', { name: 'Salvar cópia', exact: true }).click()
  await expect
    .poll(async () =>
      page.evaluate(async (originalId) => {
        const pages = (await window.desktop.list()).filter(
          (item) => item.kind === 'page' && item.id !== originalId,
        )
        for (const item of pages) {
          if (
            (await window.desktop.readPage(item.id)).markdown.includes('Marcador da minha versao local')
          )
            return item.id
        }
        return ''
      }, id),
    )
    .toBeTruthy()
  expect(await readFile(path, 'utf8')).toBe(external)
})
