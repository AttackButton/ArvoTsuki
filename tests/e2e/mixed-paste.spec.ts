import { raster } from '../synthetic/images'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import type { ElectronApplication, Page } from '@playwright/test'
import { closeTestApp, expect, launch, test as desktopTest } from './electronFixture'

const imageId = '1234567890abcdef1234567890abcdef'
const otherId = 'abcdef0123456789abcdef0123456789'
const missingId = 'fedcba9876543210fedcba9876543210'
const altName = '11112222333344445555666677778888.png'
const png = raster('png')
const videoId = 'dQw4w9WgXcQ'
const videoUrl = 'https://youtu.be/' + videoId
const localImage = /^folio-asset:\/\/local\/[a-f\d-]+\.png$/
const content = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function launchWithJoplin(dataDir: string) {
  await mkdir(join(dataDir, 'config', 'joplin-desktop'), { recursive: true })
  return launch(dataDir, [], 'pt-BR', { XDG_CONFIG_HOME: join(dataDir, 'config') })
}

const test = desktopTest.extend({
  app: async ({ dataDir }, use) => {
    const app = await launchWithJoplin(dataDir)
    try {
      await (await app.firstWindow()).getByRole('button', { name: 'Configurar depois' }).click()
      await use(app)
    } finally {
      await closeTestApp(app)
    }
  },
})

async function joplinImage(dataDir: string, id: string) {
  const dir = join(dataDir, 'config', 'joplin-desktop', 'resources')
  await mkdir(dir, { recursive: true })
  const file = join(dir, id + '.png')
  await writeFile(file, png)
  return file
}

async function paste(app: ElectronApplication, page: Page, text: string, html?: string) {
  await app.evaluate(({ clipboard, ClipboardItem }, { text, html }) => {
    const formats: Record<string, Blob> = { 'text/plain': new Blob([text], { type: 'text/plain' }) }
    if (html) formats['text/html'] = new Blob([html], { type: 'text/html' })
    return clipboard.write([new ClipboardItem(formats)])
  }, { text, html })
  await content(page).press('Control+v')
}

test.beforeEach(async ({ page }) => {
  await page.route('https://i.ytimg.com/**', route => route.abort())
  await page.evaluate(async () => {
    const api = window.desktop
    await api.setPreferences({ fetchYoutubeTitleOnInsert: false })
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Nota de destino.', (await api.readPage(id)).revision)
  })
  await page.reload()
  await expect(content(page)).toHaveText('Nota de destino.')
  await content(page).press('Control+End')
  await content(page).press('Enter')
})

test('Ctrl+V conserva caixas com e sem input, inclusive em tabelas copiadas de outro editor', async ({ app, page }) => {
  const html = '<p>Recebido</p><table><tr><td><ul class="joplin-checklist">' +
    '<li class="checked"><p>Pronta</p></li><li><p>A fazer</p></li></ul></td></tr></table>' +
    '<ul><li class="task-list-item"><input type="checkbox" checked>Conferida</li></ul><p>Fim</p>'
  await paste(app, page, 'Recebido\nPronta\nA fazer\nConferida\nFim', html)
  const editor = content(page)
  const boxes = editor.getByRole('checkbox')
  await expect(boxes).toHaveCount(3)
  await expect(boxes.nth(0)).toBeChecked()
  await expect(boxes.nth(1)).not.toBeChecked()
  await expect(boxes.nth(2)).toBeChecked()
  await expect(editor.locator('table').getByRole('checkbox')).toHaveCount(2)
  await expect(editor.locator(':scope > p').last()).toHaveText('Fim')
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Conferida')
  await page.reload()
  await expect(boxes).toHaveCount(3)
  await expect(boxes.nth(0)).toBeChecked()
  await expect(boxes.nth(1)).not.toBeChecked()
  await expect(boxes.nth(2)).toBeChecked()
})

test('Ctrl+V importa a seleção rica do Joplin como uma edição e conserva a imagem após remover o original', async ({ app, page, dataDir }) => {
  const file = await joplinImage(dataDir, imageId)
  const rich = '<div id="rendered-md"><h2>Plano</h2><ul><li>Item <strong>importante</strong></li><li>Segundo item</li></ul>' +
    '<p><img src="' + pathToFileURL(file).href + '" data-resource-id="' + imageId + '" alt="' + altName + '"></p>' +
    '<p><a href="' + videoUrl + '">Aula em vídeo</a></p>' +
    '<p>Leia também <a href="' + videoUrl + '">a referência na frase</a>.</p></div>'
  await paste(app, page, '## Plano\n\n- Item **importante**\n- Segundo item\n\n![' + altName + '](:/' +
    imageId + ')\n\n[Aula em vídeo](' + videoUrl + ')\n\nLeia também [a referência na frase](' + videoUrl + ').', rich)
  const editor = content(page)
  await expect(editor.getByRole('heading', { name: 'Plano' })).toBeVisible()
  await expect(editor.locator('li strong')).toHaveText('importante')
  await expect(editor.locator('li')).toHaveCount(2)
  const attachment = editor.locator('img[data-page-image]')
  await expect(attachment).toHaveAttribute('src', localImage)
  await expect(attachment).toHaveAttribute('alt', altName)
  await expect(editor.locator('figure.youtube-card')).toHaveCount(1)
  await expect(editor.getByRole('link', { name: 'a referência na frase' })).toHaveAttribute('href', videoUrl)
  const filename = new URL((await attachment.getAttribute('src'))!).pathname.slice(1)
  expect(await readFile(join(dataDir, 'assets', filename))).toEqual(png)
  await editor.press('Control+z')
  await expect(editor).toHaveText('Nota de destino.')
  await expect(editor.locator('img,figure,li')).toHaveCount(0)
  await editor.press('Control+y')
  await expect(attachment).toHaveAttribute('src', localImage)
  await editor.press('Control+s')
  const read = () => page.evaluate(async () => (await window.desktop.readPage((await window.desktop.preferences()).lastPageId!)).markdown)
  await expect.poll(read).toMatch(/Plano[\s\S]*Segundo item[\s\S]*\.\.\/assets\/[\s\S]*dQw4w9WgXcQ[\s\S]*Leia também/)
  expect(await read()).not.toContain(pathToFileURL(file).href)
  await app.close()
  await unlink(file)
  const reopened = await launchWithJoplin(dataDir)
  try {
    const next = content(await reopened.firstWindow())
    const image = next.locator('img[data-page-image]')
    await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(2)
    await expect(next.locator('figure.youtube-card')).toHaveAttribute('data-video-id', videoId)
  } finally { await reopened.close() }
})

