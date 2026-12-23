import { mediaPath } from '../synthetic/paths'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { closeTestApp } from './electronFixture'
import { expect, launch, test } from './studyFixture'
import { currentPdfPage } from './pdf'
import { openTreeNoteInNewTab } from './tree'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const pdfs = (page: Page) => editor(page).locator('figure.document-file')
const origin = 'Livro.pdf'

async function book(page: Page) {
  await page.evaluate(async path => {
    const api = window.desktop
    const { src } = await api.importMedia(path)
    const id = (await api.preferences()).lastPageId!
    const markdown = '<figure data-notarium="document"><a href="' + src + '">Livro.pdf</a></figure>\n\nFim'
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, mediaPath('duas-paginas.pdf'))
  await page.reload()
  const card = pdfs(page).first()
  await card.getByRole('button', { name: /^Abrir PDF na nota/ }).click()
  await card.getByRole('button', { name: 'Adicionar marcador' }).click()
  await expect(card.getByRole('button', { name: 'Página marcada' })).toBeVisible()
  await currentPdfPage(card).locator('.pdf-text-layer').getByText('Orbita 1', { exact: true }).dblclick({ position: { x: 6, y: 5 } })
  await card.getByRole('button', { name: 'Destacar seleção', exact: true }).click()
  await expect(currentPdfPage(card).locator('.pdf-highlight').first()).toBeVisible()
  await card.getByRole('button', { name: /Recolher documento/ }).click()
  return card
}

async function copyDialog(page: Page, item: Locator) {
  await item.click({ button: 'right' })
  await page.getByRole('button', { name: 'Criar cópia independente…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Criar cópia independente' })
  const name = dialog.getByLabel('Nome da cópia')
  await expect(name).toHaveValue(/cópia/)
  return { dialog, name, create: dialog.getByRole('button', { name: 'Criar cópia', exact: true }) }
}

async function details(page: Page, card: Locator, source: string, bookmarks: number, highlights = 1) {
  await card.locator('figcaption strong').click({ button: 'right' })
  await page.getByRole('button', { name: 'Detalhes do anexo', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Detalhes do anexo' })
  await expect(dialog).toContainText(source)
  await expect(dialog.locator('dt:has-text("Marcadores") + dd')).toHaveText(String(bookmarks))
  await expect(dialog.locator('dt:has-text("Destaques") + dd')).toHaveText(String(highlights))
  const id = await dialog.locator('dt:has-text("Identificador") + dd').innerText()
  await dialog.getByRole('button', { name: 'Fechar detalhes' }).click()
  return id
}

test('a cópia traz os marcadores por padrão e Ctrl+C em outra nota mantém a mesma leitura', async ({ page, dataDir }) => {
  const original = await book(page)
  const { dialog, name, create } = await copyDialog(page, original.locator('strong'))
  await expect(dialog.getByLabel('Copiar anotações, marcadores e progresso')).toBeChecked()
  await name.fill(origin)
  await create.click()
  await expect(dialog.getByRole('alert')).toContainText('outro nome')
  await name.fill('Estudo.pdf')
  await create.click()
  const cards = pdfs(page)
  await expect(cards.locator('figcaption strong')).toHaveText([origin, 'Estudo.pdf'])
  await editor(page).press('Control+z')
  await expect(cards).toHaveCount(1)
  await editor(page).press('Control+y')
  await expect(cards).toHaveCount(2)
  const id = await details(page, cards.last(), 'Cópia independente de ' + origin, 1)
  await cards.last().locator('figcaption strong').click()
  await page.keyboard.press('Control+c')
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await editor(page).press('Control+End')
  await editor(page).press('Enter')
  await editor(page).press('Control+v')
  await expect(cards.locator('figcaption strong')).toHaveText(['Estudo.pdf'])
  await editor(page).press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  expect(await details(page, cards.first(), 'Cópia independente de ' + origin, 1)).toBe(id)
  await cards.getByRole('button', { name: /^Abrir PDF na nota/ }).click()
  await cards.getByRole('button', { name: /Marcadores e destaques/ }).click()
  await expect(cards.getByRole('button', { name: 'Página 1', exact: true })).toBeVisible()
  await cards.getByRole('button', { name: /Remover marcador/ }).click()
  await cards.getByRole('button', { name: 'Confirmar remoção' }).click()
  await expect(cards.getByRole('button', { name: 'Adicionar marcador' })).toBeEnabled()
  await page.getByRole('tab', { name: /Artigo 5º$/ }).click()
  await expect(cards).toHaveCount(2)
  expect(await details(page, cards.last(), 'Cópia independente de ' + origin, 0)).toBe(id)
  expect(await details(page, cards.first(), 'Anexo original', 1)).not.toBe(id)
  expect((await readdir(join(dataDir, 'assets'))).filter(s => s.endsWith('.pdf'))).toHaveLength(1)
})

test('começar em branco cria uma leitura sem marcadores e preserva a de origem', async ({ page }) => {
  const original = await book(page)
  const { dialog, name, create } = await copyDialog(page, original.locator('strong'))
  await name.fill('Revisão.pdf')
  await dialog.getByLabel('Começar em branco').check()
  await create.click()
  await expect(pdfs(page)).toHaveCount(2)
  await editor(page).press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await details(page, pdfs(page).last(), 'Cópia independente de ' + origin, 0, 0)
  await details(page, pdfs(page).first(), 'Anexo original', 1)
})

test('a imagem compartilhada mantém uma largura por ocorrência e a cópia independente usa o mesmo arquivo', async ({ page, dataDir }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const png = document.createElement('canvas').toDataURL().split(',')[1]
    const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0))
    const { src } = await api.importImage({ kind: 'bytes', bytes, name: 'Mapa.png' })
    const second = await api.importImage({ kind: 'bytes', bytes, name: 'Outro.png' })
    const md = '<img src="' + src + '" alt="Mapa" width="120">\n\n<img src="' + second.src + '" alt="Outro" width="180">'
    await api.savePage(id, md, (await api.readPage(id)).revision)
  })
  await page.reload()
  const images = editor(page).locator('img[data-page-image]')
  await expect(images).toHaveCount(2)
  const { name, create } = await copyDialog(page, images.first())
  await name.fill('Esboço')
  await create.click()
  await expect(images).toHaveCount(3)
  const copy = images.nth(1)
  await copy.click({ button: 'right' })
  await page.getByRole('button', { name: 'Redimensionar', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Tamanho do objeto…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Tamanho do objeto' })
  await dialog.getByRole('spinbutton', { name: 'Largura', exact: true }).fill('240')
  await dialog.getByRole('button', { name: 'Aplicar' }).click()
  await expect(copy).toHaveAttribute('width', '240')
  await editor(page).press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(images).toHaveCount(3)
  await expect(copy).toHaveAttribute('alt', 'Esboço')
  await expect(copy).toHaveAttribute('data-document-id', /^[\da-f-]{36}$/)
  expect(await images.evaluateAll(nodes => nodes.map(n => n.getAttribute('width')))).toEqual(['120', '240', '180'])
  expect(new Set(await images.evaluateAll(nodes => nodes.map(n => n.getAttribute('src')))).size).toBe(1)
  expect((await readdir(join(dataDir, 'assets'))).filter(s => s.endsWith('.png'))).toHaveLength(1)
})

test('retoma o PDF e preserva um comentário na leitura após reabrir', async ({ page }) => {
  const card = await book(page)
  const open = () => card.getByRole('button', { name: /^Abrir PDF na nota/ }).click()
  await open()
  await card.getByRole('button', { name: 'Marcadores e destaques' }).click()
  await card.getByRole('button', { name: 'Comentar' }).first().click()
  await card.getByLabel('Comentário', { exact: true }).fill('Resumo do capítulo')
  await card.getByRole('button', { name: 'Salvar comentário' }).click()
  await expect(card.getByText('Resumo do capítulo', { exact: true })).toBeVisible()
  await card.getByRole('button', { name: 'Próxima página' }).click()
  const current = currentPdfPage(card)
  await expect(current.locator('canvas')).toHaveAttribute('aria-label', 'Página 2')
  await page.reload()
  await open()
  await expect(current.locator('canvas')).toHaveAttribute('aria-label', 'Página 2')
  await card.getByRole('button', { name: 'Marcadores e destaques' }).click()
  await expect(card.getByText('Resumo do capítulo', { exact: true })).toBeVisible()
  await card.getByRole('button', { name: 'Página 1', exact: true }).click()
  await expect(current.locator('canvas')).toHaveAttribute('aria-label', 'Página 1')
  await expect(current.locator('.pdf-highlight').first()).toBeVisible()
})

test('a posição do áudio pertence ao documento mesmo com vários cartões', async ({ page }) => {
  const ref = await page.evaluate(async file => {
    const api = window.desktop
    const attachment = await api.importMedia(file)
    const id = (await api.preferences()).lastPageId!
    const figure = '<figure data-notarium="media"><a href="' + attachment.src + '">' + attachment.name + '</a></figure>'
    await api.savePage(id, figure + '\n\n' + figure, (await api.readPage(id)).revision)
    return attachment
  }, mediaPath('playback/audio.mp3'))
  await page.reload()
  const cards = editor(page).locator('figure.media-file')
  const play = (i: number) => cards.nth(i).getByRole('button', { name: /^Reproduzir áudio/ }).click()
  await play(0)
  const first = cards.first().locator('audio')
  await expect.poll(() => first.evaluate(el => (el as HTMLAudioElement).currentTime)).toBeGreaterThan(.02)
  await first.evaluate((el: HTMLAudioElement) => { el.pause(); el.currentTime = 1.1 })
  await expect.poll(() => page.evaluate(async ref => (await window.desktop.attachmentDocument(ref)).position, ref)).toBe(1.1)
  await page.reload()
  await cards.last().evaluate(card => {
    card.addEventListener('seeked', event => {
      const audio = event.target as HTMLAudioElement
      audio.pause()
      card.setAttribute('data-resumed-at', String(audio.currentTime))
    }, { capture: true, once: true })
  })
  await play(1)
  await expect.poll(async () => Number(await cards.last().getAttribute('data-resumed-at'))).toBeGreaterThanOrEqual(1)
})

test('trocar de cartão do mesmo vídeo sem pausar retoma no instante da troca', async ({ page, app, dataDir }) => {
  const ref = await page.evaluate(async file => {
    const api = window.desktop
    const attachment = await api.importMedia(file)
    const id = (await api.preferences()).lastPageId!
    const card = '<figure data-notarium="media"><a href="' + attachment.src + '">Aula.mp4</a></figure>'
    await api.savePage(id, card + '\n\n' + card, (await api.readPage(id)).revision)
    await api.setPreferences({ localMediaMode: 'click', showLocalVideoThumbnails: false })
    return attachment
  }, mediaPath('playback/video.mp4'))
  await page.reload()
  const cards = (win: Page) => editor(win).locator('figure.media-file')
  const play = (card: Locator) => card.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const firstPlaying = async (card: Locator) => {
    await expect(card.locator('video')).toHaveCount(0)
    await card.evaluate(el => {
      el.addEventListener('playing', event => {
        const video = event.target as HTMLVideoElement
        el.setAttribute('data-resumed-at', String(video.currentTime))
        video.pause()
      }, { capture: true, once: true })
    })
    await play(card)
    await expect(card).toHaveAttribute('data-resumed-at', /.+/)
    return Number(await card.getAttribute('data-resumed-at'))
  }
  await expect(cards(page)).toHaveCount(2)
  await play(cards(page).first())
  const first = cards(page).first().locator('video')
  const time = () => first.evaluate((video: HTMLVideoElement) => video.currentTime)
  await expect.poll(time).toBeGreaterThan(.35)
  await expect(first).toHaveJSProperty('paused', false)
  // Only the automatic pause will save these first seconds of playback.
  expect(await page.evaluate(async ref => (await window.desktop.attachmentDocument(ref)).position, ref)).toBe(0)
  const resumed = await firstPlaying(cards(page).last())
  await expect(first).toHaveJSProperty('paused', true)
  const stopped = await time()
  expect(stopped).toBeGreaterThan(.35)
  expect(stopped).toBeLessThan(10)
  expect.soft(resumed).toBeCloseTo(stopped, 1)

  await cards(page).last().locator('video').evaluate((video: HTMLVideoElement) => { video.currentTime = 1.75 })
  await expect.poll(() => page.evaluate(async ref => (await window.desktop.attachmentDocument(ref)).position, ref)).toBe(1.75)
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    expect(await firstPlaying(cards(await reopened.firstWindow()).first())).toBeCloseTo(1.75, 1)
  } finally {
    await closeTestApp(reopened)
  }
})

test('é possível recuperar uma cópia após desfazer a inserção e reabrir a nota', async ({ page }) => {
  const original = await book(page)
  const { name, create } = await copyDialog(page, original.locator('strong'))
  await name.fill('Revisão de sábado')
  await create.click()
  const cards = pdfs(page)
  await expect(cards).toHaveCount(2)
  const id = await details(page, cards.last(), 'Cópia independente de ' + origin, 1)
  await editor(page).press('Control+z')
  await expect(cards).toHaveCount(1)
  await editor(page).press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await original.locator('strong').click({ button: 'right' })
  await page.getByRole('button', { name: 'Detalhes do anexo', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Detalhes do anexo' })
  await dialog.getByRole('combobox').selectOption({ label: 'Revisão de sábado' })
  await dialog.getByRole('button', { name: 'Inserir referência' }).click()
  await expect(cards).toHaveCount(2)
  expect(await details(page, cards.last(), 'Cópia independente de ' + origin, 1)).toBe(id)
})
