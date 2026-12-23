import type { ElectronApplication, Page } from '@playwright/test'
import { closeTestApp } from './electronFixture'
import { expect, launch, test } from './studyFixture'

const video = 'dQw4w9WgXcQ'
const missing = 'M7lc1UVf-VE'
const excluded = 'k5Z7sFwFF7Q'
const generic = 'Vídeo do YouTube'
const suggestion = 'Planetas e satélites'
const caption = 'Meu trecho favorito'
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const labels = (page: Page) => editor(page).locator('figure.youtube-card .youtube-title')
const watch = (id: string) => 'https://www.youtube.com/watch?v=' + id
const thumb = (id: string) => 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'
const card = (id: string, title = generic) => '[![' + title + '](' + thumb(id) + ')](' + watch(id) + ')'
const endpoint = (id: string) => 'https://www.youtube.com/oembed?url=' + encodeURIComponent(watch(id)) + '&format=json'

async function seed(page: Page, options: { pasteShorts?: boolean; otherMarkdown?: string } = {}) {
  await page.route(/^https?:\/\//, route => route.abort('internetdisconnected'))
  const closed = options.otherMarkdown ?? [
    '<figure data-video-id="' + video + '" data-resume="false"><a href="' + watch(video) + '&amp;t=31s">' +
      '<img src="' + thumb(video) + '" alt="YouTube video" width="320"></a></figure>',
    card(video, caption),
    card(missing),
    card(excluded),
    card('abcdefghijk', 'Vídeo do YouTube sobre artes'),
  ].join('\n\n') + '\n'
  const ids = await page.evaluate(async ([open, closed, locked]) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, open, (await api.readPage(id)).revision)
    const other = await api.create('page', null, 'Observatório', closed)
    const fixed = await api.create('page', null, 'Referência', locked)
    await api.setPreferences({ readOnlyPageIds: [fixed.id], fetchYoutubeTitleOnInsert: false })
    return [id, other.id, fixed.id]
  }, [options.pasteShorts ? 'Shorts\n' : card(video) + '\n', closed, card('lmnopqrstuv') + '\n'])
  await page.reload()
  if (options.pasteShorts) await expect(editor(page)).toHaveText('Shorts')
  else await expect(labels(page)).toHaveText([generic])
  const read = () => page.evaluate(async ids =>
    Promise.all(ids.map(async id => (await window.desktop.readPage(id)).markdown)), ids)
  return { ids, read }
}

async function provider(app: ElectronApplication) {
  return app.evaluateHandle((_, { url, title }) => {
    const requests: string[] = []
    globalThis.fetch = async input => {
      const key = input instanceof Request ? input.url : String(input)
      requests.push(key)
      return key === url ? Response.json({ title }) : new Response(null, { status: 404 })
    }
    return requests
  }, { url: endpoint(video), title: suggestion })
}

async function locate(page: Page, scope = 'library') {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Buscar títulos do YouTube…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Buscar títulos do YouTube' })
  const where = dialog.getByRole('combobox', { name: 'Onde buscar' })
  await expect(where).toHaveValue('library')
  if (scope !== 'library') await where.selectOption(scope)
  const button = (name: string) => dialog.getByRole('button', { name, exact: true })
  if (scope === 'custom') {
    await expect(button('Localizar cartões')).toBeDisabled()
    await dialog.getByRole('checkbox', { name: '/Observatório', exact: true }).check()
  }
  await button('Localizar cartões').click()
  const rows = dialog.locator('.youtube-batch-row')
  const row = (pageId: string, videoId: string) =>
    dialog.locator(`.youtube-batch-row[data-page-id="${pageId}"][data-video-id="${videoId}"]`)
  return { dialog, button, rows, row }
}

