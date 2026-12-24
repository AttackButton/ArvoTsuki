import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Editor } from '@tiptap/core'
import type { Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const paragraphs = (page: Page) => editor(page).locator('p:visible')
const group = 'c1a2cd97-2d7a-408b-9f0c-33d7b40f0451'
const legacy = (text: string) => '<p data-fold-group="' + group + '">' + text + '</p>'

async function seed(page: Page, markdown: string) {
  const saved = await page.evaluate(async text => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const revision = await api.savePage(id, text, (await api.readPage(id)).revision)
    return { id, revision }
  }, markdown)
  await page.reload()
  await expect(editor(page)).toBeEditable()
  return saved
}

test('Editar e o menu de contexto não oferecem recolhimento para uma seleção de parágrafos', async ({ page }) => {
  await seed(page, 'Antes\n\nIntrodução\n\n**Detalhe** importante\n\nConclusão\n\nDepois')
  const body = editor(page)
  await body.getByText('Conclusão', { exact: true }).click()
  await body.locator('p').evaluateAll(async rows => {
    const first = rows[1].firstChild!
    const last = rows[3].firstChild!
    getSelection()!.setBaseAndExtent(last, last.textContent!.length, first, 0)
    await new Promise(requestAnimationFrame)
  })
  await body.locator('strong').click({ button: 'right' })
  const context = page.getByRole('group', { name: 'Opções da nota', exact: true })
  await expect(context).toBeVisible()
  await expect(context.getByRole('button', { name: 'Tornar trecho recolhível' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Editar', exact: true }).click()
  const menu = page.getByRole('group', { name: 'Editar', exact: true })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('button', { name: 'Tornar trecho recolhível' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(paragraphs(page)).toHaveText(['Antes', 'Introdução', 'Detalhe importante', 'Conclusão', 'Depois'])
})

test('uma biblioteca antiga revela trechos e listas fechados e restaura só o título ao reiniciar', async ({ page, app, dataDir }) => {
  const markdown = [legacy('Plano'), legacy('Detalhe'), '- Tema\n  - Subitem', '## Revisão', 'Prazo'].join('\n\n')
  const { id, revision } = await seed(page, markdown)
  // Former versions stored the position of the first paragraph, the list item and the heading together.
  const positions = await editor(page).evaluate(el => {
    const { doc } = (el as HTMLElement & { editor: Editor }).editor.state
    const result: number[] = []
    doc.descendants((node, pos) => {
      if ((node.type.name === 'paragraph' && node.textContent === 'Plano') ||
          (node.type.name === 'listItem' && node.firstChild?.textContent === 'Tema') ||
          node.type.name === 'heading') result.push(pos)
    })
    return result
  })
  expect(positions).toHaveLength(3)
  await page.evaluate(({ id, revision, positions }) => window.desktop.saveHeadingFolds(id, revision, positions),
    { id, revision, positions })
  await closeTestApp(app)
  await writeFile(join(dataDir, 'fold-controls.json'), JSON.stringify({ showListFoldControls: true, foldControlsOnHover: false }))
  const reopened = await launch(dataDir)
  try {
    const next = await reopened.firstWindow()
    const body = editor(next)
    await expect(paragraphs(next)).toHaveText(['Plano', 'Detalhe', 'Tema', 'Subitem'])
    await expect(body.locator('.list-fold-toggle, .paragraph-fold-toggle')).toHaveCount(0)
    await expect(body.getByText('Prazo', { exact: true })).toBeHidden()
    await body.getByRole('button', { name: 'Expandir seção: Revisão' }).click()
    await expect(body.getByText('Prazo', { exact: true })).toBeVisible()
    await body.getByText('Plano', { exact: true }).click({ button: 'right' })
    const menu = next.getByRole('group', { name: 'Opções da nota', exact: true })
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('button', { name: 'Remover recolhimento do trecho' })).toHaveCount(0)
    await next.keyboard.press('Escape')
    expect(await next.evaluate(id => window.desktop.readPage(id), id)).toMatchObject({ markdown, revision })
  } finally { await closeTestApp(reopened) }
})

test('editar, desfazer e reabrir parágrafos de um trecho antigo preserva o texto e o formato', async ({ page, app, dataDir }) => {
  const { id } = await seed(page, ['Antes', legacy('Plano'), legacy('Primeiro ponto'), legacy('Último ponto'), 'Depois'].join('\n\n'))
  const body = editor(page)
  await body.getByText('Primeiro ponto', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' revisado')
  await expect(body.getByText('Primeiro ponto revisado', { exact: true })).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(body.getByText('Primeiro ponto', { exact: true })).toBeVisible()
  await page.keyboard.press('Control+y')
  await expect(body.getByText('Primeiro ponto revisado', { exact: true })).toBeVisible()
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const next = await reopened.firstWindow()
    await expect(paragraphs(next)).toHaveText(['Antes', 'Plano', 'Primeiro ponto revisado', 'Último ponto', 'Depois'])
    await expect(editor(next).locator('.paragraph-fold-toggle')).toHaveCount(0)
    const { markdown } = await next.evaluate(id => window.desktop.readPage(id), id)
    expect(markdown).toContain(legacy('Primeiro ponto revisado'))
  } finally { await closeTestApp(reopened) }
})

test('Ctrl+F revela os parágrafos antigos da seção e mantém o título vizinho fechado', async ({ page }) => {
  await seed(page, ['# Guia', legacy('Leitura'), legacy('Uma expressão rara'), '# Exercícios', 'Gabarito'].join('\n\n'))
  const body = editor(page)
  for (const name of ['Exercícios', 'Guia'])
    await body.getByRole('button', { name: 'Recolher seção: ' + name, exact: true }).click()
  await expect(paragraphs(page)).toHaveCount(0)
  await body.press('Control+f')
  const query = page.getByRole('search').getByRole('textbox', { name: 'Pesquisar', exact: true })
  await query.fill('rara')
  await expect(body.locator('.search-hit-current')).toBeVisible()
  await expect(body.getByRole('button', { name: 'Recolher seção: Guia', exact: true })).toBeVisible()
  await expect(body.getByRole('button', { name: 'Expandir seção: Exercícios', exact: true })).toBeVisible()
  await expect(paragraphs(page)).toHaveText(['Leitura', 'Uma expressão rara'])
  await query.press('Escape')
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('rara')
})

test('Enter e Ctrl+End permitem escrever até o fim de um trecho antigo sem esconder texto', async ({ page }) => {
  await seed(page, [legacy('Plano'), legacy('Detalhe'), legacy('Fim')].join('\n\n'))
  const body = editor(page)
  await body.getByText('Detalhe', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Novo')
  await body.press('Control+End')
  await page.keyboard.type(' da nota')
  await body.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(paragraphs(page)).toHaveText(['Plano', 'Detalhe', 'Novo', 'Fim da nota'])
  await expect(body.locator('.paragraph-fold-toggle')).toHaveCount(0)
})
