import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

const body = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const mode = (page: Page) => button(page, 'Modo noturno')
const image = (page: Page) => body(page).getByAltText('Amostra')
const selection = (page: Page) => page.evaluate(() => getSelection()?.toString().trim())

async function openNote(page: Page, dataDir: string) {
  const { id, src } = await page.evaluate(async () => {
    const api = window.desktop
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 48
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#d32359'
    ctx.fillRect(0, 0, 96, 48)
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!)))
    const { src } = await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()) })
    const other = (await api.preferences()).lastPageId!
    const markdown = [
      'Resumo de óptica',
      '<span style="color:#082436">Reflexão</span> e <mark data-color="#ffe082">refração</mark>.',
      '[Artigo](folio-local://note/' + other + ') e [Fonte](https://example.org/)',
      '<table><tr><td style="background-color:#fff1c4">Índice</td><td>1,5</td></tr></table>',
      '<img src="' + src + '" alt="Amostra" width="96">',
      'Conclusão',
    ].join('\n\n')
    const { id } = await api.create('page', null, 'Luz', markdown)
    await api.setPreferences({ theme: 'light', openPageIds: [id], lastPageId: id })
    return { id, src }
  })
  await page.reload()
  await expect(image(page)).toBeVisible()
  await image(page).evaluate((img: HTMLImageElement) => img.decode())
  return { read: () => readFile(join(dataDir, 'pages', id + '.md'), 'utf8'), asset: join(dataDir, 'assets', basename(src)) }
}

// Avoid capturing subpixel edges where the paper shows through.
async function swatch(page: Page) {
  await image(page).scrollIntoViewIfNeeded()
  const { x, y } = (await image(page).boundingBox())!
  return page.screenshot({ clip: { x: Math.ceil(x) + 8, y: Math.ceil(y) + 8, width: 16, height: 16 } })
}

