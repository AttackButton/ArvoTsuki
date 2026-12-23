import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { pdfHref } from '../../src/shared/pdf-link'
import { expect, test } from './electronFixture'
import { currentPdfPage } from './pdf'
import { treeRow } from './tree'

async function prepare(page: Page, dataDir: string, separateNote: boolean) {
  // The first page gives the viewer a different initial aspect ratio. The
  // following page leaves enough scroll range to center the footer on page 4.
  const pdf = await PDFDocument.create()
  pdf.addPage([600, 300]).drawText('Sumario', { x: 40, y: 220 })
  pdf.addPage([500, 800]).drawText('Topo', { x: 440, y: 768, size: 16 })
  pdf.addPage([500, 800])
  const footer = pdf.addPage([500, 800])
  footer.drawText('Anotacao perto do rodape', { x: 125, y: 64, size: 16 })
  footer.drawText('Segunda linha', { x: 125, y: 40, size: 16 })
  pdf.addPage([500, 800])
  const file = join(dataDir, 'Caderno.pdf')
  await writeFile(file, await pdf.save())
  const state = await page.evaluate(async ({ file, separateNote }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const { src } = await api.importMedia(file)
    const ref = { src, name: 'Caderno.pdf' }
    const original = await api.attachmentDocument(ref)
    const copy = await api.attachmentDocument(ref, { type: 'copy', name: 'Revisão.pdf', clean: true })
    const reading = await api.attachmentDocument({ src, name: copy.name, documentId: copy.id }, {
      type: 'editMarks', before: [], after: [
        { id: crypto.randomUUID(), page: 4, label: 'Rodapé', kind: 'highlight', color: '#ffe596',
          boxes: [[.25, .9, .45, .02], [.25, .93, .3, .02]] },
        { id: crypto.randomUUID(), page: 2, label: 'Topo', kind: 'quote', boxes: [[.88, .02, .1, .02]] },
      ],
    })
    const card = '<figure data-notarium="document" data-height="340" data-document-id="' + copy.id + '"><a href="' + src + '">Revisão.pdf</a></figure>'
    const content = [
      '# Leituras', '## Original', '<figure data-notarium="document"><a href="' + src + '">Caderno.pdf</a></figure>',
      '## Revisão', '### Passagens', 'Antes\n\n'.repeat(30), card, 'Depois\n\n'.repeat(30),
      '### Exercícios', 'Perguntas', '# Apêndice', 'Bibliografia',
    ].join('\n\n')
    const book = separateNote && await api.create('notebook', null, 'Fontes')
    const origin = book ? (await api.create('page', book.id, 'Material de estudo', content)).id : id
    if (separateNote) await api.saveHeadingFolds(origin, (await api.readPage(origin)).revision, [0])
    await api.setPreferences({ pageZoom: 150, pdfExpand: false, lastPageId: id, openPageIds: [id] })
    return { id, origin, file: original.id, reading: reading.id, marks: reading.marks, content, card }
  }, { file, separateNote })
  const links = state.marks.map(mark => {
    const href = pdfHref({
      file: state.file, origin: state.origin, reading: state.reading, mark: mark.id,
      occurrence: randomUUID(), format: 'panel', color: 'none', page: mark.page,
    })
    return '[' + mark.label + '](' + href + ')'
  })
  // Even an identical reading in the citing note must not steal the jump.
  const markdown = [...links, separateNote ? state.card : state.content].join('\n\n')
  await page.evaluate(async ({ id, markdown }) => {
    const api = window.desktop
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, { id: state.id, markdown })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const jump = (label: string) => editor.locator('a[data-library-link="pdf"]').filter({ hasText: label }).click()
  const card = editor.locator('figure.pdf-card').filter({ hasText: 'Revisão.pdf' })
  return { card, editor, jump }
}

async function expectCentered(card: Locator, number: number) {
  const current = currentPdfPage(card)
  await expect(current).toHaveAttribute('data-page', String(number))
  await expect(current).toHaveAttribute('data-rendered', '')
  const pulse = current.locator('.pdf-highlight.pdf-pulse')
  await expect(pulse.first()).toBeInViewport()
  const offsets = () => pulse.evaluateAll(boxes => {
    if (!boxes.length) return
    const article = boxes[0].closest('.paper-scroll')!
    const pane = article.getBoundingClientRect()
    const header = article.querySelector('.split-header')?.getBoundingClientRect().height ?? 0
    const preview = boxes[0].closest<HTMLElement>('.document-preview')!
    const reader = preview.getBoundingClientRect()
    const nav = preview.querySelector('.document-pdf-nav')!.getBoundingClientRect()
    const scale = preview.currentCSSZoom || 1
    const bottom = reader.top + (preview.clientTop + preview.clientHeight) * scale
    const rects = boxes.map(el => el.getBoundingClientRect())
    const middle = (rects[0].top + rects.at(-1)!.bottom) / 2
    return {
      reader: Math.abs(middle - (nav.bottom + bottom) / 2),
      note: Math.abs(middle - (pane.top + header + pane.bottom) / 2) / pane.height,
      visible: rects.every(r => r.top >= nav.bottom && r.bottom <= bottom &&
        r.left >= reader.left && r.right <= reader.left + preview.clientWidth * scale),
    }
  })
  await expect(async () => {
    const measured = await offsets()
    expect(measured?.reader).toBeLessThan(5)
    expect(measured?.note).toBeLessThan(.08)
    expect(measured?.visible).toBe(true)
  }).toPass({ timeout: 1500 })
}

test('um clique abre a nota fechada e sua seção recolhida, localiza a leitura correta e centraliza o rodapé', async ({ page, dataDir }) => {
  await page.setViewportSize({ width: 1200, height: 730 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { card, editor, jump } = await prepare(page, dataDir, true)
  const tab = page.getByRole('tab', { name: 'Material de estudo', exact: true })
  const book = treeRow(page, 'Fontes')
  await book.getByRole('button', { name: 'Recolher Fontes' }).click()
  await expect(book).toHaveAttribute('aria-expanded', 'false')
  await expect(tab).toHaveCount(0)
  await jump('Rodapé')
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(editor.getByRole('button', { name: 'Recolher seção: Leituras' })).toBeVisible()
  await expect(editor.locator('figure.pdf-card').first().locator('.document-preview')).toBeHidden()
  await expectCentered(card, 4)
  await expect(book).toHaveAttribute('aria-expanded', 'false')
  await expect(treeRow(page, 'Material de estudo')).toHaveCount(0)
  await expect(currentPdfPage(card).locator('.pdf-pulse').first()).toHaveCSS('animation-name', 'none')
  await expect(currentPdfPage(card).locator('.pdf-pulse')).toHaveCount(0)
  await expect(currentPdfPage(card).locator('.pdf-highlight')).toHaveCount(2)
  await page.getByRole('button', { name: 'Voltar à nota de origem', exact: true }).click()
  await expect(editor.locator('a[data-library-link="pdf"]').filter({ hasText: 'Rodapé' })).toBeInViewport()
  await expect(book).toHaveAttribute('aria-expanded', 'false')
})

test('a citação na mesma nota abre o leitor e uma segunda citação enquadra a seleção com zoom', async ({ page, dataDir }) => {
  await page.setViewportSize({ width: 1280, height: 820 })
  const { card, editor, jump } = await prepare(page, dataDir, false)
  await expect(card.locator('.document-preview')).toBeHidden()
  await jump('Rodapé')
  await expectCentered(card, 4)
  for (let i = 0; i < 5; i++) await card.getByRole('button', { name: 'Aumentar zoom do PDF' }).click()
  const ancestors = ['Passagens', 'Revisão', 'Leituras']
  const unrelated = ['Apêndice', 'Exercícios', 'Original']
  const fold = (title: string) => editor.getByRole('button', { name: 'Recolher seção: ' + title, exact: true })
  for (const title of [...unrelated, ...ancestors]) await fold(title).click()
  await expect(card).toBeHidden()
  await jump('Topo')
  await expectCentered(card, 2)
  for (const title of ancestors) await expect(fold(title)).toBeVisible()
  for (const title of unrelated)
    await expect(editor.getByRole('button', { name: 'Expandir seção: ' + title, exact: true })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Ajustar à largura' })).toHaveText('150%')
  await expect(currentPdfPage(card).locator('.pdf-highlight')).toHaveCount(0)
})

test('o salto usa a divisão já aberta e conserva a posição das outras leituras', async ({ page, dataDir }) => {
  await page.setViewportSize({ width: 1380, height: 760 })
  const { jump } = await prepare(page, dataDir, true)
  const source = page.getByRole('tab', { selected: true })
  const sourceName = await source.getAttribute('aria-label')
  await jump('Rodapé')
  const tab = page.getByRole('tab', { name: 'Material de estudo', exact: true })
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('figure.pdf-card .pdf-pulse').first()).toBeVisible()
  await tab.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Dividir aba', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Dividir à direita', exact: true }).click()
  const main = page.locator('article[data-pane="0"]')
  const split = page.locator('article[data-pane="1"]')
  const copy = split.locator('figure.pdf-card').filter({ hasText: 'Revisão.pdf' })
  await expect(copy).toBeAttached()
  const back = page.getByRole('button', { name: 'Voltar à nota de origem', exact: true })
  await back.click()
  await expect(page.getByRole('tab', { name: sourceName!, exact: true })).toHaveAttribute('aria-selected', 'true')
  await main.locator('a[data-library-link="pdf"]').filter({ hasText: 'Topo' }).click()
  await expectCentered(copy, 2)
  await expect(main.locator('.document-preview')).toBeHidden()
  await expect(tab).toHaveAttribute('aria-selected', 'false')
  await expect(back).toBeEnabled()
  await back.click()
  await expect(main).toHaveAttribute('data-pane-active', 'true')
  await expect(main.locator('.ProseMirror')).toBeFocused()
  await expect(currentPdfPage(copy)).toHaveAttribute('data-page', '2')
  await tab.click()
  await expect(main.locator('.document-pdf-page[data-current]')).toHaveAttribute('data-page', '4')
})
