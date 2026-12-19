import { raster } from '../synthetic/images'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect } from './electronFixture'

test('a preferência alterna as informações da imagem selecionada sem modificar a nota', async ({ page }) => {
  const { id, revision } = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const canvas = document.createElement('canvas')
    canvas.width = 1920
    canvas.height = 1080
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(data => resolve(data!)))
    const { src } = await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()) })
    const markdown = '<img src="' + src + '" alt="Exemplo" width="160">\n'
    return { id, revision: await api.savePage(id, markdown, (await api.readPage(id)).revision) }
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const image = editor.getByAltText('Exemplo', { exact: true })
  const caption = editor.locator('.image-properties')
  const toggle = async (enabled: boolean) => {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Preferências' })
    await dialog.getByRole('searchbox').fill('dimensões originais')
    const field = dialog.getByRole('switch', { name: 'Mostrar informações da imagem selecionada' })
    await expect(field).toBeChecked({ checked: !enabled })
    await field.setChecked(enabled)
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(dialog).toBeHidden()
  }
  await expect(image).toHaveJSProperty('naturalWidth', 1920)
  await image.click()
  await expect(image).toHaveClass(/ProseMirror-selectednode/)
  await expect(caption).toHaveCount(0)
  await toggle(true)
  await expect(caption).toBeVisible()
  await expect(caption).toHaveText('PNG · 1920 × 1080 px')
  await expect(image).toHaveCSS('width', '160px')
  await page.reload()
  await image.click()
  await expect(caption).toHaveText('PNG · 1920 × 1080 px')
  await toggle(false)
  await expect(caption).toHaveCount(0)
  await expect(image).toHaveClass(/ProseMirror-selectednode/)
  expect(await page.evaluate(async id => (await window.desktop.readPage(id)).revision, id)).toBe(revision)
})

test('anexo local continua visível depois de apagar a imagem de origem e reabrir a página', async ({
  app,
  page,
  dataDir,
}) => {
  const path = join(dataDir, 'Figura de estudo.png')
  const png = raster('png')
  await writeFile(path, png)
  await app.evaluate(({ dialog }, filePath) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [filePath] }
    }
  }, path)
  const editor = page.locator('.tiptap')
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.getByRole('button', { name: 'Inserir imagem', exact: true }).click()
  const image = editor.getByAltText('Figura de estudo')
  await expect(image).toHaveAttribute('src', /^folio-asset:\/\/local\/[a-f0-9-]+\.png$/)
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(2)

  const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
  const markdown = join(dataDir, 'pages', id + '.md')
  await page.keyboard.press('Control+s')
  await expect
    .poll(() => readFile(markdown, 'utf8'))
    .toMatch(/!\[Figura de estudo\]\(\.\.\/assets\/[a-f0-9-]+\.png\)/)
  await unlink(path)
  await page.reload()
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(2)
})

test('imagens largas e altas cabem inteiras na coluna e conservam as dimensões do anexo', async ({ page }) => {
  const dimensions = [[2400, 800], [600, 2400], [32, 16]]
  await page.evaluate(async sizes => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const paragraphs: string[] = []
    for (const [width, height] of sizes) {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!)))
      const { src } = await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()) })
      paragraphs.push('<p data-indent="2"><img src="' + src + '" alt="Figura ' + width + '"></p>')
    }
    await api.savePage(id, paragraphs.join('\n\n'), (await api.readPage(id)).revision)
    await api.setPreferences({ pageWidth: 440 })
  }, dimensions)
  await page.reload()
  for (const [width, height] of dimensions) {
    const image = page.getByRole('img', { name: 'Figura ' + width, exact: true })
    await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(width)
    const size = await image.evaluate(el => {
      const rect = el.getBoundingClientRect()
      const column = el.closest('.tiptap')!.getBoundingClientRect()
      return { width: rect.width, height: rect.height, room: column.right - rect.left,
        maxHeight: innerHeight * 0.75, originalHeight: (el as HTMLImageElement).naturalHeight }
    })
    expect(size.originalHeight).toBe(height)
    expect(size.width).toBeLessThanOrEqual(size.room + 1)
    expect(size.height).toBeLessThanOrEqual(size.maxHeight + 1)
    expect(size.width / size.height).toBeCloseTo(width / height, 2)
    if (width === 32) expect(size.width).toBe(32)
  }
})
