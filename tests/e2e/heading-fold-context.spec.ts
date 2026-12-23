import type { Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const note = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const line = (page: Page, text: string) => note(page).getByText(text, { exact: true })
const arrow = (page: Page, text: string) => line(page, text).locator('.heading-fold-toggle')

async function openNote(page: Page, blocks: string[]) {
  const saved = await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const revision = await api.savePage(id, markdown, (await api.readPage(id)).revision)
    return { id, revision, markdown }
  }, blocks.join('\n\n'))
  await page.reload()
  await expect(note(page)).toBeEditable()
  const menu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  const expand = menu.getByRole('button', { name: 'Expandir subtítulos', exact: true })
  const collapse = menu.getByRole('button', { name: 'Recolher subtítulos', exact: true })
  async function context(text: string) {
    await line(page, text).click({ button: 'right' })
    await expect(menu).toBeVisible()
  }
  return { saved, menu, context, expand, collapse }
}

test('o menu do título controla todos os níveis da seção e respeita o próximo título de mesmo nível', async ({ page }) => {
  const { menu, context, expand, collapse } = await openNote(page, [
    '# Plano', 'Introdução', '1. ## Etapas', 'Primeiro passo', '#### Prazo', 'Amanhã',
    '- ## Revisão', 'Aprovar', '- # Outro plano', '## Anexo', 'Detalhe',
  ])
  for (const text of ['Introdução', 'Prazo']) {
    await context(text)
    await expect(expand).toHaveCount(0)
    await expect(collapse).toHaveCount(0)
    await page.keyboard.press('Escape')
  }
  await context('Plano')
  await expect(menu.getByRole('heading', { name: 'Título 1', exact: true })).toBeVisible()
  await expect(menu.getByRole('button').nth(0)).toHaveAccessibleName('Expandir subtítulos')
  await expect(menu.getByRole('button').nth(1)).toHaveAccessibleName('Recolher subtítulos')
  await expect(expand).toBeDisabled()
  await expect(collapse).toBeFocused()
  await page.keyboard.press('Escape')

  await arrow(page, 'Revisão').click()
  await context('Plano')
  await expect(expand).toBeEnabled()
  await expect(collapse).toBeEnabled()
  await expect(expand).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(collapse).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(menu).toBeHidden()
  await expect(line(page, 'Introdução')).toBeVisible()
  await expect(line(page, 'Primeiro passo')).toBeHidden()
  await expect(line(page, 'Aprovar')).toBeHidden()
  await expect(line(page, 'Detalhe')).toBeVisible()
  await context('Plano')
  await expect(collapse).toBeDisabled()
  await expect(expand).toBeEnabled()
  await page.keyboard.press('Escape')

  await arrow(page, 'Etapas').click()
  await expect(arrow(page, 'Prazo')).toHaveAttribute('aria-expanded', 'false')
  await arrow(page, 'Anexo').click()
  await context('Plano')
  await expand.click()
  await expect(line(page, 'Amanhã')).toBeVisible()
  await expect(line(page, 'Aprovar')).toBeVisible()
  await expect(line(page, 'Detalhe')).toBeHidden()
})

test('em leitura, os comandos abrem o pai fechado e o estado dos subtítulos persiste sem editar a nota', async ({ page, app, dataDir }) => {
  const { saved, context, expand, collapse } = await openNote(page, [
    '1. ## Projeto', 'Resumo', '### Entrega', 'Arquivo', '## Fim', 'Conclusão',
  ])
  await page.getByRole('button', { name: 'Modo somente leitura', exact: true }).click()
  await expect(note(page)).toHaveAttribute('aria-readonly', 'true')
  await arrow(page, 'Projeto').click()
  await expect(line(page, 'Entrega')).toBeHidden()
  await context('Projeto')
  await expand.click()
  await expect(line(page, 'Arquivo')).toBeVisible()
  await arrow(page, 'Projeto').click()
  await context('Projeto')
  await collapse.click()
  await expect(line(page, 'Resumo')).toBeVisible()
  await expect(line(page, 'Entrega')).toBeVisible()
  await expect(line(page, 'Arquivo')).toBeHidden()
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const next = await reopened.firstWindow()
    await expect(note(next)).toHaveAttribute('aria-readonly', 'true')
    await expect(arrow(next, 'Projeto')).toHaveAttribute('aria-expanded', 'true')
    await expect(arrow(next, 'Entrega')).toHaveAttribute('aria-expanded', 'false')
    await expect(line(next, 'Arquivo')).toBeHidden()
    await expect(line(next, 'Conclusão')).toBeVisible()
    expect(await next.evaluate(id => window.desktop.readPage(id), saved.id))
      .toMatchObject({ markdown: saved.markdown, revision: saved.revision })
  } finally { await closeTestApp(reopened) }
})
