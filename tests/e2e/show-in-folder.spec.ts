import { mediaPath } from '../synthetic/paths'
import type { ElectronApplication, Page } from '@playwright/test'
import { basename, join } from 'node:path'
import { expect, test } from './studyFixture'
import { currentPdfPage } from './pdf'
import { treeRow } from './tree'

const label = 'Mostrar na pasta'
const button = (page: Page, name = label) => page.getByRole('button', { name, exact: true })
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function recordFolders(app: ElectronApplication) {
  const calls = await app.evaluateHandle(({ shell }) => {
    const paths: string[] = []
    shell.showItemInFolder = path => { paths.push(path) }
    shell.openPath = async path => { paths.push('openPath: ' + path); return '' }
    return paths
  })
  const expected: string[] = []
  return async (path: string) => {
    expected.push(path)
    await expect.poll(() => calls.jsonValue()).toEqual(expected)
  }
}

test('mostra o arquivo da nota de destino por link, aba e árvore, sem trocar de nota', async ({ app, page, dataDir }) => {
  const shown = await recordFolders(app)
  const dest = await page.evaluate(async () => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    const heading = crypto.randomUUID()
    const table = crypto.randomUUID()
    const target = await api.create('page', null, 'Destino', '<h2 data-heading-id="' + heading + '">Título</h2>\n\n' +
      '<table data-table-id="' + table + '"><tr><td>Célula</td></tr></table>')
    const href = 'arvotsuki://note/' + target.id
    const book = (await api.list()).find(item => item.kind === 'notebook')!
    const body = ['[Nota](' + href + ')', '[Seção](' + href + '#heading-' + heading + ')',
      '[Tabela](' + href + '#table-' + table + ')', '[Caderno](arvotsuki://notebook/' + book.id + ')',
      '[Removida](arvotsuki://note/' + crypto.randomUUID() + ')', '[Web](https://example.org/arquivo.pdf)']
    await api.savePage(source, body.join('\n\n'), (await api.readPage(source)).revision)
    await api.setPreferences({ openPageIds: [source, target.id], lastPageId: source })
    return target.id
  })
  await page.reload()
  const path = join(dataDir, 'pages', dest + '.md')
  const link = (name: string) => editor(page).getByRole('link', { name, exact: true })
  for (const name of ['Nota', 'Seção', 'Tabela']) {
    await link(name).click({ button: 'right' })
    await button(page).click()
    await shown(path)
  }
  for (const name of ['Caderno', 'Removida', 'Web']) {
    await link(name).click({ button: 'right' })
    await expect(page.getByRole('group', { name: 'Opções da nota', exact: true })).toBeVisible()
    await expect(button(page)).toHaveCount(0)
    await page.keyboard.press('Escape')
  }
  await link('Nota').click({ button: 'right' })
  await button(page, 'Explorar na biblioteca…').click()
  const links = page.getByRole('dialog')
  await links.getByRole('button', { name: /Todos os links da biblioteca/ }).click()
  await button(page, 'Mostrar na pasta · Seção').click()
  await shown(path)
  await links.getByRole('button', { name: 'Fechar', exact: true }).click()
  const tab = page.getByRole('tab', { name: 'Destino', exact: true })
  await tab.click({ button: 'right' })
  await page.getByRole('menuitem', { name: label, exact: true }).click()
  await shown(path)
  await treeRow(page, 'Destino').click({ button: 'right' })
  await button(page).click()
  await shown(path)
  await expect(tab).toHaveAttribute('aria-selected', 'false')
})

test('mostra o anexo real do PDF aberto, do cabeçalho e do leitor lateral em modo somente leitura', async ({ page, app, dataDir }) => {
  const shown = await recordFolders(app)
  const src = await page.evaluate(async path => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const { src, name } = await api.importMedia(path)
    await api.savePage(id, '<figure data-notarium="document"><a href="' + src + '">Livro.pdf</a></figure>',
      (await api.readPage(id)).revision)
    await api.updateHeaders((await api.headers()).revision, { type: 'page', pageId: id, layout: {
      fields: [{ kind: 'name' }, { kind: 'file', name: 'Apostila', value: src, title: name, display: 'link' }],
    } })
    await api.setPreferences({ readOnlyPageIds: [id], showOpenMediaInDefaultApp: false })
    return src
  }, mediaPath('duas-paginas.pdf'))
  await page.reload()
  const file = join(dataDir, 'assets', basename(src))
  await editor(page).getByRole('button', { name: /^Abrir PDF na nota/ }).click()
  const text = currentPdfPage(editor(page)).locator('.pdf-text-layer')
  await expect(text).toContainText('Orbita 1')
  await text.click({ button: 'right' })
  await expect(button(page, 'Abrir no aplicativo padrão')).toHaveCount(0)
  await button(page).click()
  await shown(file)
  await expect(text).toBeVisible()
  const header = button(page, 'Abrir Apostila')
  await header.click({ button: 'right' })
  await button(page).click()
  await shown(file)
  await header.click()
  const reader = page.getByRole('complementary', { name: 'Leitor lateral' })
  await reader.getByRole('button', { name: label, exact: true }).click()
  await shown(file)
})

test('o menu do áudio e o botão direito em uma imagem vinculada distinguem arquivo e destino', async ({ page, app, dataDir }) => {
  const shown = await recordFolders(app)
  const files = await page.evaluate(async path => {
    const api = window.desktop
    const pageId = (await api.preferences()).lastPageId!
    const target = await api.create('page', null, 'Origem', 'Uma página')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    canvas.getContext('2d')!.fillRect(0, 0, 64, 64)
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!)))
    const image = await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()) })
    const audio = await api.importMedia(path)
    const body = '[![Figura](' + image.src + ')](arvotsuki://note/' + target.id + ')\n\n' +
      '<figure data-notarium="media"><a href="' + audio.src + '">Aula.mp3</a></figure>'
    await api.savePage(pageId, body, (await api.readPage(pageId)).revision)
    return { image: image.src, audio: audio.src, target: target.id }
  }, mediaPath('playback/audio.mp3'))
  await page.reload()
  const image = editor(page).getByAltText('Figura')
  await image.click({ button: 'right' })
  await button(page).click()
  await shown(join(dataDir, 'assets', basename(files.image)))
  await image.click({ button: 'right' })
  await button(page, 'Mostrar nota vinculada na pasta').click()
  await shown(join(dataDir, 'pages', files.target + '.md'))
  await button(page, 'Marcadores de tempo').click()
  await button(page).click()
  await shown(join(dataDir, 'assets', basename(files.audio)))
})
