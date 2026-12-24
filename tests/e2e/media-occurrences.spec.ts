import { mediaPath } from '../synthetic/paths'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function prepare(page: Page) {
  await page.evaluate(async path => {
    const api = window.desktop
    const png = document.createElement('canvas').toDataURL().split(',')[1]
    const { src } = await api.importImage({
      kind: 'bytes', name: 'Mapa.png', bytes: Uint8Array.from(atob(png), c => c.charCodeAt(0)),
    })
    const video = await api.importMedia(path)
    const imageCopy = await api.attachmentDocument({ src, name: 'Mapa.png' },
      { type: 'copy', name: 'Esboço.png', clean: true })
    const videoCopy = await api.attachmentDocument(video, { type: 'copy', name: 'Trecho.mp4', clean: true })
    const image = '<img src="' + src + '" alt="Mapa" width="120">'
    const card = '<figure data-notarium="media"><a href="' + video.src + '">Aula.mp4</a></figure>'
    const aula = await api.create('page', null, 'Aula', [
      '# Legenda', 'Veja ![Figura](' + src + ') no texto.', '# Tabela',
      '<table><tr><td>' + image + '</td></tr></table>', '# Demonstração', card,
    ].join('\n\n'))
    await api.create('page', null, 'Resumo', ['# Diagrama', image, '# Exercício', card].join('\n\n'))
    await api.create('page', null, 'Independentes', [
      '<img data-document-id="' + imageCopy.id + '" src="' + src + '" alt="Esboço">',
      '<figure data-notarium="media" data-document-id="' + videoCopy.id +
        '"><a href="' + video.src + '">Trecho.mp4</a></figure>',
    ].join('\n\n'))
    await api.setPreferences({
      lastPageId: aula.id, openPageIds: [aula.id], showLinkCounts: false, confirmSingleMediaDeletion: false,
      localMediaMode: 'click', showLocalVideoThumbnails: false,
    })
  }, mediaPath('playback/video.mp4'))
  await page.reload()
  const tab = page.getByRole('tab', { selected: true })
  await expect(tab).toHaveText('Aula')
  const images = page.locator('.image-occurrence-count:visible')
  const videos = page.locator('.video-occurrence-count:visible')
  const menu = page.locator('.media-occurrences-menu')
  const current = menu.locator('.media-occurrence-go[aria-current="location"]')
  const go = (section: string) => menu.locator('.media-occurrence-go').filter({ hasText: section }).click()
  return { tab, images, videos, menu, current, go }
}

async function expectCounts(buttons: Locator, ...values: string[]) {
  await expect.poll(() => buttons.evaluateAll(nodes => nodes.map(node =>
    getComputedStyle(node, '::before').content))).toEqual(values.map(value => JSON.stringify(value)))
}

async function expectSelected(target: Locator) {
  await expect(target).toHaveClass(/ProseMirror-selectednode/)
  await expect(target).toBeInViewport()
}

test('a mesma imagem no texto, na tabela e em outra nota exclui a cópia independente', async ({ page }) => {
  const { tab, images, menu, current, go } = await prepare(page)
  await expectCounts(images, '3', '3')
  await expect(images.first()).toHaveAttribute('title', 'Outras notas com esta imagem')
  await images.first().click()
  await expect(menu).toContainText('3 ocorrências em 2 notas')
  await expect(menu).not.toContainText('Independentes')
  await expect(current).toContainText('Legenda')
  await go('Tabela')
  await expectSelected(editor(page).locator('td img[data-page-image]'))
  await images.last().click()
  await expect(current).toContainText('Tabela')
  await go('Diagrama')
  await expect(tab).toHaveText('Resumo')
  await expectSelected(editor(page).getByAltText('Mapa'))
  await images.click()
  await go('Legenda')
  await expect(tab).toHaveText('Aula')
  await expectSelected(editor(page).getByAltText('Figura'))
})

test('o vídeo local distingue cópias, navega sem reproduzir e atualiza a contagem ao desfazer', async ({ page }) => {
  const { tab, videos, menu, current, go } = await prepare(page)
  await expectCounts(videos, '2')
  await expect(videos).toHaveAttribute('title', 'Outras notas com este vídeo')
  await videos.click()
  await expect(menu).toContainText('2 ocorrências em 2 notas')
  await expect(menu).not.toContainText('Independentes')
  await expect(current).toContainText('Demonstração')
  await go('Exercício')
  await expect(tab).toHaveText('Resumo')
  const card = editor(page).locator('figure.media-file')
  await expectSelected(card)
  await expect(card.locator('video')).toHaveCount(0)
  await page.keyboard.press('Delete')
  await expect(card).toHaveCount(0)
  await expect(videos).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expectCounts(videos, '2')
})

