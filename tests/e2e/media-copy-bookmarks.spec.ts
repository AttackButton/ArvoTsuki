import { mediaPath } from '../synthetic/paths'
import type { Locator } from '@playwright/test'
import { animation, raster } from '../synthetic/images'
import { expect, test } from './electronFixture'

async function openDialog(target: Locator, command: string) {
  const page = target.page()
  await target.click({ button: 'right' })
  await page.getByRole('button', { name: command, exact: true }).click()
  return page.getByRole('dialog', { name: command.replace(/…$/, ''), exact: true })
}

async function createCopy(target: Locator, label: string, name: string, clean = false) {
  const dialog = await openDialog(target, 'Criar cópia independente…')
  await expect(dialog.getByLabel(label, { exact: true })).toBeChecked()
  await dialog.getByLabel('Nome da cópia').fill(name)
  if (clean) await dialog.getByLabel('Começar em branco').check()
  await dialog.getByRole('button', { name: 'Criar cópia', exact: true }).click()
  await expect(dialog).toBeHidden()
}

for (const format of ['mp4', 'webm', 'mkv', 'gif', 'webp'] as const) {
  test(format.toUpperCase() + ' separa marcadores por cópia e compartilha edições entre referências', async ({ page }) => {
    const image = format === 'gif' || format === 'webp'
      ? { name: 'Quadros.' + format, data: animation(format).toString('base64') } : undefined
    const ref = await page.evaluate(async ({ image, path }) => {
      const api = window.desktop
      const file = image ? await api.importImage({
        kind: 'bytes', name: image.name, bytes: Uint8Array.from(atob(image.data), c => c.charCodeAt(0)),
      }) : await api.importMedia(path)
      const src = file.src, name = 'name' in file ? file.name : file.alt
      const card = image ? '![' + name + '](' + src + ')' :
        '<figure data-notarium="media"><a href="' + src + '">' + name + '</a></figure>'
      const note = await api.create('page', null, 'Trechos', 'Início\n\n' + card + '\n\nFim')
      await api.setPreferences({
        lastPageId: note.id, openPageIds: [note.id], localAnimationMode: 'click', localMediaMode: 'click',
        showLocalVideoThumbnails: false,
      })
      if (!image) await api.attachmentDocument({ src, name }, { type: 'position', position: .75 })
      await api.mediaBookmarks(src, { type: 'add', seconds: .125, title: 'Original' })
      return { src, name }
    }, { image, path: image ? '' : mediaPath('playback/video.' + format) })
    await page.reload()
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    const targets = editor.locator(image ? '.animation-card img[data-page-image]' : 'figure.media-file figcaption strong')
    const badges = editor.locator(image ? '.image-occurrence-count' : '.video-occurrence-count')
    const label = image ? 'Copiar marcadores de tempo' : 'Copiar marcadores de tempo e progresso'
    await createCopy(targets.first(), label, 'Estudo')
    await expect(targets).toHaveCount(2)
    const list = await openDialog(targets.last(), 'Marcadores desta mídia')
    await expect(list.locator('.media-bookmark-seek span')).toHaveText(['Original'])
    await list.getByRole('button', { name: /Editar marcador em/ }).click()
    const edit = page.getByRole('dialog', { name: 'Editar marcador' })
    await edit.getByLabel('Instante', { exact: true }).fill('0:00.250')
    await edit.getByLabel('Título (opcional)').fill('Revisado')
    await edit.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(list.locator('.media-bookmark-seek span')).toHaveText(['Revisado'])
    await list.getByRole('button', { name: 'Fechar', exact: true }).click()
    await createCopy(targets.first(), label, 'Em branco', true)
    await expect(targets).toHaveCount(3)
    await expect(badges).toHaveCount(0)

    const details = await openDialog(targets.first(), 'Detalhes do anexo')
    await details.getByRole('combobox').selectOption({ label: 'Estudo' })
    await details.getByRole('button', { name: 'Inserir referência' }).click()
    await expect(targets).toHaveCount(4)
    await expect(badges).toHaveCount(2)
    await editor.press('Control+s')
    await expect(page.locator('.save-state')).toHaveClass(/saved/)
    await page.reload()
    await expect(badges).toHaveCount(2)
    await expect(badges.first()).toHaveAttribute('data-count', '2')
    const [original, study, blank] = await page.evaluate(async ref => {
      const api = window.desktop
      const original = await api.attachmentDocument(ref)
      return Promise.all([ref.name, 'Estudo', 'Em branco'].map(async name => {
        const documentId = original.related?.find(doc => doc.name === name)?.id
        const { position } = await api.attachmentDocument({ ...ref, name, documentId })
        return { position, marks: await api.mediaBookmarks(ref.src, undefined, documentId) }
      }))
    }, ref)
    expect(original.marks).toMatchObject([{ seconds: .125, title: 'Original' }])
    expect(study.marks).toMatchObject([{ seconds: .25, title: 'Revisado' }])
    expect(study.marks[0].id).not.toBe(original.marks[0].id)
    expect(blank.marks).toEqual([])
    if (!image) expect([original.position, study.position, blank.position]).toEqual([.75, .75, 0])
    const linked = await openDialog(targets.nth(1), 'Marcadores desta mídia')
    await linked.getByRole('button', { name: '0:00.250 Revisado', exact: true }).click()
    if (image) {
      await expect.poll(() => editor.locator('canvas').evaluate((canvas: HTMLCanvasElement) =>
        canvas.getContext('2d')!.getImageData(10, 10, 1, 1).data[2])).toBeGreaterThan(230)
    } else {
      await expect(editor.locator('video')).toHaveJSProperty('videoWidth', 64)
    }
  })
}

test('imagens estáticas não oferecem marcadores nem opções de progresso na cópia', async ({ page }) => {
  await page.evaluate(async files => {
    const api = window.desktop
    const images = []
    for (const { name, data } of files) {
      const { src } = await api.importImage({
        kind: 'bytes', name, bytes: Uint8Array.from(atob(data), c => c.charCodeAt(0)),
      })
      images.push('<img src="' + src + '" alt="' + name + '" width="80">')
    }
    const note = await api.create('page', null, 'Figuras', images.join('\n\n'))
    await api.setPreferences({ lastPageId: note.id, openPageIds: [note.id] })
  }, (['webp', 'gif'] as const).map(format => ({
    name: 'Fixa.' + format, data: raster(format).toString('base64'),
  })))
  await page.reload()
  const images = page.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('img[data-page-image]')
  await expect(images).toHaveCount(2)
  await expect(page.locator('.animation-card.animation-still')).toHaveCount(2)
  for (const image of await images.all()) {
    const dialog = await openDialog(image, 'Criar cópia independente…')
    await expect(dialog.getByLabel('Nome da cópia')).toBeVisible()
    await expect(dialog.getByRole('radio')).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Cancelar' }).click()
  }
})