test('a prévia consulta cada vídeo marcado uma vez, preserva nomes próprios e permite corrigir uma falha', async ({ page, app, dataDir }) => {
  const requests = await provider(app)
  const { ids, read } = await seed(page, { pasteShorts: true })
  await editor(page).fill('')
  await app.evaluate(({ clipboard }, id) => clipboard.writeText(
    'https://www.youtube.com/shorts/' + id + '?si=privado&t=17\nhttps://www.youtube.com/shorts/' + id + '?t=23'
  ), video)
  await editor(page).press('Control+v')
  await expect(labels(page)).toHaveText([generic, generic])
  await editor(page).press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  const before = await read()
  const { rows, row, button, dialog } = await locate(page)
  // Two Shorts here, plus the same video, a missing one and a skipped one
  // in the closed note. A custom caption and a read-only note stay private.
  await expect(rows).toHaveCount(5)
  await expect(row(ids[1], video)).toHaveCount(1)
  await row(ids[1], excluded).getByRole('checkbox').uncheck()
  expect(await requests.jsonValue()).toEqual([])
  await button('Buscar títulos').click()
  const open = row(ids[0], video)
  await expect(open.first().getByRole('textbox')).toHaveValue(suggestion)
  await expect(open.last().getByRole('textbox')).toHaveValue(suggestion)
  await expect(row(ids[1], video).getByRole('textbox')).toHaveValue(suggestion)
  const unavailable = row(ids[1], missing)
  await expect(unavailable.getByRole('checkbox')).not.toBeChecked()
  await expect(unavailable.getByRole('textbox')).toHaveValue('')
  expect((await requests.jsonValue()).sort()).toEqual([endpoint(video), endpoint(missing)].sort())
  await open.last().getByRole('checkbox').uncheck()
  const corrected = 'Astronomia & óptica'
  await row(ids[1], video).getByRole('textbox').fill(corrected)
  await button('Tentar novamente').click()
  await expect(row(ids[1], video).getByRole('textbox')).toHaveValue(corrected)
  await expect(open.last().getByRole('checkbox')).not.toBeChecked()
  expect((await requests.jsonValue()).slice(2)).toEqual([endpoint(missing)])
  await unavailable.getByRole('textbox').fill('Oficina de telescópios')
  await expect(unavailable.getByRole('checkbox')).toBeChecked()
  expect(await read()).toEqual(before)
  await expect(labels(page)).toHaveText([generic, generic])
  await button('Salvar selecionados').click()
  await expect(dialog).toHaveCount(0)
  await expect(labels(page)).toHaveText([suggestion, generic])
  await expect(labels(page).first()).toHaveAttribute('href', watch(video) + '&t=17s')
  await expect(labels(page).last()).toHaveAttribute('href', watch(video) + '&t=23s')
  expect(await read()).toEqual([
    before[0].replace(generic, suggestion),
    before[1].replace('YouTube video', 'Astronomia &amp; óptica').replace(generic, 'Oficina de telescópios'),
    before[2],
  ])
  await closeTestApp(app)
  const offline = await launch(dataDir, ['--host-resolver-rules=MAP * ~NOTFOUND'])
  try {
    const observed = await provider(offline)
    const win = await offline.firstWindow()
    await win.route(/^https?:\/\//, route => route.abort('internetdisconnected'))
    await expect(labels(win)).toHaveText([suggestion, generic])
    await editor(win).press('Control+Shift+f')
    const bar = win.getByRole('search', { name: 'Busca', exact: true })
    await bar.getByRole('textbox', { name: 'Pesquisar', exact: true }).fill('optica')
    const results = bar.getByRole('list', { name: 'Resultados da busca' }).getByRole('button')
    await expect(results).toHaveCount(1)
    await expect(results).toContainText('Observatório')
    await results.click()
    await expect(labels(win)).toHaveText([corrected, caption, 'Oficina de telescópios', generic, 'Vídeo do YouTube sobre artes'])
    await expect(editor(win).locator('iframe')).toHaveCount(0)
    expect(await observed.jsonValue()).toEqual([])
  } finally { await closeTestApp(offline) }
})

test('cancelar a prévia da nota não grava e desfazer o lote restaura a nota aberta e a fechada', async ({ page, app }) => {
  const requests = await provider(app)
  const { read } = await seed(page)
  const before = await read()
  const current = await locate(page, 'page')
  await expect(current.rows).toHaveCount(1)
  await current.button('Buscar títulos').click()
  await expect(current.rows.getByRole('textbox')).toHaveValue(suggestion)
  await current.button('Cancelar').click()
  await expect(current.dialog).toHaveCount(0)
  expect(await requests.jsonValue()).toEqual([endpoint(video)])
  expect(await read()).toEqual(before)
  const batch = await locate(page)
  await expect(batch.rows).toHaveCount(4)
  await batch.button('Buscar títulos').click()
  await expect(batch.button('Salvar selecionados')).toBeEnabled()
  await batch.button('Salvar selecionados').click()
  await expect(labels(page)).toHaveText([suggestion])
  await expect.poll(read).toEqual([
    before[0].replace(generic, suggestion), before[1].replace('YouTube video', suggestion), before[2],
  ])
  await page.getByRole('button', { name: 'Desfazer alteração em lote' }).click()
  await expect.poll(read).toEqual(before)
  await expect(labels(page)).toHaveText([generic])
})

test('a seleção da segunda página da prévia distingue cartões idênticos na mesma nota', async ({ page, app }) => {
  const requests = await provider(app)
  const prefix = (card(video) + '\n\n').repeat(50)
  const { read } = await seed(page, { otherMarkdown: prefix + card(video) + '\n' })
  const before = await read()
  const { rows, button, dialog } = await locate(page, 'custom')
  await button('Buscar títulos').click()
  await expect(rows.first().getByRole('textbox')).toHaveValue(suggestion)
  await button('Desmarcar todos').click()
  await expect(button('Salvar selecionados')).toBeDisabled()
  await button('Próxima').click()
  await expect(rows).toHaveCount(1)
  await rows.getByRole('checkbox').check()
  await button('Anterior').click()
  await expect(rows.locator('input:checked')).toHaveCount(0)
  await button('Salvar selecionados').click()
  await expect(dialog).toHaveCount(0)
  expect(await read()).toEqual([before[0], prefix + card(video, suggestion) + '\n', before[2]])
  expect(await requests.jsonValue()).toEqual([endpoint(video)])
})
