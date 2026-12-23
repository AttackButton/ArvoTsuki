import type { Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const line = (page: Page, text: string) => editor(page).getByText(text, { exact: true })
const arrow = (page: Page, text: string) => line(page, text).locator('.heading-fold-toggle')

async function seed(page: Page, markdown: string) {
  await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  await expect(line(page, 'Plano')).toBeVisible()
  await expect(editor(page).locator('.list-fold-toggle')).toHaveCount(0)
}

test('o título numerado recolhe o parágrafo fora da lista mesmo sem subitens', async ({ page }) => {
  await seed(page, '1. ## Plano\n\nDetalhe\n\n## Entrega\n\nPrazo')
  const item = editor(page).locator(':scope > ol > li')
  await expect(item.locator(':scope > h2')).toHaveText('Plano')
  await expect(editor(page).locator(':scope > p')).toHaveText(['Detalhe', 'Prazo'])
  await line(page, 'Plano').hover()
  const control = arrow(page, 'Plano')
  await expect(control).toHaveCSS('opacity', '1')
  await control.click()
  await line(page, 'Prazo').hover()
  await expect(control).toHaveCSS('opacity', '1')
  await expect(line(page, 'Detalhe')).toBeHidden()
  await expect(line(page, 'Entrega')).toBeVisible()
  await expect(item).toHaveAttribute('data-list-marker', '1.')
  await control.click()
  await expect(line(page, 'Detalhe')).toBeVisible()
})

test('um H1 com bullet inicia outra seção e preserva o H2 numerado ao reabrir', async ({ page }) => {
  await seed(page, '# Plano\n\n- # Entrega\n\nDetalhe\n\n1. ## Prazo\n\nAmanhã\n\n- # Fim')
  // The opening tokens of the next list do not form a body for Plano.
  await expect(arrow(page, 'Plano')).toHaveCount(0)
  await arrow(page, 'Prazo').click()
  await expect(line(page, 'Amanhã')).toBeHidden()
  await arrow(page, 'Entrega').click()
  await expect(line(page, 'Detalhe')).toBeHidden()
  await expect(line(page, 'Prazo')).toBeHidden()
  await expect(line(page, 'Fim')).toBeVisible()
  await arrow(page, 'Entrega').click()
  await expect(line(page, 'Detalhe')).toBeVisible()
  await expect(arrow(page, 'Prazo')).toHaveAttribute('aria-expanded', 'false')
  await expect(line(page, 'Amanhã')).toBeHidden()
})

for (const [level, next, list] of [[1, 1, 'ol'], [2, 2, 'ul'], [2, 1, 'ol']] as const) {
  test(`H${level} sem marcador termina antes de H${next} no segundo item da lista`, async ({ page }) => {
    const entries = list === 'ol' ? ['1.', '2.'] : ['-', '-']
    await seed(page, [
      '#'.repeat(level) + ' Plano',
      'Detalhe',
      entries[0] + ' Tarefa\n' + entries[1] + ' ' + '#'.repeat(next) + ' Entrega',
      'Prazo',
      '# Fim',
    ].join('\n\n'))
    const items = editor(page).locator(`:scope > ${list} > li`)
    await expect(items).toHaveCount(2)
    await arrow(page, 'Plano').click()
    await expect(line(page, 'Detalhe')).toBeHidden()
    await expect(items.first()).toBeHidden()
    await expect(items.last()).toBeVisible()
    await expect(items.last()).toHaveAttribute('data-list-marker', list === 'ol' ? '2.' : '•')
    expect(await items.last().evaluate(item => getComputedStyle(item, '::before').display)).not.toBe('none')
    await expect(line(page, 'Entrega')).toBeVisible()
    await expect(line(page, 'Prazo')).toBeVisible()
    await arrow(page, 'Entrega').click()
    await expect(line(page, 'Prazo')).toBeHidden()
    await expect(line(page, 'Fim')).toBeVisible()
    await arrow(page, 'Plano').click()
    await expect(items.first()).toBeVisible()
    await expect(line(page, 'Prazo')).toBeHidden()
  })
}

async function checkClosed(page: Page, marker: '1.' | '•' | null) {
  const title = line(page, 'Plano')
  await expect(title).toBeVisible()
  if (marker) await expect(title.locator('..')).toHaveAttribute('data-list-marker', marker)
  else await expect(editor(page).locator(':scope > h1')).toHaveText(['Plano', 'Entrega'])
  await expect(arrow(page, 'Plano')).toHaveAttribute('aria-expanded', 'false')
  await expect(line(page, 'Detalhe')).toHaveCount(1)
  await expect(line(page, 'Detalhe')).toBeHidden()
  await expect(line(page, 'Entrega')).toBeVisible()
}

test('adicionar, trocar e remover o marcador mantém H1 fechado no histórico e ao reabrir', async ({ page, app, dataDir }) => {
  await seed(page, '# Plano\n\nDetalhe\n\n# Entrega')
  await arrow(page, 'Plano').click()
  await line(page, 'Plano').click()
  const bullet = page.getByRole('button', { name: /^Lista com bullets/ })
  await page.getByRole('button', { name: /^Lista numerada/ }).click()
  await checkClosed(page, '1.')
  await bullet.click()
  await checkClosed(page, '•')
  await bullet.click()
  await checkClosed(page, null)
  await page.keyboard.press('Control+z')
  await checkClosed(page, '•')
  await page.keyboard.press('Control+y')
  await checkClosed(page, null)
  await page.keyboard.press('Control+z')
  await checkClosed(page, '•')
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const next = await reopened.firstWindow()
    await checkClosed(next, '•')
    await arrow(next, 'Plano').click()
    await expect(line(next, 'Detalhe')).toBeVisible()
  } finally { await closeTestApp(reopened) }
})

for (const [text, marker] of [['1. ', '1.'], ['- ', '•']] as const) {
  test(`digitar ${marker} no início de um H2 fechado mantém o conteúdo recolhido`, async ({ page }) => {
    await seed(page, '## Plano\n\nDetalhe\n\n## Entrega')
    await arrow(page, 'Plano').click()
    await line(page, 'Plano').click()
    await page.keyboard.press('Home')
    await page.keyboard.type(text)
    await checkClosed(page, marker)
    await expect(editor(page).locator('li > h2')).toHaveText('Plano')
    await page.keyboard.press('Control+z')
    await expect(editor(page).locator('.heading-fold-toggle')).toHaveAttribute('aria-expanded', 'false')
    await expect(line(page, 'Detalhe')).toBeHidden()
    await page.keyboard.press('Control+y')
    await checkClosed(page, marker)
  })
}
