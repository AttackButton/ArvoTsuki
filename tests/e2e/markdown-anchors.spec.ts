import { readFile, writeFile } from 'node:fs/promises'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

// Space the headings far enough apart to prove that each jump reveals
// the requested section, including the last one.
const sections = [
  ['Editor e arquivos', '#editor-e-arquivos'],
  ['Cadernos e abas', '#cadernos-e-abas'],
  ['PDF e citações', '#pdf-e-citações'],
  ['Vídeos e animações', '#vídeos-e-animações'],
  ['Backup e recuperação', '#backup-e-recuperação'],
  ['Correções anteriores', '#correções-anteriores'],
]
const index = sections.map(([title, href]) => `[${title}](${href})`).join(' · ')
const paragraphs = Array.from({ length: 40 }, (_, i) => 'Parágrafo ' + i).join('\n\n')
const markdown = [index, paragraphs, ...sections.flatMap(([title]) => ['## ' + title, paragraphs])].join('\n\n')

async function follow(panel: Locator, title: string, action: 'click' | 'control' | 'menu', label = title) {
  const link = panel.locator('p').getByText(label, { exact: true })
  const heading = panel.locator('h2').filter({ hasText: title })
  await link.scrollIntoViewIfNeeded()
  await expect(heading).not.toBeInViewport()
  if (action === 'menu') {
    await link.click({ button: 'right' })
    await expect(heading).not.toBeInViewport()
    await panel.page().getByRole('menuitem', { name: 'Ir para a seção', exact: true }).click()
  } else {
    await link.click({ modifiers: action === 'control' ? ['Control'] : [] })
  }
  await expect(heading).toBeInViewport({ ratio: 0.95 })
  await expect(link).not.toBeInViewport()
  await heading.getByRole('button', { name: 'Voltar ao link de origem', exact: true }).click()
  await expect(link).toBeInViewport({ ratio: 0.95 })
}

