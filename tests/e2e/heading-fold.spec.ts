import { once } from 'node:events'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const toggle = (page: Page, name: string, action: 'Recolher' | 'Expandir') =>
  editor(page).getByRole('button', { name: action + ' seção: ' + name, exact: true })

async function seed(page: Page, markdown: string) {
  const saved = await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    const { revision } = await api.readPage(id)
    return { id, revision }
  }, markdown)
  await page.reload()
  await expect(editor(page)).toBeVisible()
  return saved
}

async function restart(app: ElectronApplication, dataDir: string) {
  const exited = once(app.process(), 'exit')
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await Promise.all([closed, exited])
  return launch(dataDir)
}

test('digitar em títulos vazios com seta preserva o texto ao editar, recolher e reiniciar', async ({ app, page, dataDir }) => {
  const levels = [1, 2, 3, 4, 5, 6]
  const { id } = await seed(page, levels.map(n => '<p></p>\n\nCorpo ' + n).join('\n\n'))
  const body = editor(page)
  for (const n of levels) {
    const heading = body.locator('h' + n)
    await body.locator('p').filter({ hasText: /^$/ }).first().click()
    await page.keyboard.type('#'.repeat(n) + ' T')
    // The button label comes from the document, even if the DOM shows stray text in the widget.
    await expect(toggle(page, 'T', 'Recolher')).toBeVisible()
    await page.keyboard.type('íxytulo ' + n)
    await page.keyboard.press('Home')
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Backspace')
    await expect(heading).toHaveText('Tíytulo ' + n)
    await page.keyboard.press('Delete')
    await expect(heading).toHaveText('Título ' + n)
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await page.keyboard.press('Control+z')
    await expect(heading).toHaveText('Título ' + n)
    await page.keyboard.press('Control+y')
    await expect(toggle(page, 'Título ' + n + '!', 'Recolher')).toBeVisible()
  }
  const expected = levels.map(n => '#'.repeat(n) + ' Título ' + n + '!\n\nCorpo ' + n).join('\n\n')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown.trim(), id)).toBe(expected)
  for (const n of levels.toReversed()) await toggle(page, 'Título ' + n + '!', 'Recolher').click()
  await expect(body.getByText('Corpo 1')).toBeHidden()

  const reopened = await restart(app, dataDir)
  try {
    const next = await reopened.firstWindow()
    for (const n of levels) {
      await toggle(next, 'Título ' + n + '!', 'Expandir').click()
      await expect(editor(next).locator('h' + n)).toHaveText('Título ' + n + '!')
      await expect(editor(next).getByText('Corpo ' + n, { exact: true })).toBeVisible()
    }
    expect((await next.evaluate(id => window.desktop.readPage(id), id)).markdown.trim()).toBe(expected)
  } finally { await reopened.close() }
})

test('Backspace mostra o prefixo recém-convertido e permite apagar e reescrever o texto do título', async ({ page }) => {
  await seed(page, '<p></p>\n\n#### Subtítulo\n\nCorpo')
  const body = editor(page)
  const caretInHeading = () => body.evaluate(el => {
    const { view, state } = (el as HTMLElement & { editor: import('@tiptap/core').Editor }).editor
    const caret = view.coordsAtPos(state.selection.head)
    const box = el.querySelector('h3')!.getBoundingClientRect()
    return caret.bottom > box.top && caret.top < box.bottom && caret.left >= box.left && caret.left <= box.right
  })
  await body.locator('p').first().click()
  await page.keyboard.type('### ')
  await expect(body.locator('h3')).toBeVisible()
  expect(await caretInHeading()).toBe(true)
  await page.keyboard.press('Backspace')
  await expect(body.locator('h3')).toHaveAttribute('data-heading-prefix', '###')
  await expect(body.locator('h3')).toHaveText('')
  await page.keyboard.type(' A')
  await expect(toggle(page, 'A', 'Recolher')).toBeVisible()
  await page.keyboard.press('Backspace')
  await expect(body.locator('h3')).toHaveText('')
  await page.keyboard.type('Novo')
  expect(await caretInHeading()).toBe(true)
  await toggle(page, 'Novo', 'Recolher').press('Space')
  await expect(body.locator('h4')).toBeHidden()
  await toggle(page, 'Novo', 'Expandir').press('Enter')
  await expect(body.locator('h4')).toHaveText('Subtítulo')
  await expect(body.locator('h3')).toHaveText('Novo')
  await expect(body.locator('img[data-page-image]')).toHaveCount(0)
})

