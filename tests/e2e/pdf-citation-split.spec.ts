import { randomUUID } from 'node:crypto'
import { mediaPath } from '../synthetic/paths'
import type { Page } from '@playwright/test'
import { pdfHref } from '../../src/shared/pdf-link'
import { currentPdfPage } from './pdf'
import { expect, test } from './studyFixture'
import { treeRow } from './tree'
import { openSourceAction, returnToSource } from './navigation'

async function openReferences(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  const targets = await page.evaluate(async file => {
    const api = window.desktop
    const notebook = await api.create('notebook', null, 'Leituras')
    const { src } = await api.importMedia(file)
    const ref = { src, name: 'Livro.pdf' }
    const original = await api.attachmentDocument(ref)
    const copy = await api.attachmentDocument(ref, { type: 'copy', name: 'Revisão.pdf', clean: true })
    const targets = []
    for (const [index, reading] of [original, copy].entries()) {
      const label = index ? 'Revisão' : 'Original'
      const page = index + 1
      const mark = crypto.randomUUID()
      await api.attachmentDocument({ src, name: reading.name, documentId: reading.id }, {
        type: 'editMarks', before: [], after: [
          { id: mark, page, label, kind: 'highlight', color: '#ffe596', boxes: [[.1, .23, .36, .12]] },
        ],
      })
      const card = '<figure data-notarium="document" data-height="340" data-document-id="' + reading.id +
        '"><a href="' + src + '">' + reading.name + '</a></figure>'
      const content = ['# Livro', '## Resumo', 'Notas', '## Texto', 'Antes\n\n'.repeat(25), card, 'Depois\n\n'.repeat(25)].join('\n\n')
      const note = await api.create('page', notebook.id, label, content)
      // ProseMirror counts two boundary positions per text block.
      const summary = 'Livro'.length + 2
      const text = summary + 'Resumo'.length + 2 + 'Notas'.length + 2
      await api.saveHeadingFolds(note.id, (await api.readPage(note.id)).revision, [0, summary, text])
      targets.push({ label, name: reading.name, origin: note.id, file: original.id, reading: reading.id, mark, page })
    }
    return targets
  }, mediaPath('duas-paginas.pdf'))
  const links = targets.map(target => {
    const href = pdfHref({ ...target, occurrence: randomUUID(), format: 'panel', color: 'none' })
    return '[' + target.label + '](' + href + ')'
  })
  await page.evaluate(async ({ links, first }) => {
    const api = window.desktop
    const markdown = ['Início\n\n'.repeat(35), '# Índice', ...links, '# Anexo', 'Fim\n\n'.repeat(35)].join('\n\n')
    const note = await api.create('page', null, 'Referências', markdown)
    await api.setPreferences({ pageZoom: 150, pdfExpand: false, lastPageId: note.id, openPageIds: [note.id, first] })
  }, { links, first: targets[0].origin })
  await page.reload()
  await page.getByRole('tab', { name: 'Referências', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Dividir aba', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Dividir à direita', exact: true }).click()
  const main = page.locator('article[data-pane="0"]')
  const side = page.locator('article[data-pane="1"]')
  await page.getByRole('tab', { name: 'Original', exact: true }).click()
  await expect(main.getByRole('button', { name: 'Expandir seção: Livro' })).toBeVisible()
  const citations = side.locator('a[data-library-link="pdf"]')
  await citations.first().evaluate(el => el.scrollIntoView({ block: 'center' }))
  const scroll = () => side.evaluate(el => el.scrollTop)
  const top = await scroll()
  expect(top).toBeGreaterThan(0)
  const notebook = treeRow(page, 'Leituras')
  await notebook.getByRole('button', { name: 'Recolher Leituras' }).click()
  await expect(notebook).toHaveAttribute('aria-expanded', 'false')
  return { targets, main, side, citations, scroll, top, notebook }
}

