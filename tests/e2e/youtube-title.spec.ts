import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { closeTestApp } from './electronFixture'
import { expect, launch, test } from './studyFixture'

const videoId = 'dQw4w9WgXcQ'
const canonical = 'https://www.youtube.com/watch?v=' + videoId
const endpoint = 'https://www.youtube.com/oembed?url=' + encodeURIComponent(canonical) + '&format=json'
const generic = 'Vídeo do YouTube'
const title = 'Vulcões & placas tectônicas'
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const cards = (page: Page) => editor(page).locator('figure.youtube-card')

// Keep the real IPC, response validation and Markdown storage. Only replace
// the provider in this isolated Main process, including on offline restart.
async function provider(app: ElectronApplication, response: string | null) {
  return app.evaluateHandle((_, title) => {
    const requests: string[] = []
    globalThis.fetch = async input => {
      requests.push(input instanceof Request ? input.url : String(input))
      if (!title) throw Error('offline')
      return Response.json({ title, html: '<iframe src="https://example.org/"></iframe>' })
    }
    return requests
  }, response)
}

async function editTitle(card: Locator) {
  await card.locator('figcaption').click({ button: 'right', position: { x: 4, y: 4 } })
  const page = card.page()
  await page.getByRole('menuitem', { name: 'Editar título…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Editar título do vídeo' })
  return {
    dialog,
    input: dialog.getByRole('textbox', { name: 'Título', exact: true }),
    fetch: dialog.getByRole('button', { name: 'Buscar título no YouTube' }),
    save: dialog.getByRole('button', { name: 'Salvar', exact: true }),
  }
}

