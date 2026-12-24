import { mediaPath } from '../synthetic/paths'
import { readFile } from 'node:fs/promises'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const note = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const options = (page: Page) => page.getByRole('group', { name: 'Opções de colagem', exact: true })

async function copyNote(page: Page, app: ElectronApplication) {
  const images = await readFile('build/icon.png')
  const video = await readFile(mediaPath('playback/video.mp4'))
  const result = await page.evaluate(async ([png, mp4]) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const bytes = (data: string) => Uint8Array.from(atob(data), c => c.charCodeAt(0))
    const image = await api.importImage({ kind: 'bytes', name: 'Figura.png', bytes: bytes(png) })
    const movie = await api.importMedia(new File([bytes(mp4)], 'Aula.mp4'))
    const md = [
      '<ol start="7"><li data-item-indent="2" data-marker-style="decimal"><p><strong><mark data-color="#ffe082">Projeto</mark></strong></p>' +
        '<ul><li><p>Filho <img src="' + image.src + '" alt="Figura" width="48"></p></li></ul></li></ol>',
      '<table data-table-indent="3"><tr><th data-colwidth="180" style="background-color:#ffee88">' +
        '<p><mark data-color="#ffe082">Cabeçalho</mark></p></th></tr>' +
        '<tr><td data-colwidth="180"><p data-indent="1"><em>Conteúdo</em></p></td></tr></table>',
      '<figure data-notarium="media"><a href="' + movie.src + '">Aula.mp4</a></figure>',
      'Fim da nota',
    ].join('\n\n')
    await api.savePage(id, md, (await api.readPage(id)).revision)
    return { id, image: image.src, movie: movie.src }
  }, [images.toString('base64'), video.toString('base64')])
  await page.reload()
  const editor = note(page)
  await expect(editor.locator('th mark')).toHaveText('Cabeçalho')
  await editor.press('Control+a')
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain('Fim da nota')
  await page.evaluate(async id => {
    const api = window.desktop
    await api.savePage(id, '<p></p>', (await api.readPage(id)).revision)
  }, result.id)
  await page.reload()
  await expect(editor).toHaveText('')
  return result
}

async function openOptions(page: Page) {
  await note(page).locator('p').first().click({ button: 'right' })
  const menu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  for (const [index, label] of ['Copiar', 'Colar', 'Opções de colagem'].entries())
    await expect(menu.getByRole('button').nth(index)).toHaveAccessibleName(label)
  await menu.getByRole('button', { name: 'Opções de colagem' }).click()
  await expect(options(page)).toBeVisible()
}

async function checkObjects(page: Page) {
  const editor = note(page)
  await expect(editor.locator('table')).toHaveAttribute('data-table-indent', '3')
  await expect(editor.locator('th mark')).toHaveText('Cabeçalho')
  await expect(editor.locator('th')).toHaveCSS('background-color', 'rgb(255, 238, 136)')
  await expect(editor.locator('td p[data-indent="1"] em')).toHaveText('Conteúdo')
  await expect(editor.getByAltText('Figura')).toHaveAttribute('width', '48')
  await expect(editor.locator('figure.media-file strong')).toHaveText('Aula.mp4')
}

for (const mode of ['Colar como copiado', 'Sem marca-texto', 'Sem marcadores', 'Sem recuos', 'Sem marcadores e recuos', 'Somente mídias e objetos']) {
  test(mode + ' mantém uma tabela recuada intacta na seleção com lista, vídeo e imagem', async ({ page, app }) => {
    const { id, image, movie } = await copyNote(page, app)
    const editor = note(page)
    await openOptions(page)
    await expect(editor).toHaveText('')
    await button(page, mode).click()
    await checkObjects(page)
    const objects = mode === 'Somente mídias e objetos'
    const marked = !objects && !mode.startsWith('Sem marcadores')
    await expect(editor.locator('li')).toHaveCount(marked ? 2 : 0)
    if (marked) await expect(editor.locator('li').first()).toHaveAttribute('data-list-marker', '7.')
    await expect(editor.locator('strong mark')).toHaveCount(objects || mode === 'Sem marca-texto' ? 0 : 1)
    if (objects) await expect(editor).not.toContainText('Projeto')
    else {
      await expect(editor.locator('strong').filter({ hasText: 'Projeto' })).toHaveCount(1)
      await expect(editor).toContainText('Fim da nota')
    }
    await page.keyboard.press('Control+z')
    await expect(editor).toHaveText('')
    await expect(editor.locator('img,table,figure')).toHaveCount(0)
    await page.keyboard.press('Control+y')
    await checkObjects(page)
    await page.keyboard.press('Control+s')
    await expect(page.locator('.save-state')).toHaveText('Salvo')
    const saved = await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
    expect(saved).toContain(movie)
    expect(saved).toContain(image)
    expect(saved).toContain('data-table-indent="3"')
    expect(saved).toContain('data-colwidth="180"')
    await page.reload()
    await checkObjects(page)
  })
}

