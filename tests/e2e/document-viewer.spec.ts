import { mediaPath } from '../synthetic/paths'
import { once } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from './electronFixture'
import { currentPdfPage } from './pdf'

test('lê páginas do PDF, Markdown formatado e TXT literal e respeita as preferências por formato', async ({ app, page, dataDir }) => {
  const pdf = mediaPath('duas-paginas.pdf')
  const md = join(dataDir, 'Resumo.markdown')
  const txt = join(dataDir, 'Trecho.txt')
  const plain = '# Título literal\n\n  **sem formatação**\n'
  await writeFile(md, '# Título do anexo\n\nTexto com **destaque**.')
  await writeFile(txt, plain)
  const paths = [pdf, md, txt].map(path => pathToFileURL(path).href)
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.fill('')
  await app.evaluate(({ clipboard }, lines) => clipboard.writeText(lines.join('\n')), paths)
  await editor.press('Control+v')
  const cards = editor.locator('figure.document-file')
  await expect(cards).toHaveCount(3)
  const [pdfCard, mdCard, txtCard] = await cards.all()
  await pdfCard.getByRole('button', { name: /Abrir PDF na nota/ }).click()
  const current = currentPdfPage(pdfCard)
  const canvas = current.locator('canvas')
  await expect(pdfCard.locator('.document-pdf-page canvas')).toHaveCount(2)
  const color = () => canvas.evaluate((c: HTMLCanvasElement) => {
    // Both orbits have a coloured centre at this point.
    const pixel = c.getContext('2d')!.getImageData(Math.floor(c.width / 2), Math.floor(c.height * .8), 1, 1).data
    return [pixel[0], pixel[1], pixel[2]]
  })
  await expect.poll(color).toEqual([255, 0, 0])
  await pdfCard.getByRole('button', { name: 'Próxima página' }).click()
  await expect.poll(color).toEqual([0, 0, 255])
  await pdfCard.getByRole('button', { name: 'Página anterior' }).click()
  await expect.poll(color).toEqual([255, 0, 0])
  const number = pdfCard.getByRole('spinbutton', { name: 'Número da página' })
  await number.fill('2')
  await number.press('Enter')
  await expect.poll(color).toEqual([0, 0, 255])
  const pageText = current.locator('.pdf-text-layer').getByText('Orbita 2', { exact: true })
  await pageText.dblclick({ position: { x: 6, y: 5 } })
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Orbita')
  await pdfCard.getByRole('button', { name: /Recolher documento/ }).click()
  await expect(pdfCard.locator('canvas')).toHaveCount(0)
  await mdCard.getByRole('button', { name: /Abrir Markdown na nota/ }).click()
  await expect(mdCard.getByRole('heading', { name: 'Título do anexo' })).toBeVisible()
  await expect(mdCard.getByText('destaque', { exact: true })).toHaveJSProperty('tagName', 'STRONG')
  await txtCard.getByRole('button', { name: /Abrir TXT na nota/ }).click()
  expect(await txtCard.locator('pre').textContent()).toBe(plain)
  await txtCard.locator('pre').evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(async ({ clipboard }) => (await clipboard.readText()).trimEnd())).toBe(plain.trimEnd())
  await editor.press('Control+s')
  const note = () => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })
  await expect.poll(note).toContain('Trecho.txt')
  expect(await note()).not.toContain('Título do anexo')
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Preferências' })
  for (const format of ['PDF', 'Markdown', 'TXT']) {
    await expect(settings.getByRole('checkbox', { name: 'Permitir abrir ' + format + ' dentro da nota' })).toBeChecked()
  }
  await settings.getByRole('checkbox', { name: 'Permitir abrir TXT dentro da nota' }).uncheck()
  await settings.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(txtCard.locator('pre')).toHaveCount(0)
  await page.reload()
  await expect(txtCard.getByRole('button', { name: /Abrir TXT na nota/ })).toHaveCount(0)
  await expect(mdCard.getByRole('button', { name: /Abrir Markdown na nota/ })).toBeVisible()

  const opened = await app.evaluateHandle(({ shell }) => {
    const paths: string[] = []
    shell.openPath = async path => { paths.push(path); return '' }
    return paths
  })
  for (const [card, file] of [[pdfCard, pdf], [mdCard, md], [txtCard, txt]] as const) {
    await card.locator('figcaption').click({ button: 'right' })
    const external = page.getByRole('button', { name: 'Abrir no aplicativo padrão', exact: true })
    await expect(external).toHaveAttribute('title', /cópia temporária para leitura/)
    await external.click()
    await expect.poll(async () => (await opened.jsonValue()).at(-1)).toMatch(file === pdf ? /\.pdf$/ : file === md ? /\.(md|markdown)$/ : /\.txt$/)
    expect((await opened.jsonValue()).at(-1)).toContain('external-media-cache')
    expect(await readFile((await opened.jsonValue()).at(-1)!)).toEqual(await readFile(file))
  }
})

test('carrega o documento da web ao abrir e conserva a prévia e a origem ao guardar uma cópia offline', async ({ app, page }) => {
  const hits: string[] = []
  let online = true
  const text = '# Material de apoio\n\n**Trecho legível**\n\n![Diagrama](http://127.0.0.1:PORT/diagrama.png)'
  let port = 0
  const server = createServer((req, res) => {
    hits.push(req.url!)
    if (!online || req.url !== '/material.md') { res.writeHead(404).end(); return }
    res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8' }).end(text.replace('PORT', String(port)))
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  port = (server.address() as AddressInfo).port
  try {
    const url = 'http://127.0.0.1:' + port + '/material.md'
    const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await editor.fill('')
    await app.evaluate(({ clipboard }, url) => clipboard.writeText(url), url)
    await editor.press('Control+v')
    const card = editor.locator('figure.document-file')
    const open = card.getByRole('button', { name: /Abrir Markdown na nota/ })
    await expect(open).toBeVisible()
    expect(hits).toEqual([])
    await open.click()
    await expect(card.getByRole('heading', { name: 'Material de apoio' })).toBeVisible()
    await editor.press('Control+f')
    const query = page.locator('[data-find-input]')
    await query.fill('legivel')
    await expect(page.locator('.search-count')).toHaveText('1 de 1')
    await card.getByRole('button', { name: 'Buscar neste Markdown' }).click()
    const local = card.getByRole('searchbox', { name: 'Buscar neste Markdown' })
    await local.fill('apoio')
    await expect(card.locator('.markdown-search [role=status]')).toHaveText('1 de 1')
    await local.press('Escape')
    await expect(query).toBeFocused()
    await expect(query).toHaveValue('legivel')
    await query.press('Escape')
    expect(hits).toEqual(['/material.md'])
    await card.getByRole('button', { name: /Guardar cópia na nota/ }).click()
    await expect(card.getByRole('button', { name: /Guardar cópia na nota/ })).toHaveCount(0)
    await editor.press('Control+s')
    await expect.poll(async () => page.evaluate(async () => {
      const api = window.desktop
      return (await api.readPage((await api.preferences()).lastPageId!)).markdown
    })).toContain('data-source-url="' + url + '"')
    const downloads = hits.slice()
    online = false
    await page.reload()
    await open.click()
    await expect(card.getByRole('heading', { name: 'Material de apoio' })).toBeVisible()
    expect(hits).toEqual(downloads)
    expect(hits).not.toContain('/diagrama.png')
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