test('uma seção preserva os ramos internos e alcança até o fim da nota em qualquer nível', async ({ page }) => {
  const markdown = '# Guia\n\n### Preparação\n\nMaterial de apoio\n\n### Prática\n\nTarefa do dia\n\n# Apêndice\n\n###### Referências\n\nÚltima referência'
  const { id, revision } = await seed(page, markdown)
  const material = editor(page).getByText('Material de apoio', { exact: true })
  const task = editor(page).getByText('Tarefa do dia', { exact: true })
  const last = editor(page).getByText('Última referência', { exact: true })

  await toggle(page, 'Preparação', 'Recolher').click()
  await expect(material).toBeHidden()
  await expect(task).toBeVisible()
  await toggle(page, 'Guia', 'Recolher').press('Space')
  await expect(toggle(page, 'Guia', 'Expandir')).toHaveAttribute('aria-expanded', 'false')
  await expect(task).toBeHidden()
  await expect(last).toBeVisible()

  await toggle(page, 'Guia', 'Expandir').press('Enter')
  await expect(toggle(page, 'Preparação', 'Expandir')).toHaveAttribute('aria-expanded', 'false')
  await expect(material).toBeHidden()
  await expect(toggle(page, 'Prática', 'Recolher')).toHaveAttribute('aria-expanded', 'true')
  await expect(task).toBeVisible()
  await toggle(page, 'Referências', 'Recolher').click()
  await expect(last).toBeHidden()
  await toggle(page, 'Referências', 'Expandir').click()
  await expect(last).toBeVisible()
  expect(await page.evaluate(id => window.desktop.readPage(id), id)).toMatchObject({ markdown, revision })
})

test('os títulos recolhidos acompanham a edição e voltam no mesmo estado após fechar a janela', async ({ app, page, dataDir }) => {
  const markdown = 'Abertura\n\n# Plano\n\n## Metas\n\nUma meta\n\n## Prazos\n\nPrazo de abril'
  const { id } = await seed(page, markdown)
  await toggle(page, 'Metas', 'Recolher').click()
  await toggle(page, 'Plano', 'Recolher').click()
  await editor(page).getByText('Abertura', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' revisada')
  await expect(toggle(page, 'Plano', 'Expandir')).toBeVisible()
  await editor(page).locator('h1').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' anual')
  await expect(toggle(page, 'Plano anual', 'Expandir')).toBeVisible()
  await expect(editor(page).getByText('Prazo de abril')).toBeHidden()
  const reopened = await restart(app, dataDir)
  try {
    const next = await reopened.firstWindow()
    await expect(editor(next).getByText('Abertura revisada')).toBeVisible()
    await expect(toggle(next, 'Plano anual', 'Expandir')).toHaveAttribute('aria-expanded', 'false')
    await toggle(next, 'Plano anual', 'Expandir').click()
    await expect(toggle(next, 'Metas', 'Expandir')).toBeVisible()
    await expect(editor(next).getByText('Uma meta')).toBeHidden()
    await expect(editor(next).getByText('Prazo de abril')).toBeVisible()
    const saved = await next.evaluate(id => window.desktop.readPage(id), id)
    expect(saved.markdown.trim()).toBe(markdown.replace('Abertura', 'Abertura revisada').replace('# Plano', '# Plano anual'))
  } finally { await reopened.close() }
})

test('Ctrl+F abre somente os ancestrais da ocorrência escolhida', async ({ page }) => {
  await seed(page, '# Guia\n\n## Diagnóstico\n\nSintoma raro\n\n## Tratamento\n\nPlano terapêutico\n\n# Fontes\n\nTexto reservado')
  for (const heading of ['Diagnóstico', 'Tratamento', 'Guia', 'Fontes']) await toggle(page, heading, 'Recolher').click()
  await editor(page).press('Control+f')
  const bar = page.getByRole('search')
  const query = bar.getByRole('textbox', { name: 'Pesquisar', exact: true })
  await query.fill('sintoma')
  await expect(bar).toContainText('1 de 1')
  await expect(editor(page).locator('.search-hit-current')).toBeVisible()
  await expect(toggle(page, 'Guia', 'Recolher')).toBeVisible()
  await expect(toggle(page, 'Diagnóstico', 'Recolher')).toBeVisible()
  await expect(toggle(page, 'Tratamento', 'Expandir')).toBeVisible()
  await expect(toggle(page, 'Fontes', 'Expandir')).toBeVisible()
  await query.press('Escape')
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('Sintoma')
})

