import type { Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const note = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const trigger = (page: Page) => page.getByRole('toolbar').getByRole('button', { name: 'Recolher ou expandir títulos', exact: true })
const panel = (page: Page) => page.getByRole('group', { name: 'Títulos da nota', exact: true })
const action = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true })

async function openNote(page: Page, markdown: string) {
  const saved = await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    await api.setPreferences({ showHeadingFoldControls: true, showListFoldControls: true })
    return { id, revision: (await api.readPage(id)).revision }
  }, markdown)
  await page.reload()
  await expect(trigger(page)).toBeEnabled()
  return saved
}

test('o nível exato muda dentro do H1 recolhido, mantém o botão no lugar e persiste ao reabrir', async ({ page, app, dataDir }) => {
  const markdown = '# Plano\n\nIntrodução\n\n## Etapas\n\nPrimeiro passo\n\n###### Anexo\n\nDetalhe\n\n' +
    '### Sem corpo\n\n1. ## Revisão\n   - Item revisado\n\n# Fim'
  const { id, revision } = await openNote(page, markdown)
  const editor = note(page)
  await editor.getByRole('button', { name: 'Recolher seção: Revisão' }).click()
  await trigger(page).click()
  await expect(panel(page).getByRole('button', { name: /H[345]$/ })).toHaveCount(0)
  await expect(action(page, 'Recolher H2')).toHaveAccessibleDescription('Recolhidos 1 / 2')
  await action(page, 'Recolher H1').click()
  await expect(editor.locator('h2:visible')).toHaveCount(0)
  await expect(editor.getByText('Fim', { exact: true })).toBeVisible()

  // H2 starts mixed. A second click at the very same coordinates opens
  // both H2 sections internally, leaving their parent closed.
  const collapse = action(page, 'Recolher H2')
  await collapse.hover()
  const rect = (await collapse.boundingBox())!
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2)
  const expand = action(page, 'Expandir H2')
  await expect(expand).toBeVisible()
  expect(await expand.boundingBox()).toEqual(rect)
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await expect(collapse).toBeVisible()
  await expect(editor.locator('h2:visible')).toHaveCount(0)
  await action(page, 'Recolher H6').click()
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).headingFolds, id)).toHaveLength(2)

  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const next = await reopened.firstWindow()
    const body = note(next)
    await expect(body.getByRole('button', { name: 'Expandir seção: Plano' })).toBeVisible()
    await trigger(next).click()
    await action(next, 'Expandir H1').click()
    await expect(body.locator('h2:visible')).toHaveText(['Etapas', 'Revisão'])
    await expect(body.locator('ol > li')).toHaveAttribute('data-list-marker', '1.')
    await expect(body.getByText('Primeiro passo')).toBeVisible()
    await expect(body.getByText('Item revisado')).toBeVisible()
    await expect(body.getByText('Anexo')).toBeVisible()
    await expect(body.getByText('Detalhe')).toBeHidden()
    await action(next, 'Expandir H6').click()
    await expect(body.getByText('Detalhe')).toBeVisible()
    expect(await next.evaluate(id => window.desktop.readPage(id), id)).toMatchObject({ markdown, revision })
  } finally { await closeTestApp(reopened) }
})

test('os comandos globais funcionam pelo teclado em leitura e preservam listas e trechos recolhidos', async ({ page }) => {
  const group = '0edba6a3-d4bf-499e-8791-000000000009'
  const markdown = ['# Guia', '## Material', 'Texto comum', '- Lista\n  - Filho',
    '<p data-fold-group="' + group + '">Resumo</p>', '<p data-fold-group="' + group + '">Extra</p>'].join('\n\n')
  const { id, revision } = await openNote(page, markdown)
  const editor = note(page)
  await editor.locator('.list-fold-toggle').click()
  await editor.locator('.paragraph-fold-toggle').click()
  await page.getByRole('button', { name: 'Modo somente leitura', exact: true }).click()
  await expect(editor).toHaveAttribute('aria-readonly', 'true')
  await trigger(page).press('Enter')
  await expect(action(page, 'Recolher todos')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(action(page, 'Expandir todos')).toBeFocused()
  await expect(editor.getByText('Material')).toBeHidden()
  await expect(action(page, 'Expandir H2')).toBeEnabled()
  await page.keyboard.press('ArrowDown')
  await expect(action(page, 'Expandir H1')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(editor.getByText('Material')).toBeVisible()
  await expect(editor.getByText('Texto comum')).toBeHidden()
  await action(page, 'Expandir todos').press('Space')
  await expect(editor.getByText('Texto comum')).toBeVisible()
  await expect(editor.locator('.list-fold-toggle')).toHaveAttribute('aria-expanded', 'false')
  await expect(editor.locator('.paragraph-fold-toggle')).toHaveAttribute('aria-expanded', 'false')
  await expect(editor.getByText('Filho')).toBeHidden()
  await expect(editor.getByText('Extra')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(panel(page)).toBeHidden()
  await expect(trigger(page)).toBeFocused()
  await expect(editor).toHaveAttribute('aria-readonly', 'true')
  expect(await page.evaluate(id => window.desktop.readPage(id), id)).toMatchObject({ markdown, revision })
})

test('a ferramenta acompanha a criação e o desfazer da primeira seção com conteúdo', async ({ page }) => {
  await openNote(page, '# Início\n\nCorpo')
  const editor = note(page)
  await editor.getByText('Corpo').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  await expect(trigger(page)).toBeDisabled()
  await page.keyboard.press('Control+z')
  await expect(trigger(page)).toBeEnabled()
  await trigger(page).click()
  await expect(action(page, 'Recolher H1')).toHaveAccessibleDescription('Recolhidos 0 / 1')
})

test('recolher todos depois de usar a seta no fim de uma nota longa mantém o título pai na tela', async ({ page }) => {
  await openNote(page, '# Início\n\n' + 'Introdução\n\n'.repeat(60) + '## Último\n\n' + 'Final\n\n'.repeat(60))
  const last = note(page).getByText('Último', { exact: true })
  await last.evaluate(title => title.scrollIntoView({ block: 'center' }))
  await last.locator('.heading-fold-toggle').click()
  await expect(last).toBeInViewport()
  await trigger(page).click()
  await action(page, 'Recolher todos').click()
  await expect(last).toBeHidden()
  await expect(note(page).getByText('Início', { exact: true })).toBeInViewport()
})

test('a barra acompanha os níveis da aba ativa sem modificar a outra nota', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const first = await api.create('page', null, 'Caderno de campo', '# Campo\n\nColeta')
    const second = await api.create('page', null, 'Laboratório', '### Ensaio\n\nAnálise')
    await api.setPreferences({ openPageIds: [first.id, second.id], lastPageId: first.id })
  })
  await page.reload()
  await trigger(page).click()
  await action(page, 'Recolher todos').click()
  await expect(action(page, 'Expandir H1')).toBeEnabled()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Laboratório', exact: true }).click()
  await expect(note(page).getByText('Análise')).toBeVisible()
  await trigger(page).click()
  await expect(action(page, 'Recolher H3')).toBeEnabled()
  await expect(panel(page).getByRole('button', { name: /H1$/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Caderno de campo', exact: true }).click()
  await expect(note(page).getByRole('button', { name: 'Expandir seção: Campo' })).toBeVisible()
  await expect(note(page).getByText('Coleta')).toBeHidden()
})
