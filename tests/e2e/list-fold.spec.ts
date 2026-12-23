import type { Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const toggle = (page: Page, item: string, action: 'Recolher' | 'Expandir') =>
  editor(page).getByRole('button', { name: action + ' item: ' + item, exact: true })

async function seed(page: Page, markdown: string) {
  const saved = await page.evaluate(async markdown => {
    const api = window.desktop
    await api.setPreferences({ showListFoldControls: true })
    const id = (await api.preferences()).lastPageId!
    const revision = await api.savePage(id, markdown, (await api.readPage(id)).revision)
    return { id, revision }
  }, markdown)
  await page.reload()
  await expect(editor(page)).toBeVisible()
  return saved
}

async function expectRows(page: Page, expected: string[]) {
  const rows = editor(page).locator('li[data-list-marker] > p:visible')
  await expect.poll(() => rows.evaluateAll(lines => lines.map(line =>
    line.parentElement!.dataset.listMarker + ' ' + line.textContent))).toEqual(expected)
}

test('a numeração e o ramo interno recolhido sobrevivem à edição, desfazer e reinício', async ({ page, app, dataDir }) => {
  const markdown = '9. Plano\n   1. Etapas\n      - Revisar\n   2. Prazo\n10. Entrega'
  const { id, revision } = await seed(page, markdown)
  const inside = ['a. Etapas', '▪ Revisar', 'b. Prazo']
  await expectRows(page, ['9. Plano', ...inside, '10. Entrega'])
  const buttons = editor(page).locator('.list-fold-toggle:visible')
  await expect(buttons).toHaveCount(2)
  const gaps = await buttons.evaluateAll(async nodes => {
    await document.fonts.ready
    return nodes.map(button => {
      const item = button.closest('li')!
      const markerLeft = item.getBoundingClientRect().left + parseFloat(getComputedStyle(item, '::before').left)
      return markerLeft - button.getBoundingClientRect().right
    })
  })
  for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(-0.5)

  await toggle(page, 'Etapas', 'Recolher').press('Space')
  await expect(toggle(page, 'Etapas', 'Expandir')).toHaveAttribute('aria-expanded', 'false')
  await expectRows(page, ['9. Plano', 'a. Etapas', 'b. Prazo', '10. Entrega'])
  await toggle(page, 'Plano', 'Recolher').click()
  await expectRows(page, ['9. Plano', '10. Entrega'])
  expect(await page.evaluate(id => window.desktop.readPage(id), id)).toMatchObject({ markdown, revision })

  await editor(page).getByText('Plano', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' anual')
  await expect(toggle(page, 'Plano anual', 'Expandir')).toBeVisible()
  await page.keyboard.press('Control+z')
  await expectRows(page, ['9. Plano', '10. Entrega'])
  await page.keyboard.press('Control+y')
  await expectRows(page, ['9. Plano anual', '10. Entrega'])
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const next = await reopened.firstWindow()
    await expectRows(next, ['9. Plano anual', '10. Entrega'])
    await toggle(next, 'Plano anual', 'Expandir').press('Enter')
    await expect(toggle(next, 'Plano anual', 'Recolher')).toHaveAttribute('aria-expanded', 'true')
    await expect(toggle(next, 'Etapas', 'Expandir')).toHaveAttribute('aria-expanded', 'false')
    await expectRows(next, ['9. Plano anual', 'a. Etapas', 'b. Prazo', '10. Entrega'])
    await toggle(next, 'Etapas', 'Expandir').click()
    await expectRows(next, ['9. Plano anual', ...inside, '10. Entrega'])
  } finally { await closeTestApp(reopened) }
})

test('o item que voltou ao recuo do pai permanece visível mesmo dentro da lista filha', async ({ page }) => {
  await seed(page, '<ol><li><p>Pai</p><ul><li><p>Filho</p></li></ul>'
    + '<ol start="2"><li data-line-indent="-1"><p>Irmão</p></li></ol></li></ol>')
  await expectRows(page, ['1. Pai', '◦ Filho', '2. Irmão'])
  await toggle(page, 'Pai', 'Recolher').click()
  await expectRows(page, ['1. Pai', '2. Irmão'])
  await toggle(page, 'Pai', 'Expandir').click()
  await expectRows(page, ['1. Pai', '◦ Filho', '2. Irmão'])
})

