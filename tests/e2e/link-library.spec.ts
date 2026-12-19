import { raster } from '../synthetic/images'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { treeRow } from './tree'

const url = 'https://example.org/referencia'
const content = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const panelFor = (page: Page, label: string) => page.getByRole('dialog', { name: label, exact: true })
const badge = (page: Page, label: string) => content(page).getByRole('button', { name: new RegExp(', ' + label + '$') })

async function expectCounts(panel: Locator, total: number, citations: number) {
  const choices = panel.getByRole('navigation', { name: 'Consultar links' }).getByRole('button')
  await expect(choices.nth(0)).toHaveAccessibleName(`Todos os links da biblioteca (${total})`)
  await expect(choices.nth(1)).toHaveAccessibleName(`Quem cita este destino (${citations})`)
  await expect(choices.nth(2)).toHaveAccessibleName('Árvore da biblioteca')
}

async function expectTreeReveal(page: Page, name: string) {
  const row = treeRow(page, name)
  await expect(row).toBeInViewport()
  await expect.poll(() => row.evaluate(el => el.getAnimations().some(animation => animation.id === 'tree-reveal'))).toBe(true)
}

async function prepareCitations(page: Page) {
  const secondId = await page.evaluate(async href => {
    const api = window.desktop
    const first = (await api.preferences()).lastPageId!
    const second = (await api.list()).find(item => item.name === 'ArcoVerde' && item.kind === 'page')!
    const internal = 'arvotsuki://note/' + second.id
    await api.savePage(first, 'Consultar [Zeta](' + href + ') e [Projeto](' + internal + ').', (await api.readPage(first)).revision)
    const duplicate = '[Alfa](' + href + ')'
    await api.savePage(second.id, 'Primeira ' + duplicate + '.\n\nSegunda ' + duplicate + '.\n\n[Outra nota](' + internal + ')',
      (await api.readPage(second.id)).revision)
    return second.id
  }, url)
  await page.reload()
  return secondId
}

async function preferences(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = panelFor(page, 'Preferências')
  await dialog.getByRole('searchbox').fill('links')
  return dialog
}