test('o título consultado para um Shorts fica na nota e é pesquisável sem rede, inclusive após reiniciar',
  async ({ page, app, dataDir }) => {
    await page.route(/^https?:\/\//, route => route.abort('internetdisconnected'))
    const requests = await provider(app, title)
    await page.evaluate(() => window.desktop.setPreferences({ fetchYoutubeTitleOnInsert: false }))
    await page.reload()
    await editor(page).fill('')
    await app.evaluate(({ clipboard }, id) => clipboard.writeText(
      'https://youtu.be/M7lc1UVf-VE\nhttps://www.youtube.com/shorts/' + id + '?si=privado&t=17'
    ), videoId)
    await editor(page).press('Control+v')
    const labels = cards(page).locator('.youtube-title')
    await expect(labels).toHaveText([generic, generic])
    const { dialog, input, fetch, save } = await editTitle(cards(page).last())
    expect(await requests.jsonValue()).toEqual([])
    await fetch.click()
    await expect(input).toHaveValue(title)
    expect(await requests.jsonValue()).toEqual([endpoint])
    await expect(labels).toHaveText([generic, generic])
    const edited = title + ' — revisão'
    await input.fill(edited)
    await save.click()
    await expect(dialog).toHaveCount(0)
    await expect(labels).toHaveText([generic, edited])
    await editor(page).press('Control+z')
    await expect(labels).toHaveText([generic, generic])
    await editor(page).press('Control+y')
    await expect(labels).toHaveText([generic, edited])
    await expect(labels.last()).toHaveAttribute('href', canonical + '&t=17s')
    await expect(editor(page).locator('iframe')).toHaveCount(0)
    await editor(page).press('Control+s')
    await expect(page.locator('.save-state')).toHaveClass(/saved/)
    // Reopen on a different page so the library must search a closed note.
    await page.getByRole('treeitem', { name: /^ArcoVerde/ }).click()
    await expect(editor(page).locator('h1')).toHaveText('ArcoVerde')
    expect(await requests.jsonValue()).toEqual([endpoint])
    await closeTestApp(app)

    const reopened = await launch(dataDir, ['--host-resolver-rules=MAP * ~NOTFOUND'])
    try {
      const offline = await provider(reopened, null)
      const win = await reopened.firstWindow()
      await win.route(/^https?:\/\//, route => route.abort('internetdisconnected'))
      await expect(editor(win).locator('h1')).toHaveText('ArcoVerde')
      await editor(win).press('Control+Shift+f')
      const bar = win.getByRole('search', { name: 'Busca', exact: true })
      const term = bar.getByRole('textbox', { name: 'Pesquisar', exact: true })
      const results = bar.getByRole('list', { name: 'Resultados da busca' }).getByRole('button')
      await term.fill('vulcoes')
      await expect(results).toHaveCount(1)
      await expect(results).toContainText(edited)
      await bar.getByRole('button', { name: 'Filtros', exact: true }).click()
      await bar.getByRole('checkbox', { name: 'Vídeos', exact: true }).check()
      await term.clear()
      await expect(results).toHaveCount(2)
      await term.fill('tectonicas')
      await expect(results).toHaveCount(1)
      await expect(results).toContainText(edited)
      await results.click()
      await expect(cards(win).last()).toHaveClass(/ProseMirror-selectednode/)
      await expect(cards(win).locator('.youtube-title')).toHaveText([generic, edited])
      await bar.getByRole('combobox', { name: 'Onde buscar' }).selectOption('page')
      await expect(bar).toContainText('1 de 1')
      await expect(cards(win).last()).toHaveClass(/search-hit-current/)
      await bar.getByRole('button', { name: 'Todos', exact: true }).click()
      await term.fill('revisao')
      await expect(bar).toContainText('1 de 1')
      await expect(cards(win).last()).toHaveClass(/search-hit-current/)
      await expect(editor(win).locator('iframe')).toHaveCount(0)
      expect(await offline.jsonValue()).toEqual([])
    } finally { await closeTestApp(reopened) }
  })

test('falha na consulta preserva o título digitado e cancelar mantém a legenda original', async ({ page, app }) => {
  await page.route(/^https?:\/\//, route => route.abort('internetdisconnected'))
  const requests = await provider(app, null)
  await page.evaluate(async url => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const markdown = '[![Minha legenda](https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg)](' + url + ')'
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, canonical)
  await page.reload()
  const card = cards(page)
  const { dialog, input, fetch } = await editTitle(card)
  await expect(input).toHaveValue('Minha legenda')
  await input.fill('Rascunho local')
  await fetch.click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(input).toHaveValue('Rascunho local')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(card.locator('.youtube-title')).toHaveText('Minha legenda')
  await expect(card.locator('iframe')).toHaveCount(0)
  expect(await requests.jsonValue()).toEqual([endpoint])
})

test('título extenso fica em uma linha e preserva as dimensões do cartão em cada largura', async ({ page, app }) => {
  await page.route(/^https?:\/\//, route => route.abort('internetdisconnected'))
  const full = 'Explorando o sistema solar e as órbitas dos planetas '.repeat(4).trim()
  const requests = await provider(app, full)
  const widths = [180, 340]
  await page.evaluate(async ({ widths, canonical, generic, videoId }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const content = widths.map(width => '<figure data-video-id="' + videoId + '"><a href="' + canonical +
      '"><img src="https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg" alt="' + generic +
      '" width="' + width + '"></a></figure>').join('\n\n')
    await api.savePage(id, content, (await api.readPage(id)).revision)
  }, { widths, canonical, generic, videoId })
  await page.reload()
  await expect(cards(page)).toHaveCount(2)
  const size = (card: Locator) => card.evaluate(el => [el.clientWidth, el.clientHeight])
  const visibleWidths = []
  for (const i of widths.keys()) {
    const card = cards(page).nth(i)
    const before = await size(card)
    const { input, fetch, save } = await editTitle(card)
    await fetch.click()
    await expect(input).toHaveValue(full)
    await save.click()
    const label = card.locator('.youtube-title')
    await expect(label).toHaveText(full)
    await expect(label).toHaveAttribute('title', full)
    await expect(label).toHaveCSS('text-overflow', 'ellipsis')
    await expect(label).toHaveCSS('white-space', 'nowrap')
    expect(await size(card)).toEqual(before)
    const [visible, total] = await label.evaluate(el => [el.clientWidth, el.scrollWidth])
    expect(visible).toBeGreaterThan(0)
    expect(visible).toBeLessThan(total)
    visibleWidths.push(visible)
  }
  expect(visibleWidths[1]).toBeGreaterThan(visibleWidths[0])
  expect(await requests.jsonValue()).toEqual([endpoint, endpoint])
})

test('na inserção, o título sugerido pode ser restaurado e acompanha somente o vídeo consultado', async ({ page, app }) => {
  await page.route(/^https?:\/\//, route => route.abort('internetdisconnected'))
  const requests = await provider(app, title)
  await editor(page).fill('')
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Cartão do YouTube' }).click()
  const dialog = page.getByRole('dialog', { name: 'Cartão do YouTube' })
  const address = dialog.getByLabel('Endereço')
  const name = dialog.getByLabel('Título (opcional)')
  const lookup = dialog.getByRole('button', { name: 'Buscar título no YouTube' })
  const submit = dialog.getByRole('button', { name: 'Inserir' })
  await expect(lookup).toBeDisabled()
  await address.fill('https://example.com/shorts/' + videoId)
  await expect(lookup).toBeDisabled()
  await address.fill('https://m.youtube.com/shorts/' + videoId + '?si=omitido')
  await name.fill('Meu vídeo')
  expect(await requests.jsonValue()).toEqual([])
  await lookup.click()
  await expect(name).toHaveValue(title)
  await dialog.getByRole('button', { name: 'Restaurar título anterior' }).click()
  await expect(name).toHaveValue('Meu vídeo')
  await lookup.click()
  await expect(name).toHaveValue(title)
  await address.fill(canonical + '&t=55s')
  await expect(name).toHaveValue(title)
  await address.fill('https://youtu.be/M7lc1UVf-VE')
  await expect(name).toHaveValue('Meu vídeo')
  expect(await requests.jsonValue()).toEqual([endpoint, endpoint])

  const delayed = await app.evaluateHandle(() => {
    let finish: () => void
    const response = new Promise<Response>(resolve => {
      finish = () => resolve(Response.json({ title: 'Resposta atrasada' }))
    })
    globalThis.fetch = () => response
    return () => finish()
  })
  await lookup.click()
  await expect(submit).toBeDisabled()
  await name.fill('Título digitado durante a consulta')
  await delayed.evaluate(finish => finish())
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(cards(page).locator('.youtube-title')).toHaveText('Título digitado durante a consulta')
  await expect(cards(page).locator('iframe')).toHaveCount(0)
})