// Composite actual computed CSS colors, including translucent fills, on the
// paper. Canvas resolves color-mix and other non-rgb values into sRGB.
function colors(page: Page) {
  return body(page).evaluate(root => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    function paint(css: string) {
      ctx.fillStyle = css
      ctx.fillRect(0, 0, 1, 1)
    }
    const pixel = () => [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
    function luminance(rgb: number[]) {
      const [r, g, b] = rgb.map(c => c / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
      return .2126 * r + .7152 * g + .0722 * b
    }
    function sample(selector: string) {
      const target = root.querySelector(selector)!
      const chain: Element[] = []
      for (let el: Element | null = target; el; el = el.parentElement) chain.unshift(el)
      paint('white')
      for (const el of chain) paint(getComputedStyle(el).backgroundColor)
      const paper = luminance(pixel())
      paint(getComputedStyle(target).color)
      const ink = pixel()
      const text = luminance(ink)
      const contrast = (Math.max(paper, text) + .05) / (Math.min(paper, text) + .05)
      return { paper, ink, contrast }
    }
    return {
      plain: sample('p'), span: sample('span[style*="color"]'), mark: sample('mark'),
      internal: sample('a[href^="folio-local:"]'), external: sample('a[href^="https:"]'),
      cell: sample('td p'),
    }
  })
}

test('modo noturno e somente leitura preservam a nota, a imagem e as cores em todas as combinações', async ({ page, app, dataDir }) => {
  const { read, asset } = await openNote(page, dataDir)
  const editor = body(page)
  // Establish the editor's canonical Markdown before comparing file contents.
  await editor.press('Control+End')
  await page.keyboard.insertText('.')
  await editor.press('Control+s')
  await expect.poll(read).toContain('Conclusão.')
  // Start with an empty history so the final edit can't be grouped with
  // the punctuation used to normalize the fixture.
  await page.reload()
  await expect(editor).toContainText('Conclusão.')
  await image(page).evaluate((img: HTMLImageElement) => img.decode())
  const original = await read()
  const bytes = await readFile(asset)
  const light = await colors(page)
  const picture = await swatch(page)
  const menu = page.locator('.menubar')
  const chrome = await menu.evaluate(el => getComputedStyle(el).backgroundColor)
  await editor.getByText('Resumo de óptica').dblclick({ position: { x: 18, y: 10 } })
  await expect.poll(() => selection(page)).toBe('Resumo')
  await mode(page).click()
  await expect(mode(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(editor).toBeEditable()
  await expect.poll(() => selection(page)).toBe('Resumo')
  await expect(menu).toHaveCSS('background-color', chrome)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  const night = await colors(page)
  expect(night.plain.paper).toBeLessThan(.1)
  expect(night.cell.paper).toBeLessThan(light.cell.paper)
  expect(night.mark.paper).toBeLessThan(light.mark.paper)
  for (const [key, sample] of Object.entries(night)) expect(sample.contrast, key).toBeGreaterThanOrEqual(4.5)
  expect(await swatch(page)).toEqual(picture)

  await page.keyboard.press('Control+Shift+m')
  await expect(editor).toHaveAttribute('aria-readonly', 'true')
  await editor.press('Control+f')
  await page.getByRole('search').getByLabel('Pesquisar', { exact: true }).fill('óptica')
  await expect(editor.locator('.search-hit')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('óptica')
  await mode(page).click()
  await expect(mode(page)).toHaveAttribute('aria-pressed', 'false')
  await expect(editor).toHaveAttribute('aria-readonly', 'true')
  await page.keyboard.type('Bloqueado')
  await expect(editor).not.toContainText('Bloqueado')
  await expect.poll(() => colors(page)).toEqual(light)
  expect(await read()).toBe(original)

  await mode(page).click()
  await button(page, 'Editar nota').click()
  await expect(editor).toBeEditable()
  await expect(mode(page)).toHaveAttribute('aria-pressed', 'true')
  await editor.press('Control+End')
  await page.keyboard.insertText(' Revisada.')
  await mode(page).click()
  await editor.press('Control+s')
  await expect.poll(read).toBe(original.replace('Conclusão.', 'Conclusão. Revisada.'))
  await expect.poll(() => colors(page)).toEqual(light)
  await editor.press('Control+z')
  await expect.poll(read).toBe(original)
  expect(await readFile(asset)).toEqual(bytes)
})

test('a paleta, o menu Exibir e o botão compartilham o modo e a cópia preserva a cor do texto', async ({ page, app, dataDir }) => {
  await openNote(page, dataDir)
  const editor = body(page)
  await editor.press('Control+p')
  const search = page.getByRole('dialog', { name: 'Paleta de comandos' }).getByRole('combobox')
  await search.fill('modo noturno')
  await search.press('Enter')
  await expect(mode(page)).toHaveAttribute('aria-pressed', 'true')
  await editor.getByText('Reflexão', { exact: true }).dblclick()
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain('Reflexão')
  await editor.press('Control+End')
  await editor.press('Control+v')
  await expect(editor.locator('[data-night-ink]')).toHaveCount(2)
  await button(page, 'Exibir').click()
  const item = page.getByRole('group', { name: 'Exibir' }).getByRole('button', { name: 'Modo noturno', exact: true })
  await expect(item).toHaveAttribute('aria-pressed', 'true')
  await item.click()
  await expect(mode(page)).toHaveAttribute('aria-pressed', 'false')
  await expect(editor.locator('[data-night-ink]').last()).toHaveCSS('color', 'rgb(8, 36, 54)')
})

test('Somente PDFs conserva as cores e imagens da nota e continua selecionado ao reabrir', async ({ page, dataDir }) => {
  await openNote(page, dataDir)
  const light = await colors(page)
  const picture = await swatch(page)
  const options = button(page, 'Opções do modo noturno')
  await options.click()
  await expect(button(page, 'Notas e PDFs')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Somente PDFs').click()
  await expect(button(page, 'Notas e PDFs')).toHaveAttribute('aria-pressed', 'false')
  await expect(button(page, 'Somente notas')).toHaveAttribute('aria-pressed', 'false')
  await button(page, 'Preto e branco').click()
  await button(page, 'Preservar imagens').click()
  await page.keyboard.press('Escape')
  await expect(mode(page)).toHaveAttribute('aria-pressed', 'false')
  await body(page).press('Control+Shift+d')
  await expect(mode(page)).toHaveAttribute('aria-pressed', 'true')
  expect(await colors(page)).toEqual(light)
  expect(await swatch(page)).toEqual(picture)
  await expect.poll(() => page.evaluate(() => window.desktop.preferences())).toMatchObject({
    nightMode: true, nightScope: 'pdf', nightMonochrome: true, nightPreserveImages: false,
  })
  await page.reload()
  await expect(image(page)).toBeVisible()
  await expect(mode(page)).toHaveAttribute('aria-pressed', 'true')
  expect(await colors(page)).toEqual(light)
  await options.click()
  await expect(button(page, 'Somente PDFs')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Notas e PDFs').click()
  await page.keyboard.press('Escape')
  expect((await colors(page)).plain.paper).toBeLessThan(.1)
  expect(await swatch(page)).not.toEqual(picture)
})

test('opções noturnas persistem sem depender do tema e a imagem só muda por escolha', async ({ page, dataDir }) => {
  const { read } = await openNote(page, dataDir)
  const original = await read()
  const picture = await swatch(page)
  await body(page).press('Control+Shift+d')
  await expect(mode(page)).toHaveAttribute('aria-pressed', 'true')
  const options = button(page, 'Opções do modo noturno')
  await options.click()
  await expect(button(page, 'Preservar imagens')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, 'Notas e PDFs')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Preto e branco').click()
  await page.keyboard.press('Escape')
  const monochrome = await colors(page)
  for (const { ink } of Object.values(monochrome)) expect(Math.max(...ink) - Math.min(...ink)).toBeLessThanOrEqual(2)
  expect(await swatch(page)).toEqual(picture)
  await options.click()
  await button(page, 'Preservar imagens').click()
  await page.keyboard.press('Escape')
  expect(await swatch(page)).not.toEqual(picture)
  await button(page, 'Usar tema escuro').click()
  await expect.poll(() => page.evaluate(() => window.desktop.preferences())).toMatchObject({
    theme: 'dark', nightMode: true, nightMonochrome: true, nightPreserveImages: false,
  })
  await page.reload()
  await expect(image(page)).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(mode(page)).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => colors(page)).toEqual(monochrome)
  await mode(page).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await read()).toBe(original)
})
