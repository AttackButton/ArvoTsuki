import type { Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const paragraphs = (page: Page) => editor(page).locator('p:visible')
const toggle = (page: Page, name: string, action: 'Recolher' | 'Expandir') =>
  editor(page).getByRole('button', { name: action + ' trecho: ' + name, exact: true })

async function seed(page: Page, markdown: string) {
  await page.evaluate(async text => {
    const api = window.desktop
    await api.setPreferences({ showListFoldControls: true })
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, text, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  await expect(editor(page)).toBeEditable()
}

async function select(page: Page, first: number, last: number, reverse = false) {
  const lines = editor(page).locator('p')
  await lines.nth(first).click()
  await lines.evaluateAll(async (rows, { first, last, reverse }) => {
    const a = rows[first].firstChild!
    const b = rows[last].firstChild!
    if (reverse) getSelection()!.setBaseAndExtent(b, b.textContent!.length, a, 0)
    else getSelection()!.setBaseAndExtent(a, 0, b, b.textContent!.length)
    await new Promise(requestAnimationFrame)
  }, { first, last, reverse })
}

async function edit(page: Page, name: 'Tornar trecho recolhível' | 'Remover recolhimento do trecho') {
  await page.getByRole('button', { name: 'Editar', exact: true }).click()
  await page.getByRole('group', { name: 'Editar', exact: true }).getByRole('button', { name, exact: true }).click()
}

test('o clique direito preserva a seleção invertida sem recuo e a remoção da seta pode ser desfeita', async ({ page }) => {
  await seed(page, 'Antes\n\nIntrodução\n\n**Detalhe** importante\n\nConclusão\n\nDepois')
  const body = editor(page)
  const all = ['Antes', 'Introdução', 'Detalhe importante', 'Conclusão', 'Depois']
  await select(page, 1, 3, true)
  await body.locator('strong').click({ button: 'right' })
  await page.getByRole('group', { name: 'Opções da nota', exact: true })
    .getByRole('button', { name: 'Tornar trecho recolhível', exact: true }).click()
  const arrows = body.locator('.paragraph-fold-toggle')
  await expect(arrows).toHaveCount(1)
  await expect(paragraphs(page)).toHaveText(all)
  await body.press('Control+z')
  await expect(arrows).toHaveCount(0)
  await expect(paragraphs(page)).toHaveText(all)
  await body.press('Control+y')
  await toggle(page, 'Introdução', 'Recolher').press('Space')
  await expect(toggle(page, 'Introdução', 'Expandir')).toHaveAttribute('aria-expanded', 'false')
  await expect(paragraphs(page)).toHaveText(['Antes', 'Introdução', 'Depois'])
  await toggle(page, 'Introdução', 'Expandir').press('Enter')
  await expect(toggle(page, 'Introdução', 'Recolher')).toHaveAttribute('aria-expanded', 'true')
  await expect(paragraphs(page)).toHaveText(all)

  await body.getByText('Introdução', { exact: true }).click()
  await edit(page, 'Remover recolhimento do trecho')
  await expect(arrows).toHaveCount(0)
  await body.press('Control+z')
  await expect(toggle(page, 'Introdução', 'Recolher')).toBeVisible()
  await body.press('Control+y')
  await expect(arrows).toHaveCount(0)
  await body.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(paragraphs(page)).toHaveText(all)
  await expect(arrows).toHaveCount(0)
  await expect(body.locator('strong')).toHaveText('Detalhe')
})

test('editar o corpo, o início e o texto anterior mantém os limites do trecho ao reiniciar', async ({ page, app, dataDir }) => {
  await seed(page, 'Antes\n\nPlano\n\nPrimeiro ponto\n\nÚltimo ponto\n\nDepois')
  const body = editor(page)
  await select(page, 1, 3)
  await edit(page, 'Tornar trecho recolhível')
  await expect(toggle(page, 'Plano', 'Recolher')).toBeVisible()
  await body.getByText('Primeiro ponto', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' revisado')
  await expect(body.getByText('Primeiro ponto revisado', { exact: true })).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(body.getByText('Primeiro ponto', { exact: true })).toBeVisible()
  await page.keyboard.press('Control+y')
  await expect(body.getByText('Primeiro ponto revisado', { exact: true })).toBeVisible()
  await toggle(page, 'Plano', 'Recolher').click()
  await expect(paragraphs(page)).toHaveText(['Antes', 'Plano', 'Depois'])
  await body.getByText('Plano', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' anual')
  await expect(toggle(page, 'Plano anual', 'Expandir')).toBeVisible()
  await body.getByText('Antes', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' do plano')
  const visible = ['Antes do plano', 'Plano anual', 'Depois']
  await expect(paragraphs(page)).toHaveText(visible)
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const next = await reopened.firstWindow()
    await expect(paragraphs(next)).toHaveText(visible)
    await toggle(next, 'Plano anual', 'Expandir').click()
    await expect(paragraphs(next)).toHaveText(['Antes do plano', 'Plano anual', 'Primeiro ponto revisado', 'Último ponto', 'Depois'])
    await editor(next).press('Control+s')
    await expect(next.locator('.save-state')).toHaveClass(/saved/)
    await next.reload()
    await expect(toggle(next, 'Plano anual', 'Recolher')).toBeVisible()
    await expect(editor(next).getByText('Último ponto', { exact: true })).toBeVisible()
  } finally { await closeTestApp(reopened) }
})

test('Ctrl+F revela o título e o trecho da ocorrência, mantendo o trecho vizinho fechado', async ({ page }) => {
  await seed(page, '# Guia\n\nLeitura\n\nUma expressão rara\n\nExercícios\n\nGabarito')
  const body = editor(page)
  await select(page, 0, 1)
  await edit(page, 'Tornar trecho recolhível')
  await select(page, 2, 3)
  await edit(page, 'Tornar trecho recolhível')
  for (const name of ['Exercícios', 'Leitura']) await toggle(page, name, 'Recolher').click()
  await expect(paragraphs(page)).toHaveText(['Leitura', 'Exercícios'])
  await body.getByRole('button', { name: 'Recolher seção: Guia', exact: true }).click()
  await expect(paragraphs(page)).toHaveCount(0)
  await body.press('Control+f')
  const query = page.getByRole('search').getByRole('textbox', { name: 'Pesquisar', exact: true })
  await query.fill('rara')
  await expect(body.locator('.search-hit-current')).toBeVisible()
  await expect(body.getByRole('button', { name: 'Recolher seção: Guia', exact: true })).toBeVisible()
  await expect(toggle(page, 'Leitura', 'Recolher')).toBeVisible()
  await expect(toggle(page, 'Exercícios', 'Expandir')).toBeVisible()
  await expect(paragraphs(page)).toHaveText(['Leitura', 'Uma expressão rara', 'Exercícios'])
  await query.press('Escape')
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('rara')
})

test('Enter no corpo estende o trecho e Enter no fim começa outro parágrafo fora dele', async ({ page }) => {
  await seed(page, 'Plano\n\nDetalhe\n\nFim')
  const body = editor(page)
  await select(page, 0, 2)
  await edit(page, 'Tornar trecho recolhível')
  for (const [line, extra] of [['Detalhe', 'Ainda dentro'], ['Fim', 'Fora']]) {
    await body.getByText(line, { exact: true }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.insertText(extra)
  }
  await toggle(page, 'Plano', 'Recolher').click()
  await expect(paragraphs(page)).toHaveText(['Plano', 'Fora'])
  await body.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(paragraphs(page)).toHaveText(['Plano', 'Fora'])
  await toggle(page, 'Plano', 'Expandir').click()
  await expect(paragraphs(page)).toHaveText(['Plano', 'Detalhe', 'Ainda dentro', 'Fim', 'Fora'])
})

for (const indent of [0, 2]) {
  test('seta acompanha o texto com recuo ' + indent + ', zoom, rolagem, Ctrl+End e impressão', async ({ page }) => {
    const text = indent ? '<p data-indent="2">Plano</p>' : 'Plano'
    await seed(page, 'Antes\n\n'.repeat(40) + text + '\n\nOculto')
    const body = editor(page)
    const line = body.getByText('Plano', { exact: true })
    await select(page, 40, 41)
    await edit(page, 'Tornar trecho recolhível')
    await line.click()
    await page.keyboard.press('Control+=')
    await expect(page.getByRole('button', { name: /^Zoom da nota/ })).toHaveText('110%')
    const arrow = toggle(page, 'Plano', 'Recolher')
    await expect(arrow).toBeVisible()
    const [horizontal, vertical] = await line.evaluate(node => {
      const range = document.createRange()
      range.selectNodeContents(node.firstChild!)
      const text = range.getBoundingClientRect()
      const button = node.querySelector('button')!.getBoundingClientRect()
      return [text.x - button.right, node.getBoundingClientRect().y - button.y]
    })
    expect(Math.abs(horizontal)).toBeLessThan(1.5)
    expect(Math.abs(vertical)).toBeLessThan(1.5)
    await arrow.click()
    await expect(body.getByText('Oculto', { exact: true })).toBeHidden()
    await body.press('Control+Home')
    await body.press('Control+End')
    await page.keyboard.type(' final')
    await expect(toggle(page, 'Plano final', 'Expandir')).toBeVisible()
    await expect.poll(() => toggle(page, 'Plano final', 'Expandir').evaluate(node => {
      const rect = node.getBoundingClientRect()
      return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === node
    })).toBe(true)
    await page.emulateMedia({ media: 'print' })
    await expect(body.getByText('Oculto', { exact: true })).toBeVisible()
    await expect(body.locator('.paragraph-fold-toggle')).toBeHidden()
    await page.emulateMedia({ media: 'screen' })
    await body.getByText('Plano final', { exact: true }).scrollIntoViewIfNeeded()
    await expect(body.getByText('Oculto', { exact: true })).toBeHidden()
    await toggle(page, 'Plano final', 'Expandir').click()
    await expect(body.getByText('Oculto', { exact: true })).toBeVisible()
  })
}
