import { raster, animation as animatedImage } from '../synthetic/images'
import { mediaPath } from '../synthetic/paths'
import { once } from 'node:events'
import { copyFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { currentPdfPage } from './pdf'
import { openTreeNoteInNewTab } from './tree'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const article = (page: Page) => page.getByRole('tab', { name: /Artigo 5º$/ })

async function panel(page: Page, count: number, menu = 'Exibir') {
  await page.getByRole('button', { name: menu, exact: true }).click()
  const entry = page.getByRole('button', { name: /^Mídias abertas/ })
  await expect(entry).toContainText(String(count))
  await entry.click()
  const dialog = page.getByRole('dialog', { name: 'Mídias abertas' })
  await expect(dialog).toBeVisible()
  await expect(group(dialog, 'Todas')).toContainText(String(count))
  return dialog
}

function group(dialog: Locator, name: string) {
  return dialog.getByRole('button', { name: new RegExp('^' + name) })
}

// The UUID alone identifies the reading. Only repeated references to the
// same file should share it, even when the extensions differ.
const assets = {
  'duas-paginas.pdf': '3383bc6a-0049-4707-a894-ab8e19b227bb.pdf',
  'playback/video.mp4': '3e79a355-d379-46d6-aaf3-ea182bf399d8.mp4',
  'playback/audio.mp3': 'b512ece9-75ae-400b-b4ed-f1b6fac4144b.mp3',
}

async function asset(dataDir: string, path: keyof typeof assets, title: string) {
  const filename = assets[path]
  await copyFile(mediaPath(path), join(dataDir, 'assets', filename))
  const kind = path.endsWith('.pdf') ? 'document' : 'media'
  return '<figure data-notarium="' + kind + '"><a href="../assets/' + filename + '">' + title + '</a></figure>'
}

async function animationAsset(dataDir: string) {
  const animation = '7f62de60-b562-4b22-a94a-0cdd5fc634d3.webp'
  await writeFile(join(dataDir, 'assets', animation), animatedImage('webp'))
  return animation
}

async function seed(page: Page, first: string[], second: string[]) {
  const ids = await page.evaluate(async notes => {
    const api = window.desktop
    const pages = await api.list()
    const ids = [(await api.preferences()).lastPageId!, pages.find(item => item.name === 'ArcoVerde')!.id]
    for (const [index, id] of ids.entries()) {
      await api.savePage(id, notes[index].join('\n\n') + '\n', (await api.readPage(id)).revision)
    }
    return ids
  }, [first, second])
  await page.reload()
  await expect(editor(page)).toBeVisible()
  return () => page.evaluate(ids => Promise.all(ids.map(async id => {
    const { markdown, revision } = await window.desktop.readPage(id)
    return { markdown, revision }
  })), ids)
}

test('o painel leva à ocorrência exata de um PDF repetido em outra aba e mantém as duas páginas', async ({ page, dataDir }) => {
  const pdf = await asset(dataDir, 'duas-paginas.pdf', 'Livro')
  const video = await asset(dataDir, 'playback/video.mp4', 'Aula')
  const read = await seed(page, [pdf, ...Array.from({ length: 40 }, (_, i) => 'Parágrafo ' + i), pdf], [video])
  const original = await read()
  const cards = editor(page).locator('figure.document-file')
  for (const card of [cards.first(), cards.last()]) {
    await card.getByRole('button', { name: /^Abrir PDF na nota/ }).click()
    await expect(currentPdfPage(card).locator('canvas')).toBeVisible()
  }
  await cards.last().getByRole('button', { name: 'Próxima página' }).click()
  await expect(cards.last().getByRole('spinbutton')).toHaveValue('2')
  await cards.first().scrollIntoViewIfNeeded()
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await editor(page).getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const player = page.locator('.media-file video')
  await expect(player).toHaveJSProperty('paused', false)

  const dialog = await panel(page, 3)
  await expect(group(dialog, 'PDFs')).toContainText('2')
  await expect(group(dialog, 'Vídeos')).toContainText('1')
  const playing = group(dialog, 'Em reprodução')
  await expect(playing).toContainText('1')
  await playing.click()
  await expect(group(dialog, 'Ir para Aula')).toHaveCount(1)
  await expect(group(dialog, 'Ir para Livro')).toHaveCount(0)
  await player.evaluate((el: HTMLVideoElement) => el.pause())
  await expect(playing).toContainText('0')
  await group(dialog, 'Todas').click()
  await expect(dialog).toContainText('Pausado')
  await expect(group(dialog, 'Todas')).toContainText('3')
  await dialog.getByRole('searchbox').fill('artigo livro')
  await expect(group(dialog, 'Todas')).toContainText('2')
  await expect(group(dialog, 'Ir para Aula')).toHaveCount(0)
  const rows = dialog.getByRole('button', { name: /^Ir para Livro/ })
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('Página 1 de 2 · 1ª ocorrência')
  await expect(rows.last()).toContainText('Página 2 de 2 · 2ª ocorrência')
  await rows.last().click()
  await expect(dialog).toHaveCount(0)
  await expect(article(page)).toHaveAttribute('aria-selected', 'true')
  await expect(cards.last()).toHaveClass(/ProseMirror-selectednode/)
  await expect(cards.last()).toBeInViewport()
  await expect(cards.first().getByRole('spinbutton')).toHaveValue('1')
  await expect(cards.last().getByRole('spinbutton')).toHaveValue('2')
  expect(await read()).toEqual(original)
})

test('fechar por tipo, seleção e demais mídias inclui abas ocultas, sem abrir links ou alterar notas',
  async ({ page, dataDir }) => {
    const hits: string[] = []
    const server = createServer((req, res) => {
      hits.push(req.url!)
      res.writeHead(200, { 'Content-Type': 'text/html' }).end('<input value="leitura">')
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    const host = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const site = (name: string) => '<figure data-notarium="website"><a href="' + host + '/' + name + '">' + name + '</a></figure>'
    try {
      const pdf = await asset(dataDir, 'duas-paginas.pdf', 'Livro')
      const video = await asset(dataDir, 'playback/video.mp4', 'Aula')
      const read = await seed(page, [site('Guia'), video], [site('Manual'), site('Reserva'), pdf])
      const original = await read()
      const open = async (name: string) => {
        const card = editor(page).locator('figure.website-card').filter({ hasText: name })
        await card.getByRole('button', { name: 'Abrir site na nota' }).click()
        await expect(card.getByRole('button', { name: 'Recarregar site' })).toBeEnabled()
      }
      await open('Guia')
      await editor(page).getByRole('button', { name: /^Reproduzir vídeo/ }).click()
      await expect(editor(page).locator('video')).toHaveJSProperty('paused', false)
      await openTreeNoteInNewTab(page, 'ArcoVerde')
      await open('Manual')
      await editor(page).getByRole('button', { name: /^Abrir PDF na nota/ }).click()
      await expect(currentPdfPage(editor(page)).locator('canvas')).toBeVisible()

      const dialog = await panel(page, 4)
      const sites = group(dialog, 'Sites')
      await expect(sites).toContainText('2')
      await expect(dialog.getByText('Reserva')).toHaveCount(0)
      await sites.click()
      await expect(group(dialog, 'Fechar outras')).toBeDisabled()
      await dialog.getByRole('checkbox', { name: /^Selecionar Guia/ }).check()
      await group(dialog, 'Fechar outras').click()
      await expect(dialog.getByRole('button', { name: /^Ir para Manual/ })).toHaveCount(0)
      await expect(dialog.getByRole('button', { name: /^Ir para Guia/ })).toBeVisible()
      await expect(group(dialog, 'Todas')).toContainText('3')
      await group(dialog, 'Fechar todas').click()
      await expect(page.locator('webview')).toHaveCount(0)
      await expect(group(dialog, 'Todas')).toContainText('2')
      await expect(page.locator('video')).toHaveJSProperty('paused', false)
      await group(dialog, 'Todas').click()
      await dialog.getByRole('checkbox', { name: /^Selecionar Aula/ }).check()
      await group(dialog, 'Fechar selecionadas').click()
      await expect(page.locator('video')).toHaveCount(0)
      await expect(group(dialog, 'Todas')).toContainText('1')
      await group(dialog, 'Fechar Livro').click()
      await expect(group(dialog, 'Todas')).toContainText('0')
      await page.keyboard.press('Escape')
      await expect(editor(page).getByRole('button', { name: /^Abrir PDF na nota/ })).toBeVisible()
      await article(page).click()
      await expect(editor(page).getByRole('button', { name: /^Reproduzir vídeo/ })).toBeVisible()
      await expect(editor(page).getByRole('button', { name: 'Abrir site na nota' })).toBeVisible()
      expect(hits).not.toContain('/Reserva')
      expect(await read()).toEqual(original)
    } finally {
      server.closeAllConnections()
      server.close()
    }
  })

test('o painel distingue animações de miniaturas e imagens fixas e permite pausar o áudio', async ({ page, dataDir }) => {
  const animation = await animationAsset(dataDir)
  const still = '9b11091e-03b3-4f36-9b75-bf6655e77c6f.webp'
  await writeFile(join(dataDir, 'assets', still), raster('webp'))
  const audio = await asset(dataDir, 'playback/audio.mp3', 'Faixa')
  await page.evaluate(() => window.desktop.setPreferences({ localAnimationMode: 'click' }))
  const read = await seed(page, ['![Quadros](../assets/' + animation + ')', '![Parada](../assets/' + animation + ')',
    '![Fixa](../assets/' + still + ')', audio], ['Outra nota'])
  const original = await read()
  const note = editor(page)
  await expect(note.getByRole('button', { name: /^Reproduzir ·/ })).toHaveCount(2)
  await note.getByRole('button', { name: /Reproduzir · Quadros/ }).click()
  await note.getByRole('button', { name: /^Reproduzir áudio/ }).click()
  await expect(note.locator('audio')).toHaveJSProperty('paused', false)
  const dialog = await panel(page, 2, 'Opções da nota')
  await expect(group(dialog, 'GIFs e WebPs')).toContainText('1')
  await expect(group(dialog, 'Áudios')).toContainText('1')
  await expect(group(dialog, 'Ir para Quadros')).toHaveCount(1)
  await expect(dialog.getByRole('button', { name: /^Ir para (Parada|Fixa)/ })).toHaveCount(0)
  await group(dialog, 'Pausar Faixa').click()
  await expect(page.locator('.media-file audio')).toHaveJSProperty('paused', true)
  await expect(group(dialog, 'Ir para Faixa')).toContainText('Pausado')
  await expect(group(dialog, 'Todas')).toContainText('2')
  await expect(group(dialog, 'Em reprodução')).toContainText('1')
  await group(dialog, 'Retomar Faixa').click()
  await expect(page.locator('.media-file audio')).toHaveJSProperty('paused', false)
  await expect(group(dialog, 'Em reprodução')).toContainText('2')
  await group(dialog, 'Pausar Quadros').click()
  await expect(group(dialog, 'Retomar Quadros')).toBeVisible()
  await group(dialog, 'Fechar todas').click()
  await expect(group(dialog, 'Todas')).toContainText('0')
  await page.keyboard.press('Escape')
  await expect(note.getByRole('button', { name: /^Reproduzir ·/ })).toHaveCount(2)
  await expect(note.locator('audio')).toHaveCount(0)
  expect(await read()).toEqual(original)
})

test('pausar e retomar por tipo, outras e selecionadas inclui as animações e o vídeo da aba oculta', async ({ page, dataDir }) => {
  const video = await asset(dataDir, 'playback/video.mp4', 'Aula')
  const animation = await animationAsset(dataDir)
  await page.evaluate(() => window.desktop.setPreferences({ localAnimationMode: 'click', keepVideoPlaying: true }))
  const read = await seed(page, [video], ['![Quadros](../assets/' + animation + ')', '![Luzes](../assets/' + animation + ')'])
  const original = await read()
  await editor(page).getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const player = page.locator('.media-file video')
  await expect(player).toHaveJSProperty('paused', false)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  for (const name of ['Quadros', 'Luzes']) {
    await editor(page).getByRole('button', { name: 'Reproduzir · ' + name }).click()
  }

  const dialog = await panel(page, 3)
  const playing = group(dialog, 'Em reprodução')
  const animations = group(dialog, 'GIFs e WebPs')
  await expect(playing).toContainText('3')
  await animations.click()
  await expect(group(dialog, 'Pausar outras')).toBeDisabled()
  await expect(group(dialog, 'Pausar selecionadas')).toBeDisabled()
  await group(dialog, 'Pausar todas').click()
  await expect(animations).toContainText('2')
  await expect(playing).toContainText('1')
  await expect(player).toHaveJSProperty('paused', false)
  await group(dialog, 'Retomar Quadros').click()
  await expect(playing).toContainText('2')
  await group(dialog, 'Retomar Luzes').click()
  await expect(playing).toContainText('3')

  await group(dialog, 'Todas').click()
  const chosen = dialog.getByRole('checkbox', { name: 'Selecionar Quadros' })
  await chosen.check()
  await group(dialog, 'Pausar outras').click()
  await expect(player).toHaveJSProperty('paused', true)
  await expect(group(dialog, 'Ir para Aula')).toContainText('Pausado')
  await expect(group(dialog, 'Retomar Luzes')).toBeVisible()
  await expect(group(dialog, 'Pausar Quadros')).toBeVisible()
  await expect(playing).toContainText('1')
  await chosen.check()
  await group(dialog, 'Pausar selecionadas').click()
  await expect(group(dialog, 'Retomar Quadros')).toBeVisible()
  await expect(group(dialog, 'Todas')).toContainText('3')
  await expect(group(dialog, 'Pausar todas')).toBeDisabled()
  await expect(group(dialog, 'Pausadas')).toContainText('3')
  await chosen.check()
  await group(dialog, 'Retomar outras').click()
  await expect(player).toHaveJSProperty('paused', false)
  await expect(group(dialog, 'Pausar Luzes')).toBeVisible()
  await expect(group(dialog, 'Retomar Quadros')).toBeVisible()
  await expect(playing).toContainText('2')
  await group(dialog, 'Pausar todas').click()
  await expect(group(dialog, 'Pausadas')).toContainText('3')
  await chosen.check()
  await dialog.getByRole('checkbox', { name: 'Selecionar Luzes' }).check()
  await group(dialog, 'Retomar selecionadas').click()
  await expect(playing).toContainText('2')
  await expect(player).toHaveJSProperty('paused', true)
  await group(dialog, 'Pausar todas').click()
  await expect(group(dialog, 'Pausadas')).toContainText('3')
  await group(dialog, 'Pausadas').click()
  await group(dialog, 'Retomar Quadros').click()
  await expect(group(dialog, 'Pausadas')).toContainText('2')
  await expect(group(dialog, 'Ir para Quadros')).toHaveCount(0)
  await group(dialog, 'Retomar todas').click()
  await expect(group(dialog, 'Pausadas')).toContainText('0')
  await expect(playing).toContainText('3')
  await expect(player).toHaveJSProperty('paused', false)
  await page.keyboard.press('Escape')
  await expect(editor(page).locator('.animation-card img')).toHaveCount(2)
  await article(page).click()
  await expect(player).toBeVisible()
  await expect(player).toHaveJSProperty('paused', false)
  expect(await read()).toEqual(original)
})

test('retomar logo após pausar um lote atualiza o total e decodifica apenas as animações visíveis', async ({ page, dataDir }) => {
  const animation = await animationAsset(dataDir)
  const count = 80
  const lines = Array.from({ length: count }, (_, index) => '![Quadro ' + index + '](../assets/' + animation + ')')
  await seed(page, lines, [])
  const cards = editor(page).locator('.animation-card[data-live-media]')
  await expect(cards).toHaveCount(count)
  const rendered = cards.locator('canvas[width="64"]')
  await expect.poll(() => rendered.count()).toBeGreaterThan(0)
  expect(await rendered.count()).toBeLessThan(count)
  const dialog = await panel(page, count)
  // Act in the very first frame showing the paused count, before any
  // passive effects run. Both the cards and the panel must be in sync.
  await dialog.evaluate(async (scope, count) => {
    scope.querySelector<HTMLButtonElement>('button[aria-label="Pausar todas"]')!.click()
    const start = performance.now()
    while (scope.querySelectorAll('.open-media-row[data-playing="false"]').length !== count) {
      if (performance.now() - start > 5000) throw Error('As animações não foram pausadas.')
      await new Promise(requestAnimationFrame)
    }
    scope.querySelector<HTMLButtonElement>('button[aria-label="Retomar todas"]')!.click()
  }, count)
  await expect(cards.locator('button[aria-label^="Pausar"]')).toHaveCount(count)
  await expect(group(dialog, 'Em reprodução')).toContainText(String(count))
  expect(await rendered.count()).toBeLessThan(count)
  await group(dialog, 'Fechar todas').click()
  await expect(editor(page).locator('.animation-card canvas')).toHaveCount(0)
  await expect(editor(page).locator('.animation-card')).toHaveCount(count)
})

test('o menu e o painel de uma aba inativa afetam só suas mídias, sem mudar a aba atual', async ({ page, dataDir }) => {
  const lesson = await asset(dataDir, 'playback/video.mp4', 'Aula')
  const book = await asset(dataDir, 'duas-paginas.pdf', 'Livro')
  const review = await asset(dataDir, 'playback/video.mp4', 'Revisão')
  const read = await seed(page, [lesson, book], [review])
  const original = await read()
  await editor(page).getByRole('button', { name: /^Abrir PDF na nota/ }).click()
  await expect(currentPdfPage(editor(page)).locator('canvas')).toBeVisible()
  await editor(page).getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const hidden = page.locator('.media-file video[aria-label="Aula"]')
  await expect(hidden).toHaveJSProperty('paused', false)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await editor(page).getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const current = page.locator('.media-file video[aria-label="Revisão"]')
  await expect(current).toHaveJSProperty('paused', false)

  async function command(name: string, count: number) {
    await article(page).click({ button: 'right' })
    const item = page.getByRole('menuitem', { name: 'Mídias desta aba', exact: true })
    await expect(item).toContainText(String(count))
    await item.click()
    const submenu = page.getByRole('menu', { name: 'Mídias desta aba', exact: true })
    await submenu.getByRole('menuitem', { name, exact: true }).click()
    await expect(page.locator('[role="tab"][aria-selected="true"]')).toHaveText('ArcoVerde')
  }

  await command('Pausar todas', 2)
  await expect(hidden).toHaveJSProperty('paused', true)
  await expect(current).toHaveJSProperty('paused', false)
  await current.evaluate((video: HTMLVideoElement) => video.pause())
  await command('Retomar todas', 2)
  await expect(hidden).toHaveJSProperty('paused', false)
  await expect(current).toHaveJSProperty('paused', true)

  await command('Ver mídias desta aba…', 2)
  const dialog = page.getByRole('dialog', { name: 'Mídias abertas' })
  await expect(dialog).toContainText(/Somente nesta aba .*Artigo 5º/)
  await expect(group(dialog, 'Todas')).toContainText('2')
  await expect(group(dialog, 'Ir para Revisão')).toHaveCount(0)
  await expect(group(dialog, 'Vídeos')).toContainText('1')
  await group(dialog, 'Vídeos').click()
  await expect(group(dialog, 'Ir para Aula')).toBeVisible()
  await expect(group(dialog, 'Ir para Livro')).toHaveCount(0)
  await group(dialog, 'Fechar todas').click()
  await expect(hidden).toHaveCount(0)
  await expect(group(dialog, 'Todas')).toContainText('1')
  await expect(current).toHaveJSProperty('paused', true)
  await page.keyboard.press('Escape')
  await command('Fechar todas', 1)
  const global = await panel(page, 1)
  await expect(group(global, 'Ir para Revisão')).toContainText('Pausado')
  await expect(group(global, 'Ir para Livro')).toHaveCount(0)
  expect(await read()).toEqual(original)
})

test('retomar todas prioriza o último vídeo pausado da nota e não abre objetos recolhidos', async ({ page, dataDir }) => {
  const first = await asset(dataDir, 'playback/video.mp4', 'Primeiro')
  const second = await asset(dataDir, 'playback/video.mp4', 'Segundo')
  const unopened = await asset(dataDir, 'playback/video.mp4', 'Reserva')
  const book = await asset(dataDir, 'duas-paginas.pdf', 'Livro')
  const read = await seed(page, [first, second, unopened, book], ['Outra nota'])
  const original = await read()
  const player = (title: string) => page.locator('.media-file video[aria-label="' + title + '"]')
  for (const title of ['Segundo', 'Primeiro']) {
    await editor(page).getByRole('button', { name: 'Reproduzir vídeo · ' + title }).click()
    await expect(player(title)).toHaveJSProperty('paused', false)
  }

  const dialog = await panel(page, 2)
  for (const [latest, other] of [['Primeiro', 'Segundo'], ['Segundo', 'Primeiro']]) {
    if (latest === 'Segundo') await group(dialog, 'Retomar Segundo').click()
    await expect(player(other)).toHaveJSProperty('paused', true)
    await group(dialog, 'Pausar ' + latest).click()
    await expect(group(dialog, 'Pausadas')).toContainText('2')
    await expect(group(dialog, 'Retomar todas')).toContainText('1')
    await group(dialog, 'Retomar todas').click()
    await expect(player(latest)).toHaveJSProperty('paused', false)
    await expect(player(other)).toHaveJSProperty('paused', true)
    await expect(group(dialog, 'Em reprodução')).toContainText('1')
    await expect(group(dialog, 'Todas')).toContainText('2')
  }
  await dialog.getByRole('searchbox').fill('Primeiro')
  await expect(group(dialog, 'Todas')).toContainText('1')
  await expect(group(dialog, 'Retomar todas')).toBeDisabled()
  await expect(player('Segundo')).toHaveJSProperty('paused', false)
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click()
  await expect(editor(page).getByRole('button', { name: 'Reproduzir vídeo · Reserva' })).toBeVisible()
  await expect(editor(page).getByRole('button', { name: /^Abrir PDF na nota/ })).toBeVisible()
  expect(await read()).toEqual(original)
})
