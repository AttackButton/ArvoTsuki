import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { pdfHref } from '../../src/shared/pdf-link'
import { expect, test } from './electronFixture'

async function prepare(page: Page, dataDir: string, withSummary = false) {
  const pdf = await PDFDocument.create()
  pdf.addPage([400, 500]).drawText('Transporte', { x: 40, y: 410 })
  const file = join(dataDir, 'Biologia celular.pdf')
  await writeFile(file, await pdf.save())
  const state = await page.evaluate(async ({ file, withSummary }) => {
    const api = window.desktop
    const { src } = await api.importMedia(file)
    const ref = { src, name: 'Biologia celular.pdf' }
    const card = '<figure data-notarium="document"><a href="' + src + '">Biologia celular.pdf</a></figure>'
    const book = await api.create('notebook', null, 'Citologia')
    const aula = await api.create('page', book.id, 'Aula', [
      '# Membrana plasmática', card, 'Exemplo\n\n'.repeat(48), '# Transporte ativo', card, 'Fim',
    ].join('\n\n'))
    if (withSummary) {
      const notes = await api.create('notebook', null, 'Fichamentos')
      await api.create('page', notes.id, 'Resumo', '# Transporte pela membrana\n\n' + card)
    }
    const discarded = await api.create('page', null, 'Descartada', card)
    await api.removeMany([discarded.id], true)
    const reading = await api.attachmentDocument(ref, {
      type: 'mark', page: 1, label: 'Transporte', boxes: [[.1, .1, .2, .1]],
    })
    const copy = await api.attachmentDocument(ref, { type: 'copy', name: 'Revisão.pdf', clean: true })
    const independent = '<figure data-notarium="document" data-document-id="' + copy.id +
      '"><a href="' + src + '">Revisão.pdf</a></figure>'
    return { origin: aula.id, reading: reading.id, mark: reading.marks[0].id, independent }
  }, { file, withSummary })
  const { independent, ...target } = state
  const href = pdfHref({
    ...target, file: target.reading, occurrence: randomUUID(), page: 1, format: 'panel', color: 'none',
  })
  await page.evaluate(async ({ origin, markdown }) => {
    const api = window.desktop
    await api.create('page', null, 'Revisão', markdown)
    await api.setPreferences({
      lastPageId: origin, openPageIds: [origin], pdfExpand: false, showLinkCounts: false,
      confirmSingleMediaDeletion: false,
    })
  }, { origin: target.origin, markdown: independent + '\n\n[Transporte](' + href + ')' })
  await page.reload()
  const tab = page.getByRole('tab', { selected: true })
  await expect(tab).toHaveText('Aula')
  const cards = page.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('figure.pdf-card')
  const badges = cards.locator('.pdf-occurrence-count:visible')
  const menu = page.locator('.pdf-occurrences-menu')
  const destinations = menu.locator('.pdf-occurrence-go')
  const current = menu.locator('.pdf-occurrence-go[aria-current="location"]')
  return { tab, cards, badges, menu, destinations, current }
}

async function expectDestination(card: Locator) {
  await expect(card).toHaveClass(/ProseMirror-selectednode/)
  await expect(card).toBeInViewport()
}

test('agrupa a mesma leitura por nota e navega até o cartão de cada seção', async ({ page, dataDir }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const { tab, cards, badges, menu, destinations, current } = await prepare(page, dataDir, true)
  await expect(badges).toHaveText(['3', '3'])
  await expect(badges.first()).toHaveAttribute('title', 'Outras notas com este PDF')
  await badges.first().click()
  await expect(menu).toContainText('3 ocorrências em 2 notas')
  await expect(destinations).toHaveCount(3)
  for (const name of ['Citologia', 'Aula', 'Fichamentos', 'Resumo']) await expect(menu).toContainText(name)
  await expect(menu).not.toContainText(/Revisão|Descartada/)
  await expect(current).toContainText('Membrana plasmática')
  await expect(cards.last()).not.toBeInViewport()
  await destinations.filter({ hasText: 'Transporte ativo' }).click()
  await expect(menu).toBeHidden()
  await expectDestination(cards.last())
  await badges.last().click()
  await expect(current).toContainText('Transporte ativo')
  await destinations.filter({ hasText: 'Transporte pela membrana' }).click()
  await expect(tab).toHaveText('Resumo')
  await expectDestination(cards)
  await expect(badges).toHaveText('3')
  await badges.click()
  await expect(current).toContainText('Transporte pela membrana')
  await destinations.filter({ hasText: 'Membrana plasmática' }).click()
  await expect(tab).toHaveText('Aula')
  await expectDestination(cards.first())
})

