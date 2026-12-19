import { mediaPath } from '../synthetic/paths'
import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { currentPdfPage } from './pdf'

async function withMaterials(page: Page, files: Record<string, string>) {
  const attachments = await page.evaluate(async paths => {
    const api = window.desktop
    const pageId = (await api.preferences()).lastPageId!
    const entries = await Promise.all(paths.map(async ([name, path]) => [name, await api.importMedia(path)] as const))
    await api.updateHeaders((await api.headers()).revision, { type: 'page', pageId, layout: {
      fields: [{ kind: 'name' }, ...entries.map(([name, { src, name: title }]) =>
        ({ kind: 'file' as const, name, value: src, title, display: 'link' as const }))],
    } })
    return Object.fromEntries(entries)
  }, Object.entries(files).map(([name, file]) => [name, mediaPath(file)]))
  await page.reload()
  const reader = page.getByRole('complementary', { name: 'Leitor lateral' })
  const open = (name: string) => page.getByRole('button', { name: 'Abrir ' + name, exact: true })
  const action = (name: string) => reader.getByRole('button', { name, exact: true })
  const position = (name: string) => page.evaluate(async ref => (await window.desktop.attachmentDocument(ref)).position,
    attachments[name])
  return { reader, open, action, position }
}

test('o PDF abre na página marcada, preserva os marcadores do anexo e permite retomar a leitura', async ({ page }) => {
  const { reader, open, action, position } = await withMaterials(page, { Apostila: 'duas-paginas.pdf' })
  const book = open('Apostila')
  const number = reader.getByLabel('Número da página')
  const text = currentPdfPage(reader).locator('.pdf-text-layer')
  await book.click()
  await expect(text).toContainText('Orbita 1')
  await number.fill('3')
  await action('Marcar página').click()
  await expect(reader.getByRole('alert')).toContainText('1 a 2')
  await number.fill('2')
  await action('Marcar página').click()
  await expect(text).toContainText('Orbita 2')
  await expect(book).toContainText('pág. 2')
  await action('Adicionar marcador').click()
  await expect(action('Página marcada')).toBeVisible()
  await number.fill('1')
  await action('Ir').click()
  await expect(text).toContainText('Orbita 1')
  await expect.poll(() => position('Apostila')).toBe(1)
  await action('Fechar leitor').click()
  await expect(reader).toHaveCount(0)
  await page.reload()
  await book.click()
  await expect(text).toContainText('Orbita 2')
  await expect(action('Página marcada')).toBeVisible()
  expect(await position('Apostila')).toBe(1)
  await action('Retomar em pág. 1').click()
  await expect(text).toContainText('Orbita 1')
  await expect(book).toContainText('pág. 2')
  await action('Remover marca').click()
  await expect(book).not.toContainText('pág. 2')
  await action('Fechar leitor').click()
  await book.click()
  await expect(number).toHaveValue('1')
})

test('áudio e vídeo separam o instante da propriedade do ponto de reprodução do anexo', async ({ page }) => {
  const { reader, open, action, position } = await withMaterials(page, {
    Podcast: 'playback/audio.mp3', Aula: 'playback/video.mp4',
  })
  const time = reader.getByLabel('Instante', { exact: true })
  for (const [name, tag] of [['Podcast', 'audio'], ['Aula', 'video']]) {
    const material = open(name)
    const player = reader.locator(tag)
    const current = () => player.evaluate((media: HTMLMediaElement) => media.currentTime)
    await material.click()
    await time.fill('00:03')
    await action('Marcar instante').click()
    await expect(reader.getByRole('alert')).toContainText('00:02')
    await time.fill('00:01')
    await action('Marcar instante').click()
    await expect(material).toContainText('00:01')
    await expect.poll(current).toBeCloseTo(1, 1)
    await time.fill('00:02')
    await action('Ir').click()
    await expect.poll(() => position(name)).toBe(2)
    await action('Fechar leitor').click()
    await expect(reader).toHaveCount(0)
    await material.click()
    await expect.poll(current).toBeCloseTo(1, 1)
    await expect(player).toHaveJSProperty('paused', true)
    await action('Retomar em 00:02').click()
    await expect.poll(current).toBeCloseTo(2, 1)
    await expect(material).toContainText('00:01')
    await action('Fechar leitor').click()
  }
})
