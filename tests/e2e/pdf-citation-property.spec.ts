import { mediaPath } from '../synthetic/paths'
import { expect, test } from './studyFixture'
import { currentPdfPage } from './pdf'

test('a citação abre o PDF da propriedade até que essa leitura seja removida do cabeçalho', async ({ page }) => {
  await page.evaluate(async path => {
    const api = window.desktop
    const pageId = (await api.preferences()).lastPageId!
    const file = await api.importMedia(path)
    const copy = await api.attachmentDocument(file, { type: 'copy', name: 'Revisão.pdf', clean: true })
    await api.updateHeaders((await api.headers()).revision, { type: 'page', pageId, layout: {
      fields: [
        { kind: 'name' },
        { kind: 'file', name: 'Original', value: file.src, title: file.name, display: 'link' },
        { kind: 'file', name: 'Revisão', value: file.src, title: copy.name, documentId: copy.id, display: 'link', mark: 2 },
      ],
    } })
  }, mediaPath('duas-paginas.pdf'))
  await page.reload()

  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const citation = editor.locator('a[data-library-link="pdf"]')
  const reader = page.getByRole('complementary', { name: 'Leitor lateral' })
  const action = (name: string) => reader.getByRole('button', { name, exact: true })
  await page.getByRole('button', { name: 'Abrir Revisão', exact: true }).click()
  await expect(currentPdfPage(reader).locator('.pdf-text-layer')).toContainText('Orbita 2')
  await action('Cor 1').click()
  await action('Destinos e aparência').click()
  await action('Concluir').click()
  await action('Adicionar marcador').click()
  await expect(citation).toHaveCount(1)
  await action('Fechar leitor').click()
  await expect(reader).toHaveCount(0)

  const dialog = page.locator('dialog.pdf-reference')
  for (const method of ['Escape', 'button']) {
    if (method === 'button') await page.reload()
    await citation.click()
    await expect(currentPdfPage(dialog)).toHaveAttribute('data-page', '2')
    await expect(currentPdfPage(dialog).locator('.pdf-note-pin')).toBeVisible()
    if (method === 'Escape') await page.keyboard.press('Escape')
    else await dialog.getByRole('button', { name: /^Fechar(?: · Revisão\.pdf)?$/ }).click()
    await expect(dialog).toHaveCount(0)
  }

  // The original still references the same file, but has its own marks.
  await page.getByRole('button', { name: 'Editar propriedade Revisão', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Editar propriedade' })
  await edit.getByRole('button', { name: 'Remover propriedade' }).click()
  await edit.getByRole('button', { name: 'Confirmar alteração' }).click()
  await expect(edit).toBeHidden()
  await expect(page.getByRole('button', { name: 'Abrir Original', exact: true })).toBeVisible()
  await citation.click()
  await expect(page.getByText('Esta leitura de PDF não está em nenhuma nota ativa.', { exact: true })).toBeVisible()
  await expect(dialog).toHaveCount(0)
})