test('o contador na mesma nota desaparece ao remover um dos dois cartões e volta ao desfazer', async ({ page, dataDir }) => {
  const { cards, badges, menu, destinations } = await prepare(page, dataDir)
  await expect(badges).toHaveText(['2', '2'])
  await expect(badges.first()).toHaveAttribute('title', 'Outras ocorrências nesta nota')
  await badges.first().press('Enter')
  await expect(menu).toContainText('2 ocorrências nesta nota')
  await expect(destinations).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(badges.first()).toBeFocused()
  await badges.first().click()
  await destinations.filter({ hasText: 'Transporte ativo' }).click()
  await expectDestination(cards.last())
  await page.keyboard.press('Delete')
  await expect(cards).toHaveCount(1)
  await expect(badges).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(badges).toHaveText(['2', '2'])
})

test('a preferência começa ativada, persiste ao recarregar e atualiza os cartões abertos', async ({ page, dataDir }) => {
  const { cards, badges } = await prepare(page, dataDir)
  const enabled = () => page.evaluate(async () => (await window.desktop.preferences()).showPdfOccurrences)
  const setEnabled = async (value: boolean) => {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    const prefs = page.getByRole('dialog', { name: 'Preferências' })
    await prefs.getByRole('searchbox').fill('ocorrências no cartão')
    const option = prefs.getByLabel('Mostrar o número de ocorrências no cartão do PDF')
    await expect(option).toBeChecked({ checked: !value })
    await option.setChecked(value)
    await prefs.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(prefs).toBeHidden()
  }
  expect(await enabled()).toBe(true)
  await expect(badges).toHaveText(['2', '2'])
  await setEnabled(false)
  await expect(badges).toHaveCount(0)
  await page.reload()
  await expect(cards).toHaveCount(2)
  expect(await enabled()).toBe(false)
  await expect(badges).toHaveCount(0)
  await setEnabled(true)
  await expect(badges).toHaveText(['2', '2'])
})

test('duas vistas não duplicam cartões e o salto usa a seção editada no outro painel', async ({ page, dataDir }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const { tab, menu, destinations, badges } = await prepare(page, dataDir, true)
  await expect(badges).toHaveText(['3', '3'])
  await tab.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Dividir aba', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Dividir à direita', exact: true }).click()
  const main = page.locator('article[data-pane="0"]')
  const side = page.locator('article[data-pane="1"]')
  const sideCards = side.locator('figure.pdf-card')
  const count = '.pdf-occurrence-count:visible'
  await expect(side.locator(count)).toHaveText(['3', '3'])
  await side.locator(count).first().click()
  await expect(menu).toContainText('3 ocorrências em 2 notas')
  await destinations.filter({ hasText: 'Transporte ativo' }).click()
  await expectDestination(sideCards.last())
  await side.locator(count).last().click()
  await destinations.filter({ hasText: 'Transporte pela membrana' }).click()
  await expectDestination(main.locator('figure.pdf-card'))
  await side.getByRole('heading', { name: 'Membrana plasmática' }).click()
  await page.keyboard.press('End')
  await page.keyboard.insertText(' em estudo')
  await main.locator(count).click()
  await destinations.filter({ hasText: 'Membrana plasmática em estudo' }).click()
  await expectDestination(sideCards.first())
  await expect(tab).toHaveText('Resumo')
})

test('o menu permanece acessível em tela cheia e sai do leitor ao navegar', async ({ page, dataDir }) => {
  const { cards, badges, menu, destinations } = await prepare(page, dataDir)
  const first = cards.first()
  await first.getByRole('button', { name: /^Abrir PDF na nota/ }).click()
  await expect(first.locator('canvas').first()).toBeVisible()
  await first.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect(page.locator('figure.pdf-card:fullscreen')).toBeVisible()
  await badges.first().click()
  await expect(menu).toBeInViewport()
  await destinations.filter({ hasText: 'Transporte ativo' }).click()
  await expect(page.locator('figure.pdf-card:fullscreen')).toHaveCount(0)
  await expectDestination(cards.last())
})
