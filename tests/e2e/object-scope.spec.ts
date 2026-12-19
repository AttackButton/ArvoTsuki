import { expect, test } from './electronFixture'

test('tamanho dos objetos respeita filtros, janelas recolhidas e a referência de uma nota fechada', async ({ page }) => {
  await page.route('https://i.ytimg.com/**', route => route.abort())
  const { current, other } = await page.evaluate(async () => {
    const api = window.desktop
    const current = (await api.preferences()).lastPageId!
    const canvas = document.createElement('canvas')
    canvas.width = 520
    canvas.height = 260
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(result => resolve(result!)))
    const { src } = await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()) })
    const youtube = '<figure data-video-id="dQw4w9WgXcQ"><a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">' +
      '<img src="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" alt="Aula" width="400"></a></figure>'
    const pdf = '<figure data-notarium="document" data-width="600" data-height="340"><a href="https://example.com/a.pdf">PDF</a></figure>'
    const site = '<figure data-notarium="website" data-width="480"><a href="https://example.com/">Site</a></figure>'
    const markdown = ['![Foto](' + src + ')', youtube, pdf, site].join('\n\n') + '\n'
    await api.savePage(current, markdown, (await api.readPage(current)).revision)
    const other = await api.create('page', null, 'Outra', site.replace('480', '570'))
    return { current, other: other.id }
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const markdown = (id = current) => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
  const videoWidth = () => editor.locator('figure.youtube-card').evaluate(el => Math.round(el.getBoundingClientRect().width))
  async function sizes() {
    await page.getByRole('button', { name: 'Mais formatação', exact: true }).click()
    await page.getByRole('button', { name: 'Tamanho dos objetos', exact: true }).click()
  }
  await expect.poll(videoWidth).toBe(400)
  await expect.poll(() => editor.locator('img[data-page-image]').evaluate(el => el.getBoundingClientRect().width)).toBe(520)
  await sizes()
  await page.getByRole('checkbox', { name: 'Sites', exact: true }).uncheck()
  await page.getByRole('button', { name: 'Igualar à maior largura' }).click()
  await expect.poll(videoWidth).toBe(520)
  await editor.press('Control+s')
  await expect.poll(markdown).toContain('data-width="520" data-height="340"')
  expect(await markdown()).toContain('data-width="480"')
  await editor.press('Control+z')
  await expect.poll(videoWidth).toBe(400)
  await sizes()
  await page.getByRole('checkbox', { name: 'PDFs', exact: true }).uncheck()
  await page.getByRole('button', { name: 'Aplicar em outras notas…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Tamanho dos objetos' })
  await expect(dialog.getByRole('checkbox', { name: 'PDFs' })).not.toBeChecked()
  await dialog.getByLabel('Ajuste').selectOption('maxWidth')
  await dialog.getByLabel('Aplicar em').selectOption('library')
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect.poll(videoWidth).toBe(570)
  expect(await markdown()).toContain('data-width="600" data-height="340"')
  expect(await markdown()).toContain('data-width="570"')
  expect(await markdown(other)).toContain('data-width="570"')
  await expect(page.locator('webview')).toHaveCount(0)
  await page.getByRole('button', { name: 'Desfazer alteração em lote' }).click()
  await expect.poll(videoWidth).toBe(400)
})
