import type { ElectronApplication, Page } from '@playwright/test'
import { closeTestApp } from './electronFixture'
import { expect, launch, test } from './studyFixture'

const first = 'dQw4w9WgXcQ'
const second = 'M7lc1UVf-VE'
const missing = 'k5Z7sFwFF7Q'
const generic = 'Vídeo do YouTube'
const titles = ['Placas tectônicas', 'Fósseis e minerais']
const watch = (id: string) => 'https://www.youtube.com/watch?v=' + id
const endpoint = (id: string) => 'https://www.youtube.com/oembed?url=' + encodeURIComponent(watch(id)) + '&format=json'
const short = (id: string, start: number) => 'https://www.youtube.com/shorts/' + id + '?si=privado&t=' + start
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const cards = (page: Page) => editor(page).locator('figure.youtube-card')
const labels = (page: Page) => cards(page).locator('.youtube-title')

// Only replace the Main process's provider. A paused response lets the user
// change the very cards whose titles are being fetched.
async function provider(app: ElectronApplication, page: Page, paused = false) {
  await page.route(/^https?:\/\//, route => route.abort('internetdisconnected'))
  const mock = await app.evaluateHandle((_, { paused, responses }) => {
    const calls: string[] = []
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    globalThis.fetch = async input => {
      const url = input instanceof Request ? input.url : String(input)
      calls.push(url)
      if (paused) await gate
      return responses[url] ? Response.json({ title: responses[url] }) : new Response(null, { status: 404 })
    }
    return { calls, release }
  }, { paused, responses: { [endpoint(first)]: titles[0], [endpoint(second)]: titles[1] } })
  return { calls: () => mock.evaluate(m => m.calls), release: () => mock.evaluate(m => m.release()) }
}

async function oldCard(page: Page) {
  await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, '[![' + generic + '](https://i.ytimg.com/vi/' + first + '/hqdefault.jpg)](' + watch(first) + ')\n\nAnotações\n')
  await page.reload()
  await expect(labels(page)).toHaveText([generic])
  await editor(page).press('Control+End')
  await editor(page).press('Enter')
}

async function paste(app: ElectronApplication, page: Page, ...urls: string[]) {
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), urls.join('\n'))
  await editor(page).press('Control+v')
}

async function save(page: Page) {
  await editor(page).press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
}

const markdown = (page: Page) => page.evaluate(async () => {
  const api = window.desktop
  return (await api.readPage((await api.preferences()).lastPageId!)).markdown
})

test('a colagem consulta cada Short uma vez, ignora o cartão antigo e permite pesquisar offline após reiniciar',
  async ({ page, app, dataDir }) => {
    const mock = await provider(app, page)
    await oldCard(page)
    expect(await mock.calls()).toEqual([])
    await paste(app, page, short(first, 17), short(first, 23), short(missing, 27), short(second, 31))
    await expect(labels(page)).toHaveText([generic, titles[0], titles[0], generic, titles[1]])
    await expect(labels(page).nth(1)).toHaveAttribute('href', watch(first) + '&t=17s')
    await expect(labels(page).nth(2)).toHaveAttribute('href', watch(first) + '&t=23s')
    await save(page)
    expect(await markdown(page)).toContain(titles[1])
    await page.getByRole('treeitem', { name: /^ArcoVerde/ }).click()
    await expect(editor(page).locator('h1')).toHaveText('ArcoVerde')
    expect((await mock.calls()).sort()).toEqual([first, second, missing].map(endpoint).sort())
    await closeTestApp(app)
    const offline = await launch(dataDir, ['--host-resolver-rules=MAP * ~NOTFOUND'])
    try {
      const win = await offline.firstWindow()
      const observed = await provider(offline, win)
      await expect(editor(win).locator('h1')).toHaveText('ArcoVerde')
      await editor(win).press('Control+Shift+f')
      const bar = win.getByRole('search', { name: 'Busca', exact: true })
      await bar.getByRole('textbox', { name: 'Pesquisar', exact: true }).fill('fosseis')
      const results = bar.getByRole('list', { name: 'Resultados da busca' }).getByRole('button')
      await expect(results).toHaveCount(1)
      await expect(results).toContainText(titles[1])
      await results.click()
      await expect(labels(win)).toHaveText([generic, titles[0], titles[0], generic, titles[1]])
      await expect(cards(win).last()).toHaveClass(/ProseMirror-selectednode/)
      expect(await observed.calls()).toEqual([])
    } finally { await closeTestApp(offline) }
  })

