import type { Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const note = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const rows = (page: Page) => note(page).locator(':scope > :visible')
const gap = '<p></p>'

async function open(page: Page, lines: string[], close: string[]) {
  const id = await page.evaluate(async source => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, source, (await api.readPage(id)).revision)
    return id
  }, lines.join('\n\n'))
  await page.reload()
  for (const label of close)
    await note(page).getByRole('button', { name: 'Recolher seção: ' + label, exact: true }).click()
  return id
}

test('Enter repetido entre duas seções, desfazer e digitação fora do pai e do filho sobrevivem à reabertura', async ({ page, app, dataDir }) => {
  const id = await open(page, ['# Alfa', '## Dentro', 'Um', gap, 'Dois', gap, gap, gap,
    '# Beta', 'Fim', gap, gap], ['Dentro', 'Alfa', 'Beta'])
  const before = ['Alfa', '', '', '', 'Beta', '', '']
  await expect(rows(page)).toHaveText(before)
  await rows(page).nth(2).click()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(rows(page)).toHaveText(['Alfa', '', '', '', '', '', 'Beta', '', ''])
  await page.keyboard.press('Control+z')
  await expect(rows(page)).toHaveText(before)
  await rows(page).nth(2).click()
  await page.keyboard.type('Externo')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Outro')
  await rows(page).last().click()
  await page.keyboard.type('Final')
  const edited = ['Alfa', '', 'Externo', 'Outro', '', 'Beta', '', 'Final']
  await expect(rows(page)).toHaveText(edited)
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const again = await reopened.firstWindow()
    await expect(rows(again)).toHaveText(edited)
    const button = (name: string) => note(again).getByRole('button', { name, exact: true })
    const snapshot = await again.evaluate(id => window.desktop.readPage(id), id)
    expect(Object.keys(snapshot.headingFoldEnds ?? {})).toHaveLength(3)
    await button('Expandir seção: Alfa').click()
    await expect(rows(again)).toHaveText(['Alfa', 'Dentro', ...edited.slice(1)])
    await button('Recolher seção: Alfa').click()
    await expect(rows(again)).toHaveText(['Alfa', '', 'Beta', '', 'Final'])
    await button('Expandir seção: Beta').click()
    await button('Recolher seção: Beta').click()
    await expect(rows(again)).toHaveText(['Alfa', '', 'Beta'])
    await button('Expandir seção: Alfa').click()
    await button('Expandir seção: Dentro').click()
    await expect(rows(again)).toHaveText(['Alfa', 'Dentro', 'Um', '', 'Dois', '', 'Externo', 'Outro', '', 'Beta'])
    expect((await again.evaluate(id => window.desktop.readPage(id), id)).markdown).toBe(snapshot.markdown)
  } finally { await closeTestApp(reopened) }
})

for (const prefix of ['', '- ', '1. ']) {
  test('Enter nos extremos do título fechado cria parágrafos externos' + (prefix ? ' com ' + prefix : ''), async ({ page }) => {
    await open(page, ['# Antes', 'Primeiro', prefix + '# Plano', 'Detalhe', '# Depois', 'Último'], ['Antes', 'Plano', 'Depois'])
    const title = note(page).locator('h1').nth(1)
    const visible = ['Antes', 'Plano', 'Depois']
    await expect(rows(page)).toHaveText(visible)
    await title.click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Enter')
    await expect(rows(page)).toHaveText(['Antes', '', 'Plano', 'Depois'])
    await page.keyboard.type('Acima')
    await expect(rows(page)).toHaveText(['Antes', 'Acima', 'Plano', 'Depois'])
    await title.click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await expect(rows(page)).toHaveText(['Antes', 'Acima', 'Plano', '', 'Depois'])
    await page.keyboard.press('Control+z')
    await expect(rows(page)).toHaveText(['Antes', 'Acima', 'Plano', 'Depois'])
    await page.keyboard.press('Control+y')
    await page.keyboard.type('Abaixo')
    await expect(rows(page)).toHaveText(['Antes', 'Acima', 'Plano', 'Abaixo', 'Depois'])
    await expect(note(page).locator('li h1')).toHaveCount(prefix ? 1 : 0)
    await note(page).getByRole('button', { name: 'Expandir seção: Plano' }).click()
    await expect(rows(page)).toHaveText(['Antes', 'Acima', 'Plano', 'Detalhe', 'Abaixo', 'Depois'])
  })
}
