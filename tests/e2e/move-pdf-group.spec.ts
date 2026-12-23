import { mediaPath } from '../synthetic/paths'
import type { Locator, Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'
import { currentPdfPage } from './pdf'

const body = (page: Page, pane: number) =>
  page.locator('article[data-pane="' + pane + '"]').getByRole('textbox', { name: 'Conteúdo da nota' })
const cards = (editor: Locator) => editor.locator('figure.pdf-card')
const selected = (editor: Locator) => editor.locator('figure.pdf-card:is(.media-range-selected,.ProseMirror-selectednode)')
const original = ['Topo', 'Antes', 'Aula.pdf', 'Revisão.pdf', 'Depois', 'Fim']
const moved = ['Topo', 'Aula.pdf', 'Revisão.pdf', 'Antes', 'Depois', 'Fim']

async function prepare(page: Page, split: boolean) {
  await page.setViewportSize({ width: 1920, height: 1080 })
  const state = await page.evaluate(async file => {
    const api = window.desktop
    const { src } = await api.importMedia(file)
    const ref = { src, name: 'Aula.pdf' }
    const copy = await api.attachmentDocument(ref, { type: 'copy', name: 'Revisão.pdf', clean: true })
    const first = '<figure data-notarium="document" data-height="260"><a href="' + src + '">Aula.pdf</a></figure>'
    const second = '<figure data-notarium="document" data-height="260" data-document-id="' + copy.id +
      '"><a href="' + src + '">Revisão.pdf</a></figure>'
    const markdown = ['Topo', 'Antes', first, second, 'Depois', 'Fim'].join('\n\n')
    const { id } = await api.create('page', null, 'Leituras', markdown)
    await api.setPreferences({ lastPageId: id, openPageIds: [id], pdfExpand: false, pdfResume: true })
    return { id, src, copyId: copy.id }
  }, mediaPath('duas-paginas.pdf'))
  await page.reload()
  if (split) {
    await page.getByRole('tab', { name: 'Leituras', exact: true }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Dividir aba', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Dividir à direita', exact: true }).click()
  }
  const editor = body(page, split ? 1 : 0)
  await openReaders(editor)
  await cards(editor).first().getByRole('button', { name: 'Próxima página' }).click()
  return { ...state, editor }
}

async function openReaders(editor: Locator) {
  const pdfs = cards(editor)
  await expect(pdfs.locator('figcaption strong')).toHaveText(['Aula.pdf', 'Revisão.pdf'])
  for (const card of [pdfs.first(), pdfs.last()]) {
    await card.getByRole('button', { name: /^(Abrir PDF na nota|Retomar · página)/ }).click()
    await expect(currentPdfPage(card)).toHaveAttribute('data-rendered', '')
  }
}

async function expectOrder(editor: Locator, expected: string[]) {
  // Indenting a PDF wraps it in a list item with an empty paragraph.
  await expect(editor.locator(':scope > p, figure.pdf-card figcaption strong')).toHaveText(expected)
}

async function expectPages(editor: Locator) {
  for (const [index, number] of ['2', '1'].entries()) {
    const current = currentPdfPage(cards(editor).nth(index))
    await expect(current).toHaveAttribute('data-page', number)
    await expect(current).toHaveAttribute('data-rendered', '')
  }
}

async function selectGroup(editor: Locator, modifier: 'Control' | 'Shift') {
  const titles = cards(editor).locator('figcaption strong')
  await titles.first().click({ modifiers: ['Control'] })
  await titles.last().click({ modifiers: [modifier] })
  await expect(selected(editor)).toHaveCount(2)
}

async function dragGroup(page: Page, editor: Locator, modifier: 'Control' | 'Shift') {
  await selectGroup(editor, modifier)
  await cards(editor).first().locator('figcaption strong').hover()
  const handle = page.locator('.note-move-handle:visible')
  await expect(handle).toHaveAccessibleName('Mover seleção')
  await handle.hover()
  const box = (await handle.boundingBox())!
  // Move the group's leading edge over exactly one paragraph, independently of PDF height.
  const first = (await cards(editor).first().boundingBox())!
  const before = (await editor.getByText('Antes', { exact: true }).boundingBox())!
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + before.y - first.y, { steps: 6 })
  await expect(page.locator('.note-move-badge:visible')).toHaveText('2 linhas · ↑ 1')
  await expectOrder(editor, original)
  await page.mouse.up()
  await expect(page.locator('.note-move-guide:visible')).toHaveCount(0)
}

test('Tab, Shift+Tab e Alt+setas preservam as duas leituras escolhidas com Ctrl', async ({ page }) => {
  const { editor } = await prepare(page, false)
  await expectPages(editor)
  await selectGroup(editor, 'Control')
  const offsets = () => cards(editor).evaluateAll(items => items.map(item => Math.round(item.getBoundingClientRect().left)))
  const before = await offsets()
  await page.keyboard.press('Tab')
  await expect.poll(async () => (await offsets()).map((x, i) => x > before[i])).toEqual([true, true])
  await expect(selected(editor)).toHaveCount(2)
  await page.keyboard.press('Shift+Tab')
  await expect.poll(offsets).toEqual(before)
  await page.keyboard.press('Alt+ArrowUp')
  await expectOrder(editor, moved)
  await expect(selected(editor)).toHaveCount(2)
  await page.keyboard.press('Alt+ArrowDown')
  await expectOrder(editor, original)
  await expect(selected(editor)).toHaveCount(2)
  await expectPages(editor)
})

for (const split of [false, true]) {
  for (const modifier of ['Control', 'Shift'] as const) {
    test(`Mover seleção com ${modifier} em ${split ? 'divisão' : 'nota'} mantém o PDF e a cópia juntos ao desfazer, refazer e reiniciar`, async ({ page, app, dataDir }) => {
      const { editor, id, src, copyId } = await prepare(page, split)
      const check = async (order: string[], grouped = true) => {
        await expectOrder(editor, order)
        await expectPages(editor)
        if (grouped) {
          await expect(selected(editor)).toHaveCount(2)
          await expect(page.locator('.selection-count')).toHaveText('2 documentos selecionados')
        }
        if (split) {
          await expectOrder(body(page, 0), order)
          await expect(selected(body(page, 0))).toHaveCount(0)
        }
      }
      await check(original, false)
      await dragGroup(page, editor, modifier)
      await check(moved)
      await page.keyboard.press('Control+z')
      await check(original)
      await page.keyboard.press('Control+y')
      await check(moved)
      if (modifier === 'Control') await page.keyboard.press('Escape')
      else await editor.getByText('Fim', { exact: true }).click()
      await expect(selected(editor)).toHaveCount(0)
      await expect(page.locator('.selection-count')).toBeHidden()
      await editor.press('Control+s')
      await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
        .toMatch(/Aula\.pdf.*Revisão\.pdf.*Antes/s)
      await closeTestApp(app)
      const restarted = await launch(dataDir)
      try {
        const win = await restarted.firstWindow()
        await expectOrder(body(win, 0), moved)
        await expect(selected(body(win, 0))).toHaveCount(0)
        const saved = await win.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
        expect(saved.match(/<figure /g)).toHaveLength(2)
        expect(saved).toContain('data-document-id="' + copyId + '"')
        expect(saved.split(src)).toHaveLength(3)
        await openReaders(body(win, 0))
        await expectPages(body(win, 0))
      } finally {
        await closeTestApp(restarted)
      }
    })
  }
}