test('os números de imagens e vídeos começam ativos e podem ser ocultados separadamente', async ({ page }) => {
  const { images, videos } = await prepare(page)
  const preferences = () => page.evaluate(() => window.desktop.preferences())
  const configure = async (showImages: boolean, showVideos: boolean) => {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    const prefs = page.getByRole('dialog', { name: 'Preferências' })
    await prefs.getByRole('searchbox').fill('número de ocorrências')
    await prefs.getByLabel('Mostrar o número de ocorrências nas imagens locais').setChecked(showImages)
    await prefs.getByLabel('Mostrar o número de ocorrências nos vídeos locais').setChecked(showVideos)
    await prefs.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(prefs).toBeHidden()
  }
  expect(await preferences()).toMatchObject({ showImageOccurrences: true, showVideoOccurrences: true })
  await expectCounts(images, '3', '3')
  await expectCounts(videos, '2')
  await configure(false, true)
  await expect(images).toHaveCount(0)
  await expectCounts(videos, '2')
  await configure(true, false)
  await expectCounts(images, '3', '3')
  await expect(videos).toHaveCount(0)
  await page.reload()
  await expectCounts(images, '3', '3')
  await expect(videos).toHaveCount(0)
  expect(await preferences()).toMatchObject({ showImageOccurrences: true, showVideoOccurrences: false })
})

test('o YouTube mantém só o contador de links e distingue o instante inicial do mesmo vídeo', async ({ page }) => {
  await page.route(/^https:\/\/(?:i\.ytimg\.com|www\.youtube(?:-nocookie)?\.com)\//, route => route.abort())
  await page.evaluate(async () => {
    const api = window.desktop
    const id = 'aBcDeFgHiJk'
    const cards = [15, 60, 15].map((seconds, i) =>
      '<figure data-video-id="' + id + '"><a href="https://www.youtube.com/watch?v=' + id + '&amp;t=' + seconds +
      's"><img src="https://i.ytimg.com/vi/' + id + '/hqdefault.jpg" alt="Trecho ' + i + '" width="280"></a></figure>')
    const note = await api.create('page', null, 'Trechos', cards.join('\n\n'))
    await api.setPreferences({
      lastPageId: note.id, openPageIds: [note.id], showLinkCounts: true, linkCountMode: 'destination',
      fetchYoutubeTitleOnInsert: false,
    })
  })
  await page.reload()
  const body = editor(page)
  await expect(body.locator('figure.youtube-card')).toHaveCount(3)
  const counts = body.locator('.link-occurrence-count.link-card-count')
  await expect.poll(() => counts.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-count'))))
    .toEqual(['2', '1', '2'])
  await expect(page.locator('.video-occurrence-count:visible, .image-occurrence-count:visible')).toHaveCount(0)
  await expect(body.locator('iframe.youtube-player')).toHaveCount(0)
})

test('o número deixa o ícone pequeno livre e acompanha a imagem maior sem entrar no Markdown', async ({ page }) => {
  const { id, original } = await page.evaluate(async () => {
    const api = window.desktop
    const canvas = document.createElement('canvas')
    const lines = []
    for (const size of [16, 102]) {
      canvas.width = canvas.height = size
      const { src } = await api.importImage({ kind: 'bytes', name: 'Imagem.png',
        bytes: Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0)) })
      const image = '![Figura](' + src + ')'
      lines.push('Antes ' + image + ' e ' + image + ' depois')
    }
    const note = await api.create('page', null, 'Ícones', lines.join('\n\n'))
    await api.setPreferences({ lastPageId: note.id, openPageIds: [note.id] })
    return { id: note.id, original: (await api.readPage(note.id)).markdown }
  })
  await page.reload()
  const badges = editor(page).locator('.image-occurrence-count')
  await expectCounts(badges, '2', '2', '2', '2')
  await expect(editor(page).locator('p')).toHaveText(['Antes e depois', 'Antes e depois'])
  await expect(badges.first()).toHaveAttribute('title', 'Outras ocorrências nesta nota')
  await expect.poll(() => editor(page).evaluate(el => {
    const images = Array.from(el.querySelectorAll('img[data-page-image]'))
    return Array.from(el.querySelectorAll('.image-occurrence-count')).map((b, index) => {
      const rect = b.getBoundingClientRect(), image = images[index].getBoundingClientRect()
      return index < 2 ? rect.left >= image.right : rect.left >= image.left && rect.right <= image.right &&
        rect.top >= image.top && rect.bottom <= image.bottom
    })
  })).toEqual([true, true, true, true])
  await badges.last().press('Enter')
  const choices = page.locator('.media-occurrence-go')
  await expect(choices).toHaveCount(2)
  await choices.first().click()
  await expectSelected(editor(page).locator('img[data-page-image]').nth(2))
  await page.keyboard.press('Control+s')
  expect(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).toEqual(original)
})

test('editar acima do vídeo e consultar as ocorrências preserva o player em reprodução', async ({ page }) => {
  const { videos, menu, current } = await prepare(page)
  await expectCounts(videos, '2')
  const body = editor(page)
  await body.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const video = body.locator('.media-file video')
  await expect(video).toHaveJSProperty('paused', false)
  await video.evaluate(el => { el.dataset.initial = 'sim' })
  await body.getByRole('heading', { name: 'Demonstração' }).click()
  await page.keyboard.press('End')
  await page.keyboard.insertText(' ao vivo')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Nova linha')
  await videos.click()
  await expect(current).toContainText('Demonstração ao vivo')
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(video).toHaveAttribute('data-initial', 'sim')
  await expect(video).toHaveJSProperty('paused', false)
})
