import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function settings(page: Page, options: { headings: boolean; lists: boolean; hover: boolean }) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByRole('searchbox', { name: 'Pesquisar configurações' }).fill('recolher')
  const option = (name: string) => dialog.getByRole('checkbox', { name, exact: true })
  await option('Expandir ou recolher títulos').setChecked(options.headings)
  await option('Expandir ou recolher listas e trechos').setChecked(options.lists)
  await option('Mostrar as setas de recolhimento ao passar o mouse').setChecked(options.hover)
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toBeHidden()
}

test('títulos numerados, listas e trechos respeitam as preferências e recuperam seus estados ao reabrir', async ({ page }) => {
  const scope = editor(page)
  const group = '0edba6a3-d4bf-499e-8791-000000000009'
  const markdown = [
    '1. ## Plano\n   - Parte do plano\n2. Próximo',
    '# Outros',
    '- Tema\n  - Subitem',
    '<p data-fold-group="' + group + '">Resumo</p>',
    '<p data-fold-group="' + group + '">Detalhe</p>',
  ].join('\n\n')
  const id = await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    return id
  }, markdown)
  await page.reload()
  const title = scope.getByText('Plano', { exact: true })
  const child = scope.getByText('Parte do plano', { exact: true })
  const subitem = scope.getByText('Subitem', { exact: true })
  const detail = scope.getByText('Detalhe', { exact: true })
  const heading = title.locator('.heading-fold-toggle')
  const toolbarAction = page.getByRole('toolbar').getByRole('button', { name: 'Recolher ou expandir títulos' })
  const list = scope.locator('.list-fold-toggle')
  const passage = scope.locator('.paragraph-fold-toggle')

  await expect(scope).toHaveAttribute('data-fold-on-hover', 'true')
  await expect(toolbarAction).toBeEnabled()
  await expect(list).toHaveCount(0)
  await expect(passage).toHaveCount(0)
  await child.hover()
  await expect(heading).toHaveCSS('opacity', '0')
  await title.hover()
  await expect(heading).toHaveCSS('opacity', '1')
  await heading.click()
  await detail.hover()
  await expect(child).toBeHidden()
  await expect(heading).toHaveCSS('opacity', '1')

  await settings(page, { headings: true, lists: true, hover: false })
  await expect(list).toHaveCount(1)
  await expect(list).toHaveCSS('opacity', '1')
  await expect(passage).toHaveCSS('opacity', '1')
  await list.click()
  await passage.click()
  await expect(subitem).toBeHidden()
  await expect(detail).toBeHidden()
  const savedFolds = () => page.evaluate(async id => (await window.desktop.readPage(id)).headingFolds, id)
  await expect.poll(savedFolds).toHaveLength(3)

  await settings(page, { headings: false, lists: true, hover: false })
  await expect(heading).toHaveCount(0)
  await expect(toolbarAction).toBeHidden()
  await expect(child).toBeVisible()
  await expect(subitem).toBeHidden()
  await expect(detail).toBeHidden()
  await page.reload()
  await expect(child).toBeVisible()
  await expect(heading).toHaveCount(0)
  await expect(list).toHaveAttribute('aria-expanded', 'false')
  await expect(passage).toHaveAttribute('aria-expanded', 'false')

  await settings(page, { headings: true, lists: false, hover: true })
  await expect(heading).toHaveAttribute('aria-expanded', 'false')
  await expect(toolbarAction).toBeEnabled()
  await expect(child).toBeHidden()
  await expect(list).toHaveCount(0)
  await expect(subitem).toBeVisible()
  await expect(detail).toBeVisible()
  await page.reload()
  await expect(detail).toBeVisible()
  await expect(heading).toHaveAttribute('aria-expanded', 'false')
  await settings(page, { headings: true, lists: true, hover: true })
  await expect(list).toHaveAttribute('aria-expanded', 'false')
  await expect(passage).toHaveAttribute('aria-expanded', 'false')
  await expect.poll(savedFolds).toHaveLength(3)
  expect(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).toBe(markdown)
})