test('Exibir recolhe a partir do nível escolhido e expande todas as seções', async ({ page }) => {
  await seed(page, '# Manual\n\nIntrodução\n\n## Etapas\n\nPrimeiro passo\n\n###### Detalhes\n\nÚltimo passo\n\n# Exercícios\n\nExercício inicial\n\n### Desafios\n\nExercício avançado')
  const body = editor(page)
  async function choose(action: string) {
    await page.getByRole('button', { name: 'Exibir', exact: true }).click()
    await page.getByRole('button', { name: 'Expandir ou recolher títulos', exact: true }).click()
    await page.getByRole('group', { name: 'Expandir ou recolher títulos' }).getByRole('button', { name: action, exact: true }).click()
  }

  await toggle(page, 'Manual', 'Recolher').click()
  await choose('Recolher a partir de H2')
  await expect(body.getByText('Introdução', { exact: true })).toBeVisible()
  await expect(body.getByText('Exercício inicial', { exact: true })).toBeVisible()
  await expect(toggle(page, 'Etapas', 'Expandir')).toBeVisible()
  await expect(toggle(page, 'Desafios', 'Expandir')).toBeVisible()
  await expect(body.getByText('Primeiro passo', { exact: true })).toBeHidden()
  await expect(body.getByText('Exercício avançado', { exact: true })).toBeHidden()
  await toggle(page, 'Etapas', 'Expandir').click()
  await expect(toggle(page, 'Detalhes', 'Expandir')).toBeVisible()
  await expect(body.getByText('Último passo', { exact: true })).toBeHidden()
  await choose('Expandir todas as seções')
  await expect(toggle(page, 'Detalhes', 'Recolher')).toBeVisible()
  await expect(body.getByText('Último passo', { exact: true })).toBeVisible()
  await expect(body.getByText('Exercício avançado', { exact: true })).toBeVisible()
})

test('a preferência das setas vale em todas as abas e recupera os recolhimentos ao reativar', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const plan = await api.create('page', null, 'Planejamento', '# Meta\n\nPrimeira entrega\n\n# Prazo\n\nSexta-feira\n\nÀ tarde')
    const work = await api.create('page', null, 'Execução', '# Revisão\n\nSegunda entrega\n\nDetalhes da entrega')
    await api.setPreferences({ openPageIds: [plan.id, work.id], lastPageId: plan.id, showListFoldControls: true })
  })
  await page.reload()
  const body = editor(page)
  const tab = (name: string) => page.getByRole('tab', { name, exact: true })
  const arrows = body.locator('.heading-fold-toggle:visible, .paragraph-fold-toggle:visible')
  const first = body.getByText('Primeira entrega', { exact: true })
  const second = body.getByText('Segunda entrega', { exact: true })
  const details = body.getByText('Detalhes da entrega', { exact: true })

  async function foldCommandFrom(text: string) {
    await body.getByText(text, { exact: true }).click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Control+Shift+End')
    await page.keyboard.press('Shift+F10')
    return page.getByRole('group', { name: 'Opções da nota', exact: true })
      .getByRole('button', { name: 'Tornar trecho recolhível', exact: true })
  }

  async function setArrows(enabled: boolean) {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Preferências' })
    await dialog.getByRole('searchbox', { name: 'Pesquisar configurações' }).fill('recolher')
    for (const name of ['Expandir ou recolher títulos', 'Expandir ou recolher listas e trechos']) {
      const checkbox = dialog.getByRole('checkbox', { name, exact: true })
      await expect(checkbox).toBeChecked({ checked: !enabled })
      await checkbox.setChecked(enabled)
    }
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(dialog).toBeHidden()
  }

  await toggle(page, 'Meta', 'Recolher').click()
  await tab('Execução').click()
  const create = await foldCommandFrom('Segunda entrega')
  await create.press('Enter')
  await expect(body).toBeFocused()
  await body.getByRole('button', { name: 'Recolher trecho: Segunda entrega', exact: true }).click()
  await expect(details).toBeHidden()
  await toggle(page, 'Revisão', 'Recolher').click()
  await setArrows(false)
  await expect(second).toBeVisible()
  await expect(details).toBeVisible()
  await expect(arrows).toHaveCount(0)
  await tab('Planejamento').click()
  await expect(first).toBeVisible()
  await expect(arrows).toHaveCount(0)

  await page.reload()
  await expect(first).toBeVisible()
  await expect(arrows).toHaveCount(0)
  const disabled = await foldCommandFrom('Sexta-feira')
  await expect(disabled).toBeDisabled()
  await expect(disabled).toHaveAttribute('title', /Preferências/)
  await page.keyboard.press('Escape')
  await setArrows(true)
  await expect(toggle(page, 'Meta', 'Expandir')).toBeVisible()
  await expect(first).toBeHidden()
  await expect(toggle(page, 'Prazo', 'Recolher')).toBeVisible()
  await tab('Execução').click()
  await expect(toggle(page, 'Revisão', 'Expandir')).toBeVisible()
  await expect(second).toBeHidden()
  await toggle(page, 'Revisão', 'Expandir').click()
  await expect(body.getByRole('button', { name: 'Expandir trecho: Segunda entrega', exact: true })).toBeVisible()
  await expect(details).toBeHidden()
})