test('o Markdown do Joplin resolve IDs em imagens adjacentes, preserva a lista e avisa de um recurso ausente', async ({ app, page, dataDir }) => {
  await joplinImage(dataDir, imageId)
  await joplinImage(dataDir, otherId)
  const markdown = '## Esboço\n\n- Item um\n- Item **dois**\n\n![' + altName + '](:/' + imageId +
    ')<img src=":/' + otherId + '" alt="Diagrama auxiliar" class="jop-noMdConv" width="80">\n\n' +
    videoUrl + '\n\n![Figura ausente](:/' + missingId + ')\n\nTexto final.'
  await paste(app, page, markdown)
  const editor = content(page)
  await expect(editor.getByRole('heading', { name: 'Esboço' })).toBeVisible()
  await expect(editor.locator('ul li')).toHaveCount(2)
  await expect(editor.locator('li strong')).toHaveText('dois')
  const images = editor.locator('img[data-page-image]')
  await expect(images).toHaveCount(2)
  for (const img of await images.all()) await expect(img).toHaveAttribute('src', localImage)
  await expect(images.first()).toHaveAttribute('alt', altName)
  await expect(images.last()).toHaveAttribute('alt', 'Diagrama auxiliar')
  await expect(editor.locator('figure.youtube-card')).toHaveAttribute('data-video-id', videoId)
  await expect(editor).toContainText('Figura ausente')
  await expect(editor).toContainText('Texto final.')
  await expect(page.getByRole('alert')).toBeVisible()
})

test('a preferência de colagem mantém o vídeo como link clicável, inclusive quando acompanha texto e imagem', async ({ app, page, dataDir }) => {
  const file = await joplinImage(dataDir, imageId)
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  const preview = dialog.getByLabel('Mostrar miniatura ao colar links do YouTube')
  await expect(preview).toBeChecked()
  await preview.uncheck()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const editor = content(page)
  await editor.press('Control+End')
  await paste(app, page, 'Legenda\n\n' + videoUrl, '<p>Legenda</p><p><img alt="Figura" src="' +
    pathToFileURL(file).href + '"></p><p><a href="' + videoUrl + '">Vídeo da aula</a></p>')
  await expect(editor.locator('img[data-page-image]')).toHaveAttribute('src', localImage)
  await expect(editor.getByRole('link', { name: 'Vídeo da aula' })).toHaveAttribute('href', videoUrl)
  await expect(editor.locator('figure.youtube-card')).toHaveCount(0)
  await editor.press('Control+End')
  await editor.press('Enter')
  await paste(app, page, videoUrl)
  await expect(editor.getByRole('link', { name: videoUrl, exact: true })).toHaveAttribute('href', videoUrl)
  await editor.press('Control+End')
  await editor.press('Enter')
  await paste(app, page, '![Segunda figura](:/' + imageId + ')\n\n[Outro vídeo](' + videoUrl + ')')
  await expect(editor.getByRole('link', { name: 'Outro vídeo', exact: true })).toHaveAttribute('href', videoUrl)
  await expect(editor.locator('img[data-page-image]')).toHaveCount(2)
  await expect(editor.locator('figure.youtube-card')).toHaveCount(0)
})

test('um nome exibido pelo Joplin localiza o arquivo mesmo quando o ID do anexo é diferente', async ({ app, page, dataDir }) => {
  const file = await joplinImage(dataDir, imageId)
  const database = new DatabaseSync(join(dataDir, 'config', 'joplin-desktop', 'database.sqlite'))
  try {
    database.exec('CREATE TABLE resources (id TEXT PRIMARY KEY, title TEXT, filename TEXT)')
    database.prepare('INSERT INTO resources VALUES (?, ?, ?)').run(imageId, altName, '')
  } finally { database.close() }
  await paste(app, page, 'Figura da aula\n' + altName + '\nFim.')
  const editor = content(page)
  const image = editor.locator('img[data-page-image]')
  await expect(image).toHaveAttribute('src', localImage)
  await expect(image).toHaveAttribute('alt', altName)
  await expect(editor).toContainText('Fim.')
  const name = new URL((await image.getAttribute('src'))!).pathname.slice(1)
  expect(await readFile(join(dataDir, 'assets', name))).toEqual(await readFile(file))
})