test('a contagem padrão segue cada destino e o caminho leva à citação exata na nota de origem', async ({ page, dataDir }) => {
  const secondId = await prepareCitations(page)
  const external = badge(page, 'Zeta')
  const internal = badge(page, 'Projeto')
  await expect(external).toHaveAttribute('data-count', '3')
  await expect(internal).toHaveAttribute('data-count', '2')
  const file = join(dataDir, 'pages', secondId + '.md')
  await writeFile(file, (await readFile(file, 'utf8')) + '\n\n[Delta](' + url + ') e [Manual](https://example.org/outro)\n')
  await expect(external).toHaveAttribute('data-count', '4')
  await expect(internal).toHaveAttribute('data-count', '2')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await treeRow(page, 'Projetos').getByRole('button', { name: 'Recolher Projetos' }).click()
  await expect(treeRow(page, 'ArcoVerde')).toHaveCount(0)
  await external.click()
  const panel = panelFor(page, 'Zeta')
  await expectCounts(panel, 7, 4)
  await expect(panel.getByRole('button', { name: 'Todos os links da biblioteca (7)' })).toHaveAttribute('aria-pressed', 'true')
  await panel.getByRole('button', { name: 'Quem cita este destino (4)' }).click()
  const labels = panel.locator('.link-result strong')
  await expect(labels).toHaveText(['Alfa', 'Alfa', 'Delta', 'Zeta'])
  await expect(panel.getByText('Nota atual', { exact: true })).toHaveCount(1)
  const current = panel.locator('.link-result').filter({ hasText: 'Zeta' })
  await expect(current.getByText('Nota atual', { exact: true })).toBeVisible()
  await expect(current.locator('.link-source-path')).toContainText('Artigo 5º')
  await panel.getByRole('button', { name: 'Ordenar de Z a A' }).click()
  await expect(labels).toHaveText(['Zeta', 'Delta', 'Alfa', 'Alfa'])
  const occurrence = panel.locator('.link-result').filter({ hasText: 'Segunda Alfa.' })
  const path = occurrence.locator('.link-source-path')
  await expect(path).toContainText('Projetos › ArcoVerde')
  const indentation = await occurrence.evaluate(el => {
    const left = (selector: string) => {
      const range = document.createRange()
      range.selectNodeContents(el.querySelector(selector)!)
      return range.getClientRects()[0].left
    }
    return left('.link-source-path') - left('strong')
  })
  expect(indentation).toBeGreaterThan(0)
  await path.click()
  await expectTreeReveal(page, 'ArcoVerde')
  await expect(page.getByRole('tab', { name: 'ArcoVerde', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => page.evaluate(() => {
    const selection = window.getSelection()
    return [selection?.toString(), selection?.anchorNode?.parentElement?.closest('p')?.textContent]
  })).toEqual(['Alfa', 'Segunda Alfa.'])
})

test('a contagem global oferece filtros cíclicos e os ícones abrem o destino de cada tipo', async ({ page, app }) => {
  await prepareCitations(page)
  const settings = await preferences(page)
  await expect(settings.getByLabel('Mostrar contagem de links')).toBeChecked()
  const mode = settings.getByRole('combobox', { name: 'Contagem exibida' })
  await expect(mode).toHaveValue('destination')
  await mode.selectOption('library')
  await settings.getByRole('button', { name: 'Salvar', exact: true }).click()
  const zeta = badge(page, 'Zeta')
  const project = badge(page, 'Projeto')
  await expect(zeta).toHaveAttribute('data-count', '5')
  await expect(project).toHaveAttribute('data-count', '5')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const tabs = (await page.getByRole('tablist', { name: 'Abas de notas' }).boundingBox())!
  await zeta.click()
  const panel = panelFor(page, 'Zeta')
  await expectCounts(panel, 5, 3)
  await expect(panel.getByRole('button', { name: 'Todos os links da biblioteca' })).toHaveAttribute('aria-pressed', 'true')
  const labels = panel.locator('.link-result strong')
  await expect(labels).toHaveText(['Alfa', 'Alfa', 'Outra nota', 'Projeto', 'Zeta'])
  const filter = (name: string) => panel.getByRole('button', { name, exact: true })
  const width = (name: string) => filter(name).evaluate(el => el.getBoundingClientRect().width)
  const fullWidth = await width('Todos os links')
  const bounds = (await panel.boundingBox())!
  expect(bounds.y).toBeGreaterThanOrEqual(tabs.y + tabs.height)
  await filter('Todos os links').click()
  await expect(labels).toHaveText(['Alfa', 'Alfa', 'Zeta'])
  await expectCounts(panel, 5, 3)
  expect(await panel.boundingBox()).toEqual(bounds)
  expect(await width('Links externos')).toEqual(fullWidth)
  await filter('Links externos').click()
  await expect(labels).toHaveText(['Outra nota', 'Projeto'])
  await expectCounts(panel, 5, 3)
  expect(await panel.boundingBox()).toEqual(bounds)
  expect(await width('Links internos')).toEqual(fullWidth)
  await filter('Links internos').click()
  await expect(labels).toHaveCount(5)
  expect(await panel.boundingBox()).toEqual(bounds)
  const external = await app.evaluateHandle(({ shell }) => {
    const opened: string[] = []
    shell.openExternal = async href => { opened.push(href) }
    return opened
  })
  await filter('Abrir link externo · Zeta').click()
  await expect(panel).toBeHidden()
  await expect.poll(() => external.jsonValue()).toEqual([url])
  await zeta.click()
  await filter('Abrir link interno · Projeto').click()
  await expectTreeReveal(page, 'ArcoVerde')
  await expect(panel).toBeHidden()
  await expect(page.getByRole('tab', { name: 'ArcoVerde', exact: true })).toHaveAttribute('aria-selected', 'true')
})

test('com o contador oculto o menu do link abre as três consultas e o painel fecha pelo X ou por fora', async ({ page }) => {
  await prepareCitations(page)
  const editor = content(page)
  const settings = await preferences(page)
  await settings.getByLabel('Mostrar contagem de links').uncheck()
  await settings.getByRole('button', { name: 'Salvar', exact: true }).click()
  await page.reload()
  const zeta = editor.getByRole('link', { name: 'Zeta', exact: true })
  await expect(zeta).toBeVisible()
  await expect(editor.locator('.link-occurrence-count')).toHaveCount(0)
  const popup = panelFor(page, 'Zeta')
  async function explore() {
    await zeta.click({ button: 'right' })
    await page.getByRole('button', { name: 'Explorar na biblioteca…' }).click()
    await expect(popup.getByRole('button', { name: 'Árvore da biblioteca' })).toHaveAttribute('aria-pressed', 'true')
  }
  await explore()
  await expectCounts(popup, 5, 3)
  await popup.getByRole('searchbox').fill('Consultar')
  await expect(popup.getByRole('button', { name: /Estudos.*Artigo 5º/ })).toBeVisible()
  await popup.getByRole('button', { name: 'Quem cita este destino' }).click()
  await expect(popup.locator('.link-result')).toHaveCount(3)
  await popup.getByRole('button', { name: 'Fechar', exact: true }).click()
  await expect(popup).toBeHidden()
  await explore()
  await popup.getByRole('button', { name: 'Todos os links da biblioteca' }).click()
  await expect(popup.locator('.link-result')).toHaveCount(5)
  await popup.getByRole('heading', { name: 'Zeta', exact: true }).click()
  await expect(popup).toBeVisible()
  const rect = (await popup.boundingBox())!
  await page.mouse.click(rect.x - 5, rect.y + rect.height / 2)
  await expect(popup).toBeHidden()
  await expect(page.getByRole('tab', { name: 'Artigo 5º' })).toHaveAttribute('aria-selected', 'true')
  await explore()
  await popup.getByRole('button', { name: 'Quem cita este destino' }).click()
  await popup.locator('.link-result strong').filter({ hasText: /^Alfa$/ }).first().click()
  await expect(page.getByRole('tab', { name: 'ArcoVerde', exact: true })).toHaveAttribute('aria-selected', 'true')
})

test('ao colar e reabrir uma nota, a biblioteca distingue a imagem, o cartão do YouTube e a página vinculada', async ({ page, app }) => {
  const image = 'https://cdn.example.org/previews/preview?purpose=inline'
  const videoId = 'jQZ12jmwx7w'
  const video = 'https://www.youtube.com/watch?v=' + videoId
  const article = 'https://example.org/analise?versao=2#contexto'
  const gif = 'https://example.org/miniatura.gif'
  const markdown = [
    'Fonte: [- YouTube](' + image + ').',
    '[![Assistir no YouTube](https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg)](' + video + ')',
    'Leia também [![Conferir a matéria](' + gif + ')](' + article + ').',
  ].join('\n\n')
  await page.route('https://i.ytimg.com/**', route => route.abort())
  await page.route(gif, route => route.fulfill({ contentType: 'image/gif',
    body: raster('gif') }))
  const editor = content(page)
  await editor.press('Control+End')
  await editor.press('Enter')
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), markdown)
  await editor.press('Control+v')
  const opened = await app.evaluateHandle(({ shell }) => {
    const urls: string[] = []
    shell.openExternal = async href => { urls.push(href) }
    return urls
  })
  const expected: string[] = []
  async function verifyDestinations() {
    await expect(editor.locator('figure.youtube-card')).toHaveAttribute('data-video-id', videoId)
    for (const [label, href] of [['Assistir no YouTube', video], ['Conferir a matéria', article], ['- YouTube', image]]) {
      await badge(page, '- YouTube').click()
      const panel = panelFor(page, '- YouTube')
      await expectCounts(panel, 3, 1)
      const targetName = 'Abrir link externo · ' + label
      const row = panel.locator('li').filter({ has: page.getByRole('button', { name: targetName, exact: true }) })
      await expect(row).toContainText(new URL(href).host)
      if (href === image) await expect(row).not.toContainText('Imagem')
      if (href === video) await expect(row).toContainText('Vídeo')
      await panel.getByRole('button', { name: targetName, exact: true }).click()
      expected.push(href)
      await expect.poll(() => opened.jsonValue()).toEqual(expected)
    }
  }
  await verifyDestinations()
  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain(video)
  await page.reload()
  await verifyDestinations()
  const settings = await preferences(page)
  await settings.getByLabel('Mostrar contagem de links').uncheck()
  await settings.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(editor.locator('.link-occurrence-count')).toHaveCount(0)
  const card = editor.locator('figure.youtube-card')
  await card.locator('a.youtube-title').click({ button: 'right' })
  await page.getByRole('button', { name: 'Explorar na biblioteca…' }).click()
  const panel = panelFor(page, 'Assistir no YouTube')
  await expectCounts(panel, 3, 1)
  await panel.getByRole('button', { name: 'Quem cita este destino (1)' }).click()
  const occurrence = panel.locator('.link-result').filter({ hasText: 'Nota atual' })
  await expect(occurrence.getByTitle(video, { exact: true })).toBeVisible()
  await occurrence.click()
  await expect(panel).toBeHidden()
  await expect(card).toHaveClass(/ProseMirror-selectednode/)
  await expect(card.locator('iframe')).toHaveCount(0)
  expect(await opened.jsonValue()).toEqual(expected)
})