test('a divisão de referências preserva a rolagem ao abrir duas leituras em seções recolhidas a 150%', async ({ page }) => {
  const { targets, main, side, citations, scroll, top, notebook } = await openReferences(page)
  for (const target of targets) {
    const citation = citations.filter({ hasText: target.label })
    const tab = page.getByRole('tab', { name: target.label, exact: true })
    await citation.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    const card = main.locator('figure.pdf-card').filter({ hasText: target.name })
    const current = currentPdfPage(card)
    await expect(current).toHaveAttribute('data-page', String(target.page))
    await expect(current).toHaveAttribute('data-rendered', '')
    const pulse = current.locator('.pdf-highlight.pdf-pulse')
    await expect(pulse).toBeInViewport({ ratio: .98 })
    await expect.poll(() => pulse.evaluate(el => {
      const nav = el.closest('.document-preview')!.querySelector('.document-pdf-nav')!
      const header = el.closest('.paper-scroll')!.querySelector('.split-header')!
      return el.getBoundingClientRect().top >= Math.max(nav.getBoundingClientRect().bottom, header.getBoundingClientRect().bottom)
    })).toBe(true)
    await expect(page.getByRole('button', { name: /^Zoom da nota/ })).toHaveText('150%')
    for (const label of ['Recolher seção: Livro', 'Recolher seção: Texto', 'Expandir seção: Resumo'])
      await expect(main.getByRole('button', { name: label, exact: true })).toBeVisible()
    await expect(notebook).toHaveAttribute('aria-expanded', 'false')
    await expect(citation).toBeInViewport()
    expect(await scroll()).toBe(top)
    const reading = () => card.locator('.document-preview').evaluate(el => ({
      note: el.closest('.paper-scroll')!.scrollTop, reader: el.scrollTop,
    }))
    const position = await reading()
    expect(position.note).toBeGreaterThan(0)
    const origin = await openSourceAction(page)
    await expect(origin).toBeEnabled()
    await expect(origin).toContainText('Referências')
    await origin.click()
    await expect(side).toHaveAttribute('data-pane-active', 'true')
    await expect(side.getByRole('textbox', { name: 'Conteúdo da nota' })).toBeFocused()
    await expect(citation).toBeInViewport()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await expect(current.locator('.pdf-highlight')).toBeInViewport({ ratio: .98 })
    expect(await reading()).toEqual(position)
    await expect(notebook).toHaveAttribute('aria-expanded', 'false')
    expect(await scroll()).toBe(top)
  }
})

test('Quem cita revela a ocorrência na divisão de referências e mantém o PDF na aba', async ({ page }) => {
  const { main, side, citations, notebook } = await openReferences(page)
  await citations.last().click()
  const card = main.locator('figure.pdf-card')
  await expect(currentPdfPage(card)).toHaveAttribute('data-page', '2')
  await side.getByRole('button', { name: 'Recolher seção: Anexo' }).click()
  await side.getByRole('button', { name: 'Recolher seção: Índice' }).click()
  await expect(citations.last()).toBeHidden()
  await card.getByRole('button', { name: 'Opções do PDF' }).click()
  await card.locator('.pdf-card-menu').getByRole('button', { name: 'Quem cita' }).click()
  await card.locator('.pdf-citing .pdf-jump').click()
  await expect(side).toHaveAttribute('data-pane-active', 'true')
  await expect(citations.last()).toBeInViewport()
  await expect.poll(() => page.evaluate(() => getSelection()?.getRangeAt(0).toString())).toBe('Revisão')
  await expect(side.getByRole('button', { name: 'Expandir seção: Anexo' })).toBeVisible()
  await expect(currentPdfPage(card)).toHaveAttribute('data-page', '2')
  await expect(notebook).toHaveAttribute('aria-expanded', 'false')
})

test('fechar a divisão antes de voltar recupera a citação nas abas', async ({ page }) => {
  const { main, side, citations, notebook } = await openReferences(page)
  await citations.last().click()
  const origin = await openSourceAction(page)
  await expect(origin).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(origin).toBeHidden()
  await side.getByRole('button', { name: 'Fechar divisão', exact: true }).click()
  await expect(side).toHaveCount(0)
  await returnToSource(page)
  await expect(page.getByRole('tab', { name: 'Referências', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(main.locator('a[data-library-link="pdf"]').last()).toBeInViewport()
  await expect(main.locator('.ProseMirror')).toBeFocused()
  await expect(notebook).toHaveAttribute('aria-expanded', 'false')
})