test('desfazer e refazer a colagem inclui o título e não repete a consulta', async ({ page, app }) => {
  const mock = await provider(app, page)
  await editor(page).fill('')
  await paste(app, page, short(first, 7))
  await expect(labels(page)).toHaveText([titles[0]])
  await editor(page).press('Control+z')
  await expect(cards(page)).toHaveCount(0)
  await editor(page).press('Control+y')
  await expect(labels(page)).toHaveText([titles[0]])
  expect(await mock.calls()).toEqual([endpoint(first)])
})

test('respostas atrasadas respeitam desfazer, remoção e edição de ocorrências do mesmo vídeo', async ({ page, app }) => {
  const mock = await provider(app, page, true)
  await editor(page).fill('')
  await paste(app, page, short(first, 7))
  await expect.poll(mock.calls).toEqual([endpoint(first)])
  await editor(page).press('Control+z')
  await expect(cards(page)).toHaveCount(0)
  await paste(app, page, short(second, 10), short(second, 20), short(second, 30))
  await expect.poll(mock.calls).toEqual([endpoint(first), endpoint(second)])
  await expect(labels(page)).toHaveText([generic, generic, generic])
  const menu = (index: number) => cards(page).nth(index).locator('figcaption')
    .click({ button: 'right', position: { x: 4, y: 4 } })
  await menu(0)
  await page.getByRole('menuitem', { name: 'Editar título…', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Editar título do vídeo' })
  const custom = 'Minhas anotações de campo'
  await edit.getByRole('textbox', { name: 'Título', exact: true }).fill(custom)
  await edit.getByRole('button', { name: 'Salvar', exact: true }).click()
  await menu(1)
  await page.getByRole('menuitem', { name: 'Remover', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remover', exact: true }).click()
  await expect(labels(page)).toHaveText([custom, generic])
  await mock.release()
  await expect(labels(page)).toHaveText([custom, titles[1]])
  await expect(labels(page).first()).toHaveAttribute('href', watch(second) + '&t=10s')
  await expect(labels(page).last()).toHaveAttribute('href', watch(second) + '&t=30s')
  await save(page)
  expect(await markdown(page)).not.toContain(first)
  expect(await mock.calls()).toEqual([endpoint(first), endpoint(second)])
})

test('o diálogo de inserção consulta apenas o vídeo sem título informado', async ({ page, app }) => {
  const mock = await provider(app, page)
  await editor(page).fill('')
  const insert = async (id: string, title?: string) => {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Cartão do YouTube' }).click()
    const dialog = page.getByRole('dialog', { name: 'Cartão do YouTube' })
    await dialog.getByLabel('Endereço').fill(short(id, 12))
    if (title) await dialog.getByLabel('Título (opcional)').fill(title)
    await dialog.getByRole('button', { name: 'Inserir' }).click()
  }
  const custom = 'Aula com a turma'
  await insert(first, custom)
  await expect(labels(page)).toHaveText([custom])
  await editor(page).press('Control+End')
  await editor(page).press('Enter')
  await insert(second)
  await expect(labels(page)).toHaveText([custom, titles[1]])
  expect(await mock.calls()).toEqual([endpoint(second)])
})

test('com a busca automática desligada, Buscar título no cartão antigo só grava ao confirmar', async ({ page, app }) => {
  const mock = await provider(app, page)
  await page.evaluate(() => window.desktop.setPreferences({ fetchYoutubeTitleOnInsert: false }))
  await oldCard(page)
  await paste(app, page, short(second, 40))
  await expect(labels(page)).toHaveText([generic, generic])
  await save(page)
  const before = await markdown(page)
  expect(await mock.calls()).toEqual([])
  const lookup = cards(page).first().locator('figcaption').getByRole('button', { name: 'Buscar título', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Editar título do vídeo' })
  const input = dialog.getByRole('textbox', { name: 'Título', exact: true })
  await lookup.click()
  await expect(input).toHaveValue(titles[0])
  await expect(labels(page)).toHaveText([generic, generic])
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  expect(await markdown(page)).toEqual(before)
  await lookup.click()
  await expect(input).toHaveValue(titles[0])
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(labels(page)).toHaveText([titles[0], generic])
  await expect(lookup).toBeHidden()
  await expect(cards(page).locator('iframe')).toHaveCount(0)
  await save(page)
  expect(await markdown(page)).toEqual(before.replace(generic, titles[0]))
  expect(await mock.calls()).toEqual([endpoint(first), endpoint(first)])
})
