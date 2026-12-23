import { mediaPath } from '../synthetic/paths'
import type { Locator, Page } from '@playwright/test'
import { currentPdfPage } from './pdf'
import { expect, test } from './studyFixture'

async function openPdf(page: Page, height: number) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.evaluate(async ({ file, height }) => {
    const api = window.desktop
    const { src } = await api.importMedia(file)
    const id = (await api.preferences()).lastPageId!
    const figure = '<figure data-notarium="document" data-height="' + height + '"><a href="' + src + '">Aula.pdf</a></figure>'
    await api.savePage(id, 'Antes\n\n' + figure + '\n\nDepois', (await api.readPage(id)).revision)
    await api.attachmentDocument({ src, name: 'Aula.pdf' }, { type: 'mark', page: 1, label: 'Início', boxes: [] })
  }, { file: mediaPath('duas-paginas.pdf'), height })
  await page.reload()
  const card = page.locator('figure.pdf-card')
  await card.getByRole('button', { name: /^Abrir PDF na nota/ }).click()
  const line = currentPdfPage(card).locator('.pdf-text-layer').getByText('Orbita 1', { exact: true })
  await expect(line).toBeVisible()
  return { card, line }
}

async function selectLine(page: Page, line: Locator) {
  await line.click()
  const { x, y, width, height } = (await line.boundingBox())!
  await page.mouse.move(x + 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width - 2, y + height / 2, { steps: 12 })
  await page.mouse.up()
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Orbita 1')
}

for (const height of [300, 500]) {
  test('o menu da seleção do PDF copia o mesmo texto que Ctrl+C a ' + height + ' px', async ({ page, app }) => {
    const { card, line } = await openPdf(page, height)
    const read = () => app.evaluate(({ clipboard }) => clipboard.readText())
    await selectLine(page, line)
    await page.keyboard.press('Control+c')
    await expect.poll(read).toBe('Orbita 1')
    await app.evaluate(({ clipboard }) => clipboard.writeText('controle'))
    await line.click({ button: 'right', position: { x: 18, y: 6 } })
    await page.getByRole('button', { name: 'Copiar', exact: true }).click()
    await expect.poll(read).toBe('Orbita 1')
    await expect(card).not.toHaveClass(/ProseMirror-selectednode|media-range-selected/)
  })
}

test('o menu copia em leitura e tela cheia e respeita o menu do marcador', async ({ page, app }) => {
  const { card, line } = await openPdf(page, 500)
  await page.getByRole('button', { name: 'Modo somente leitura', exact: true }).click()
  const copy = card.getByRole('button', { name: 'Copiar', exact: true })
  for (const fullscreen of [false, true]) {
    if (fullscreen) await card.getByRole('button', { name: 'Tela cheia', exact: true }).click()
    await expect.poll(() => card.evaluate(el => document.fullscreenElement === el)).toBe(fullscreen)
    await selectLine(page, line)
    await app.evaluate(({ clipboard }) => clipboard.writeText('controle'))
    await line.click({ button: 'right' })
    await expect(copy).toBeFocused()
    await page.keyboard.press('Enter')
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Orbita 1')
  }
  await selectLine(page, line)
  await card.locator('.pdf-note-pin').click({ button: 'right' })
  await expect(card.locator('.pdf-side').getByRole('button', { name: 'Quem cita' })).toHaveAttribute('aria-pressed', 'true')
  await expect(copy).toBeHidden()
})

test('sem seleção interna o menu da nota ainda copia o cartão ou o texto da nota', async ({ page, app }) => {
  const { card } = await openPdf(page, 300)
  const menu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  const copy = menu.getByRole('button', { name: 'Copiar', exact: true })
  const read = () => app.evaluate(({ clipboard }) => clipboard.readText())
  await card.locator('figcaption strong').click({ button: 'right' })
  await copy.click()
  await expect.poll(read).toBe('Aula.pdf')
  const note = page.getByText('Antes', { exact: true })
  await note.dblclick({ position: { x: 10, y: 10 } })
  await note.click({ button: 'right', position: { x: 10, y: 10 } })
  await copy.click()
  await expect.poll(read).toBe('Antes')
})