test('a prévia não altera a nota e a predefinição pode ser reaplicada sem afetar Ctrl+V', async ({ page, app }) => {
  await copyNote(page, app)
  await openOptions(page)
  await button(page, 'Personalizar…').click()
  const dialog = page.getByRole('dialog', { name: 'Personalizar colagem', exact: true })
  const check = (name: string) => dialog.getByRole('checkbox', { name, exact: true })
  const preview = dialog.getByRole('region', { name: 'Prévia da colagem' })
  await expect(preview).toContainText('Projeto')
  await expect(preview).not.toContainText('Cabeçalho')
  await expect(preview.locator('img,video,iframe')).toHaveCount(0)
  await check('Marca-texto').uncheck()
  await check('Numeração').uncheck()
  await check('Recuos').uncheck()
  await button(page, 'Salvar predefinição').click()
  await dialog.getByLabel('Nome da predefinição').fill('Para revisar')
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await button(page, 'Restaurar padrão').click()
  await expect(check('Marca-texto')).toBeChecked()
  await button(page, 'Cancelar').click()
  await expect(note(page)).toHaveText('')
  await openOptions(page)
  await button(page, 'Personalizar…').click()
  await dialog.getByLabel('Predefinição de colagem').selectOption({ label: 'Para revisar' })
  await expect(check('Numeração')).not.toBeChecked()
  await dialog.getByRole('button', { name: 'Colar', exact: true }).click()
  await checkObjects(page)
  await expect(note(page).locator('ol, strong mark')).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(note(page)).toHaveText('')
  await page.keyboard.press('Control+v')
  await expect(note(page).locator('ol strong mark')).toHaveText('Projeto')
  await checkObjects(page)
})

test('a troca da área de transferência entre a prévia e a confirmação não apaga a seleção', async ({ page, app }) => {
  const editor = note(page)
  await editor.fill('Preservar')
  await editor.press('Control+a')
  await app.evaluate(({ clipboard }) => clipboard.writeText('Primeiro'))
  await openOptions(page)
  await app.evaluate(({ clipboard }) => clipboard.writeText('Segundo'))
  await button(page, 'Colar como copiado').click()
  await expect(page.getByText(/A área de transferência mudou/)).toBeVisible()
  await expect(editor).toHaveText('Preservar')
})

test('Somente texto descarta os objetos sem extrair o conteúdo das células ou legendas', async ({ page, app }) => {
  await copyNote(page, app)
  await openOptions(page)
  await button(page, 'Somente texto').click()
  const editor = note(page)
  await expect(editor.locator('p')).toHaveText(['Projeto', 'Filho', 'Fim da nota'])
  await expect(editor.locator('li, img, figure, table, mark, strong')).toHaveCount(0)
})

test('Ctrl+V soma o recuo ao texto de um bloco misto e preserva a tabela', async ({ page }) => {
  const editor = note(page)
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Antes\n\n<table><tr><th>Item</th></tr><tr><td>Um</td></tr></table>\n\nDepois',
      (await api.readPage(id)).revision)
  })
  await page.reload()
  await expect(editor.locator('table')).toHaveCount(1)
  await editor.press('Control+a')
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(editor.locator(':scope > p').last()).toHaveAttribute('data-indent', '2')
  await page.keyboard.press('Control+v')
  await expect(editor.locator('table')).toHaveCount(2)
  await expect(editor.locator('table[data-table-indent]')).toHaveCount(0)
  await expect(editor.locator(':scope > p[data-indent="2"]')).toHaveText(['Antes', 'Depois'])
  await expect(editor.locator(':scope > p')).toHaveText(['Antes', 'Depois', 'Antes', 'Depois'])
})
