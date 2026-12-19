import { animation as animatedImage } from '../synthetic/images'
import { mediaPath } from '../synthetic/paths'
import { copyFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'
import { currentPdfPage } from './pdf'

async function mixedNote(page: Page, dataDir: string) {
  await page.route(/^https?:\/\//, route => route.abort())
  const pdf = '98c042fc-a739-47b6-942b-d69fcb426b94.pdf'
  const txt = 'baea0090-6eba-48ab-9ef7-77b87736ba35.txt'
  const gif = '62862cc6-45df-4c83-a697-88d1b50f4bed.gif'
  await copyFile(mediaPath('duas-paginas.pdf'), join(dataDir, 'assets', pdf))
  await writeFile(join(dataDir, 'assets', txt), 'Trecho de texto')
  await writeFile(join(dataDir, 'assets', gif), animatedImage('gif'))
  const note = [
    'Início',
    '![Pisca](../assets/' + gif + ')',
    '<figure data-notarium="document"><a href="../assets/' + pdf + '">Livro</a></figure>',
    '[![Aula](https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg)](https://www.youtube.com/watch?v=dQw4w9WgXcQ)',
    '<figure data-notarium="document"><a href="../assets/' + txt + '">Resumo</a></figure>',
    '<figure data-notarium="website"><a href="http://127.0.0.1:8080/">Guia</a></figure>',
    'Fim',
  ].join('\n\n')
  await page.evaluate(async note => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ localAnimationMode: 'click' })
    await api.savePage(id, note, (await api.readPage(id)).revision)
  }, note)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const animation = editor.locator('.animation-card')
  await expect(animation.locator('img')).toBeVisible()
  const documents = editor.locator('figure.document-file')
  return { editor, animation, pdf: documents.first(), txt: documents.last(),
    youtube: editor.locator('figure.youtube-card'), site: editor.locator('figure.website-card') }
}

async function outlined(editor: Locator, ...items: Locator[]) {
  await expect(editor.locator('.ProseMirror-selectednode, .media-range-selected')).toHaveCount(items.length)
  for (const item of items) {
    await expect(item).toHaveClass(items.length > 1 ? /media-range-selected/ : /ProseMirror-selectednode|media-range-selected/)
    await expect(item).toHaveCSS('outline-style', 'solid')
    await expect(item).toHaveCSS('outline-width', '2px')
  }
}

test('Ctrl alterna GIF, YouTube, PDF, TXT e site sem abrir ou reproduzir e Shift seleciona a faixa inversa', async ({ page, dataDir }) => {
  const { editor, animation, pdf, txt, youtube, site } = await mixedNote(page, dataDir)
  const play = animation.getByRole('button', { name: /^Reproduzir/ })
  const openPdf = pdf.getByRole('button', { name: /^Abrir PDF na nota/ })
  const openTxt = txt.getByRole('button', { name: /^Abrir TXT na nota/ })
  const openSite = site.getByRole('button', { name: 'Abrir site na nota' })
  const toggle = (target: Locator) => target.click({ modifiers: ['Control'] })

  await editor.getByText('Início', { exact: true }).click()
  await toggle(play)
  await outlined(editor, animation)
  await toggle(youtube.locator('.youtube-play'))
  await outlined(editor, animation, youtube)
  await toggle(openSite)
  await toggle(pdf.locator('strong'))
  await toggle(openTxt)
  await outlined(editor, animation, pdf, youtube, txt, site)
  await toggle(openPdf)
  await toggle(txt.locator('strong'))
  await outlined(editor, animation, youtube, site)
  await expect(play).toBeVisible()
  await expect(openPdf).toBeVisible()
  await expect(openTxt).toBeVisible()
  await expect(openSite).toBeVisible()
  await expect(page.locator('webview, iframe.youtube-player, .animation-card canvas')).toHaveCount(0)

  await site.locator('strong').click()
  await outlined(editor, site)
  await play.click({ modifiers: ['Shift'] })
  await outlined(editor, animation, pdf, youtube, txt, site)
  await expect(play).toBeVisible()
})

test('seleção pelas prévias abertas conserva o GIF pausado, a página do PDF e o texto do TXT', async ({ page, dataDir }) => {
  const { editor, animation, pdf, txt } = await mixedNote(page, dataDir)
  await animation.getByRole('button', { name: /^Reproduzir/ }).click()
  await animation.getByRole('button', { name: /^Pausar/ }).click()
  const resume = animation.getByRole('button', { name: /^Retomar/ })
  await expect(resume).toBeVisible()
  await pdf.getByRole('button', { name: /^Abrir PDF na nota/ }).click()
  await pdf.getByRole('button', { name: 'Próxima página' }).click()
  const secondPage = currentPdfPage(pdf).locator('.pdf-text-layer').getByText('Orbita 2', { exact: true })
  await expect(secondPage).toBeVisible()
  await txt.getByRole('button', { name: /^Abrir TXT na nota/ }).click()
  const text = txt.locator('pre')
  await expect(text).toHaveText('Trecho de texto')

  await editor.getByText('Início', { exact: true }).click()
  await text.click({ modifiers: ['Control'] })
  await outlined(editor, txt)
  await secondPage.click({ modifiers: ['Control'] })
  await animation.locator('img').click({ modifiers: ['Control'] })
  await outlined(editor, animation, pdf, txt)
  await resume.click({ modifiers: ['Control'] })
  await outlined(editor, pdf, txt)
  await expect(resume).toBeVisible()
  await expect(pdf.getByRole('spinbutton')).toHaveValue('2')
  await expect(secondPage).toBeVisible()
  await expect(text).toBeVisible()
})