test('Ctrl+F abre o título, o bullet e o item numerado da ocorrência e preserva o outro ramo', async ({ page }) => {
  await seed(page, '# Guia\n\n- Estudo\n  1. Leitura\n     - Referência rara\n  2. Exercícios\n     - Gabarito')
  for (const item of ['Leitura', 'Exercícios', 'Estudo']) await toggle(page, item, 'Recolher').click()
  const body = editor(page)
  await body.getByRole('button', { name: 'Recolher seção: Guia', exact: true }).click()
  await expect(body.getByText('Estudo', { exact: true })).toBeHidden()
  await body.press('Control+f')
  const query = page.getByRole('search').getByRole('textbox', { name: 'Pesquisar', exact: true })
  await query.fill('rara')
  await expect(body.locator('.search-hit-current')).toBeVisible()
  await expect(toggle(page, 'Estudo', 'Recolher')).toBeVisible()
  await expect(toggle(page, 'Leitura', 'Recolher')).toBeVisible()
  await expect(toggle(page, 'Exercícios', 'Expandir')).toBeVisible()
  await expect(body.getByText('Gabarito')).toBeHidden()
  await query.press('Escape')
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('rara')
})

test('renumerar antes de um ramo fechado preserva os filhos ao desfazer, refazer e reabrir', async ({ page }) => {
  await seed(page, '1. Preparar\n2. Escrever\n   - Texto\n3. Publicar')
  await toggle(page, 'Escrever', 'Recolher').click()
  const original = ['1. Preparar', '2. Escrever', '3. Publicar']
  const changed = ['5. Preparar', '6. Escrever', '7. Publicar']
  await editor(page).getByText('Preparar', { exact: true }).click()
  await page.getByRole('button', { name: 'Personalizar Numeração', exact: true }).click()
  await page.getByRole('button', { name: /Alterar marcador numérico/ }).click()
  const input = page.getByRole('dialog', { name: 'Alterar marcador numérico' }).getByRole('textbox', { name: 'Marcador', exact: true })
  await input.fill('5')
  await input.press('Enter')
  await expectRows(page, changed)
  await page.keyboard.press('Control+z')
  await expectRows(page, original)
  await page.keyboard.press('Control+y')
  await expectRows(page, changed)
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expectRows(page, changed)
  await toggle(page, 'Escrever', 'Expandir').click()
  await expectRows(page, ['5. Preparar', '6. Escrever', '◦ Texto', '7. Publicar'])
})

test('a seta acompanha a rolagem e o zoom e a impressão mostra os itens recolhidos', async ({ page }) => {
  await seed(page, 'Introdução\n\n'.repeat(45) + '- Fim\n  - Detalhe')
  const body = editor(page)
  const line = body.getByText('Fim', { exact: true })
  await line.click()
  await page.keyboard.press('Control+=')
  await expect(page.getByRole('button', { name: /^Zoom da nota/ })).toHaveText('110%')
  const arrow = toggle(page, 'Fim', 'Recolher')
  await expect.poll(async () => Math.abs((await arrow.boundingBox())!.y - (await line.boundingBox())!.y)).toBeLessThan(1)
  await arrow.click()
  const detail = body.getByText('Detalhe', { exact: true })
  await expect(detail).toBeHidden()
  await page.emulateMedia({ media: 'print' })
  await expect(detail).toBeVisible()
  await expect(body.locator('.list-fold-toggle')).toBeHidden()
  await page.emulateMedia({ media: 'screen' })
  await line.scrollIntoViewIfNeeded()
  await expect(detail).toBeHidden()
  await toggle(page, 'Fim', 'Expandir').click()
  await expect(detail).toBeVisible()
})