async function openMarkdown(app: ElectronApplication, page: Page, file: string, text: string) {
  await writeFile(file, text)
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, file)
  const note = page.getByRole('textbox', { name: 'Conteúdo da nota', exact: true })
  await note.fill('Texto da nota')
  await note.press('End')
  await note.press('Enter')
  await note.press('Shift+F10')
  await page.getByRole('button', { name: 'Inserir arquivos…', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Inserir arquivos' })
  await picker.getByRole('radio', { name: 'Vincular ao original' }).check()
  await picker.getByRole('button', { name: 'Escolher arquivos…' }).click()
  const card = note.locator('figure.document-file')
  await card.getByRole('button', { name: /^Abrir Markdown na nota/ }).click()
  return card
}

test('as seis âncoras do Markdown levam ao título e de volta à origem no cartão, no Visual e na prévia', async ({ app, page }, info) => {
  const file = info.outputPath('sumário.md')
  const card = await openMarkdown(app, page, file, markdown)
  const panel = card.locator('.document-preview')
  await panel.locator('p').getByText('Editor e arquivos', { exact: true }).click()
  await expect(panel.locator('[data-markdown-visual]')).toBeFocused()
  await expect(panel.locator('h2').filter({ hasText: 'Editor e arquivos' })).not.toBeInViewport()
  for (const [title] of sections) await follow(panel, title, 'control')
  await follow(panel, 'PDF e citações', 'menu')

  await card.getByRole('button', { name: /^Opções do Markdown/ }).click()
  await card.getByRole('menuitem', { name: 'Bloquear edição' }).click()
  await follow(panel, 'Vídeos e animações', 'click')
  await follow(panel, 'Correções anteriores', 'menu')
  await expect(panel.locator('.markdown-sync')).toBeVisible()

  await card.getByRole('button', { name: /^Editar ·/ }).click()
  const dialog = page.getByRole('dialog', { name: /^Editar Markdown/ })
  const preview = dialog.getByRole('region', { name: 'Prévia do Markdown' })
  await follow(preview, 'Backup e recuperação', 'click')
  await follow(preview, 'Vídeos e animações', 'menu')
  await dialog.getByRole('button', { name: 'Visual', exact: true }).click()
  await follow(dialog.locator('.md-visual'), 'PDF e citações', 'control')
  await follow(dialog.locator('.md-visual'), 'Correções anteriores', 'menu')
  await dialog.getByRole('button', { name: 'Lado a lado' }).click()
  await expect(dialog.getByRole('textbox', { name: 'Código-fonte Markdown' })).toHaveValue(markdown)
  await expect(dialog.getByRole('button', { name: 'Salvar', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await readFile(file, 'utf8')).toBe(markdown)
})

test('dois links para o mesmo título retornam ao parágrafo de onde partiu cada visita', async ({ app, page }, info) => {
  const file = info.outputPath('duas-origens.md')
  const text = [
    '[Revisão](#revisão)', paragraphs,
    'Para continuar, [consulte a revisão](#revisão).', paragraphs,
    '## Revisão', paragraphs,
  ].join('\n\n')
  const card = await openMarkdown(app, page, file, text)
  const panel = card.locator('.document-preview')
  await follow(panel, 'Revisão', 'control')
  await follow(panel, 'Revisão', 'menu', 'consulte a revisão')
  await expect(panel.locator('p').getByText('Revisão', { exact: true })).not.toBeInViewport()
  expect(await readFile(file, 'utf8')).toBe(text)
})

test('Ctrl+clique e retorno preservam o cursor e o histórico, e o cartão avisa se falta o título', async ({ app, page }, info) => {
  const file = info.outputPath('guia.md')
  const text = ['Editar aqui', '[**Ler**](#a%C3%A7%C3%A3o) [Inexistente](#removido)', paragraphs, '## Ação', paragraphs].join('\n\n')
  const panel = (await openMarkdown(app, page, file, text)).locator('.document-preview')
  const visual = panel.locator('[data-markdown-visual]')
  await visual.press('Control+Home')
  await page.keyboard.insertText('Nota. ')
  const caret = () => visual.evaluate(el => {
    const selection = getSelection()!
    return [el.querySelector('p')!.contains(selection.anchorNode), selection.anchorOffset, selection.isCollapsed]
  })
  await expect.poll(caret).toEqual([true, 6, true])
  await follow(panel, 'Ação', 'control', 'Ler')
  expect(await caret()).toEqual([true, 6, true])
  await page.keyboard.press('Control+z')
  await expect(visual.locator('p').first()).toHaveText('Editar aqui')
  await panel.getByText('Inexistente', { exact: true }).click({ modifiers: ['Control'] })
  const missing = page.getByRole('menuitem', { name: 'Seção não encontrada' })
  await expect(missing).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(missing).toBeHidden()
  await expect(panel.locator('.markdown-sync')).toBeVisible()
  expect(await readFile(file, 'utf8')).toBe(text)
})

async function copySection(app: ElectronApplication, heading: Locator, expected: string) {
  await app.evaluate(({ clipboard }) => clipboard.writeText('Antes de copiar'))
  await heading.click({ button: 'right' })
  await heading.page().getByRole('menuitem', { name: 'Copiar link da seção', exact: true }).click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(expected)
}

test('copiar o link de um título no cartão e colar com Ctrl+V permite navegar, desfazer, refazer e reabrir', async ({ app, page }, info) => {
  const file = info.outputPath('copiar-seção.md')
  const text = ['Índice', paragraphs, '## PDF e citações', paragraphs].join('\n\n')
  const copied = '[PDF e citações](#pdf-e-citações)'
  const card = await openMarkdown(app, page, file, text)
  const panel = card.locator('.document-preview')
  const visual = panel.locator('[data-markdown-visual]')
  const heading = visual.locator('h2')
  const back = heading.getByRole('button', { name: 'Voltar ao link de origem' })
  await expect(heading).toHaveText('PDF e citações')
  await expect(back).toHaveCount(0)
  await copySection(app, heading, copied)
  await visual.press('Control+Home')
  await page.keyboard.press('Shift+End')
  const link = visual.locator('p .markdown-link')
  await page.keyboard.press('Control+Shift+v')
  await expect(visual.locator('p').first()).toHaveText(copied)
  await expect(link).toHaveCount(0)
  await visual.press('Control+z')
  await expect(visual.locator('p').first()).toHaveText('Índice')
  await visual.press('Control+Home')
  await page.keyboard.press('Shift+End')
  await page.keyboard.press('Control+v')
  await expect(link).toHaveText('PDF e citações')
  await follow(panel, 'PDF e citações', 'control')
  await visual.press('Control+z')
  await expect(visual.locator('p').first()).toHaveText('Índice')
  await expect(link).toHaveCount(0)
  await expect(back).toHaveCount(0)
  await visual.press('Control+y')
  await expect(link).toHaveAttribute('title', '#pdf-e-citações')
  await expect(back).toHaveCount(1)
  await visual.press('Control+s')
  const saved = text.replace('Índice', copied)
  await expect.poll(() => readFile(file, 'utf8')).toBe(saved)
  await card.getByRole('button', { name: /^Recolher documento/ }).click()
  await expect(panel).toBeHidden()
  await card.getByRole('button', { name: /^Abrir Markdown na nota/ }).click()
  await card.getByRole('button', { name: /^Opções do Markdown/ }).click()
  await card.getByRole('menuitem', { name: 'Bloquear edição' }).click()
  await expect(visual).toHaveAttribute('aria-readonly', 'true')
  await follow(panel, 'PDF e citações', 'click')
  await copySection(app, heading, copied)
  await expect(panel.locator('.markdown-sync')).toBeVisible()
  expect(await readFile(file, 'utf8')).toBe(saved)
})

test('Visual e prévia distinguem títulos repetidos e o link colado no código leva ao segundo', async ({ app, page }, info) => {
  const file = info.outputPath('títulos-repetidos.md')
  const text = ['Índice', paragraphs, '## Revisão', paragraphs, '## Revisão', paragraphs].join('\n\n')
  const card = await openMarkdown(app, page, file, text)
  await card.getByRole('button', { name: /^Editar ·/ }).click()
  const dialog = page.getByRole('dialog', { name: /^Editar Markdown/ })
  await dialog.getByRole('button', { name: 'Visual', exact: true }).click()
  const headings = dialog.locator('.md-visual h2')
  await copySection(app, headings.first(), '[Revisão](#revisão)')
  const copied = '[Revisão](#revisão-1)'
  await copySection(app, headings.last(), copied)
  await dialog.getByRole('button', { name: 'Lado a lado' }).click()
  const preview = dialog.getByRole('region', { name: 'Prévia do Markdown' })
  const repeated = preview.locator('h2')
  await copySection(app, repeated.last(), copied)
  const source = dialog.getByRole('textbox', { name: 'Código-fonte Markdown' })
  await expect(source).toHaveValue(text)
  await source.press('Control+Home')
  await page.keyboard.press('Shift+End')
  await page.keyboard.press('Control+v')
  const saved = text.replace('Índice', copied)
  await expect(source).toHaveValue(saved)
  const link = preview.locator('p').getByText('Revisão', { exact: true })
  await link.click()
  await expect(repeated.last()).toBeInViewport({ ratio: 0.95 })
  await expect(repeated.first()).not.toBeInViewport()
  await expect(repeated.first().getByRole('button')).toHaveCount(0)
  await repeated.last().getByRole('button', { name: 'Voltar ao link de origem' }).click()
  await expect(link).toBeInViewport({ ratio: 0.95 })
  await source.press('Control+s')
  await expect.poll(() => readFile(file, 'utf8')).toBe(saved)
  await expect(dialog.getByRole('status')).toHaveText('Salvo')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('Ctrl muda o cursor dos links do Markdown mesmo com foco na nota e ponteiro parado', async ({ app, page }, info) => {
  const file = info.outputPath('cursor.md')
  const text = '[**Seção**](#revisão) · [Site](https://example.org/) · [Outro arquivo](outro.md)\n\n## Revisão'
  const card = await openMarkdown(app, page, file, text)
  const note = page.getByRole('textbox', { name: 'Conteúdo da nota', exact: true })
  const paragraph = note.locator(':scope > :first-child')

  async function checkCursor(visual: Locator, outside: Locator, focused: Locator) {
    const local = visual.getByText('Seção', { exact: true })
    const web = visual.getByText('Site', { exact: true })
    const relative = visual.getByText('Outro arquivo', { exact: true })
    await local.hover()
    await expect(focused).toBeFocused()
    await expect(local).toHaveCSS('cursor', 'text')
    await page.keyboard.down('Control')
    await expect(local).toHaveCSS('cursor', 'pointer')
    await page.keyboard.down('Shift')
    await expect(local).toHaveCSS('cursor', 'text')
    await page.keyboard.up('Shift')
    await expect(local).toHaveCSS('cursor', 'pointer')
    await page.keyboard.up('Control')
    await expect(local).toHaveCSS('cursor', 'text')

    await outside.hover()
    await page.keyboard.down('Control')
    await web.hover()
    await expect(web).toHaveCSS('cursor', 'pointer')
    await relative.hover()
    await expect(relative).toHaveCSS('cursor', 'text')
    await local.hover()
    await expect(local).toHaveCSS('cursor', 'pointer')
    await expect(focused).toBeFocused()
    // Simulate changing windows before Chromium receives the key release.
    await page.evaluate(() => window.dispatchEvent(new FocusEvent('blur')))
    await expect(local).toHaveCSS('cursor', 'text')
    await page.keyboard.up('Control')
  }

  await paragraph.click()
  const inline = card.locator('[data-markdown-visual]')
  await checkCursor(inline, paragraph, note)
  await card.getByRole('button', { name: /^Opções do Markdown/ }).click()
  await card.getByRole('menuitem', { name: 'Bloquear edição' }).click()
  await expect(inline.getByText('Seção', { exact: true })).toHaveCSS('cursor', 'pointer')
  await card.getByRole('button', { name: /^Editar ·/ }).click()
  const dialog = page.getByRole('dialog', { name: /^Editar Markdown/ })
  const preview = dialog.getByRole('region', { name: 'Prévia do Markdown' })
  await expect(preview.getByText('Seção', { exact: true })).toHaveCSS('cursor', 'pointer')
  const mode = dialog.getByRole('button', { name: 'Visual', exact: true })
  await mode.click()
  const visual = dialog.locator('.md-visual [data-markdown-visual]')
  await checkCursor(visual, mode, visual)
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(await readFile(file, 'utf8')).toBe(text)
})
