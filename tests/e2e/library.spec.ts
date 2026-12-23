import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect, launch } from './studyFixture'
import { treeRow, childNames, trashViaContextMenu } from './tree'

test('os botões de criação mostram só os ícones e mantêm a área de clique ao estreitar o painel', async ({ page }) => {
  const panel = page.getByRole('complementary', { name: 'Cadernos' })
  const note = panel.getByRole('button', { name: 'Nova nota', exact: true })
  const notebook = panel.getByRole('button', { name: 'Novo caderno', exact: true })
  async function checkButtons() {
    await expect(note).toHaveAttribute('title', 'Criar nota em Estudos › Direito › Constitucional')
    await expect(notebook).toHaveAttribute('title', 'Criar caderno em Estudos › Direito › Constitucional')
    for (const button of [note, notebook]) {
      await expect(button).toHaveText('', { useInnerText: true })
      await expect(button).toHaveCSS('width', '36px')
      await expect(button).toHaveCSS('height', '36px')
      const icon = button.locator('svg')
      await expect(icon).toHaveCSS('width', '22px')
      await expect(icon).toHaveCSS('height', '22px')
      await expect(icon).toBeInViewport({ ratio: 1 })
    }
  }
  await checkButtons()
  // Only the two straight lines form the plus. The paper and fold keep the icon's stroke.
  const strokes = await note.locator('svg').evaluate(icon => [...icon.querySelectorAll('path')].map(path => {
    const { width, height } = path.getBBox()
    return [width && height ? 'paper' : 'plus', getComputedStyle(path).strokeWidth]
  }))
  expect(strokes).toEqual([['paper', '1.7px'], ['paper', '1.7px'], ['plus', '2px'], ['plus', '2px']])
  await page.evaluate(() => window.desktop.setPreferences({ panelWidth: 170 }))
  await page.reload()
  await expect(panel).toHaveCSS('width', '170px')
  await checkButtons()
  await notebook.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Novo caderno' })).toBeVisible()
})

test('os títulos mantêm a largura no hover e os menus continuam disponíveis pelo teclado e na barra de abas', async ({ page }) => {
  const folder = 'Caderno de planejamento e acompanhamento de projetos'
  const note = 'Anotações da reunião de acompanhamento de projetos'
  await page.evaluate(async ({ folder, note }) => {
    const api = window.desktop
    const parent = await api.create('notebook', null, folder)
    await api.create('page', parent.id, note)
  }, { folder, note })
  await page.reload()
  const menu = page.getByRole('group', { name: 'item', exact: true })
  for (const name of [folder, note]) {
    const row = treeRow(page, name)
    const width = () => row.locator('.tree-name').evaluate(el => el.clientWidth)
    const initial = await width()
    await row.hover()
    await row.focus()
    expect(await width()).toBe(initial)
    await expect(row.getByRole('button', { name: /^Opções de/ })).toHaveCount(0)
    await row.press('Shift+F10')
    await expect(menu.getByRole('button', { name: 'Renomear' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(row).toBeFocused()
  }
  await page.getByRole('button', { name: 'Recolher painel', exact: true }).click()
  await page.getByRole('button', { name: 'Opções da nota', exact: true }).click()
  await expect(menu.getByRole('button', { name: 'Copiar link da nota' })).toBeVisible()
})

test('cria, renomeia, arrasta e envia uma página à lixeira pelo menu', async ({ page }) => {
  const row = (name: string) => treeRow(page, name)
  const dialog = page.getByRole('dialog')
  await page.getByRole('button', { name: 'Novo caderno', exact: true }).click()
  await dialog.getByLabel('Nome').fill('Pesquisa')
  await dialog.getByRole('button', { name: 'Criar' }).click()
  await expect(row('Pesquisa')).toBeVisible()
  expect(await childNames(page, 'Constitucional')).toContain('Pesquisa')
  await expect(row('Pesquisa')).not.toHaveAttribute('aria-expanded')
  await page.getByRole('button', { name: 'Nova nota', exact: true }).click()
  const title = row('Untitled').getByRole('textbox', { name: 'Nome da nova nota' })
  await expect(title).toBeFocused()
  await expect(row('Pesquisa').getByRole('button', { name: 'Recolher Pesquisa' })).toBeVisible()
  await page.keyboard.insertText('Apontamentos')
  await expect(title).toHaveValue('Apontamentos')
  await title.press('Enter')
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.fill('Conclusões da pesquisa')
  await row('Apontamentos').click({ button: 'right' })
  await page.getByRole('button', { name: 'Renomear', exact: true }).click()
  await dialog.getByLabel('Nome').fill('Conclusões')
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  const initial = await page.evaluate(
    async () => (await window.desktop.list()).find((n) => n.name === 'Conclusões')!.id,
  )
  await row('Conclusões').dragTo(row('Projetos'))
  await expect
    .poll(() =>
      page.evaluate(async (id) => {
        const nodes = await window.desktop.list()
        return nodes.find((n) => n.id === nodes.find((n) => n.id === id)?.parentId)?.name
      }, initial),
    )
    .toBe('Projetos')
  await expect(row('Pesquisa')).not.toHaveAttribute('aria-expanded')
  await expect(row('Pesquisa').getByRole('button', { name: /^(Expandir|Recolher) Pesquisa$/ })).toHaveCount(0)
  await expect(editor).toHaveText('Conclusões da pesquisa')
  await row('Conclusões').dragTo(row('ArcoVerde'), { targetPosition: { x: 75, y: 3 } })
  await expect.poll(() => childNames(page, 'Projetos')).toEqual(['Conclusões', 'ArcoVerde'])
  await row('Conclusões').press('Delete')
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => childNames(page, 'Projetos')).toContain('Conclusões')
  await trashViaContextMenu(page, 'Conclusões')
  await expect(dialog).toHaveCount(0)
  await expect(row('Conclusões')).toHaveCount(0)
})

test('cria uma página por clique e deixa o último nome em edição na árvore', async ({ page }) => {
  await treeRow(page, 'Informática').click()
  await page.getByRole('button', { name: 'Criar nota', exact: true }).click()
  const tree = page.getByRole('tree')
  const field = tree.getByRole('textbox', { name: 'Nome da nova nota' })
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('Untitled')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await field.fill('Primeira nota')

  // The three clicks go to Electron before the first creation needs to finish.
  await page.getByRole('button', { name: 'Nova nota', exact: true }).click({ clickCount: 3 })
  const names = ['Primeira nota', 'Untitled', 'Untitled', 'Untitled']
  await expect.poll(() => childNames(page, 'Informática')).toEqual(names)
  const active = tree.locator('[aria-current="page"]')
  const rows = treeRow(page, 'Untitled')
  await expect(rows).toHaveCount(3)
  await expect(rows.last()).toHaveAttribute('aria-current', 'page')
  await expect(rows.last().getByRole('textbox')).toBeFocused()
  const ids = await rows.evaluateAll(elements => elements.map(el => el.getAttribute('data-id')))
  expect(new Set(ids).size).toBe(3)
  const id = ids.at(-1)!
  await field.press('Delete')
  await expect(field).toHaveValue('')
  await field.fill('Nome descartado')
  await field.press('Escape')
  await expect(field).toHaveCount(0)
  await expect(active).toHaveAccessibleName('Untitled')
  await expect(active).toHaveAttribute('aria-selected', 'true')
  await page.reload()
  await expect(active).toHaveAttribute('data-id', id)
  expect(await childNames(page, 'Informática')).toEqual(names)
  await expect(rows).toHaveCount(3)
})

test('os menus revelam o nome da nova página mesmo com o painel ou o caderno recolhido', async ({
  page, app, dataDir,
}) => {
  await page.getByRole('button', { name: 'Recolher tudo' }).click()
  await treeRow(page, 'Projetos').click({ button: 'right' })
  await page.getByRole('group', { name: 'item', exact: true })
    .getByRole('button', { name: 'Nova nota', exact: true }).click()
  const field = page.getByRole('tree').getByRole('textbox', { name: 'Nome da nova nota' })
  await expect(field).toBeFocused()
  await field.fill('  ')
  await field.press('Enter')
  await expect(field).toHaveCount(0)
  await expect(treeRow(page, 'Untitled')).toBeVisible()
  expect(await childNames(page, 'Projetos')).toEqual(['ArcoVerde', 'Untitled'])
  await treeRow(page, 'Projetos').getByRole('button', { name: 'Recolher Projetos' }).click()
  await expect(treeRow(page, 'Untitled')).toHaveCount(0)
  await page.getByRole('button', { name: 'Recolher painel' }).click()
  await page.getByRole('button', { name: 'Arquivo', exact: true }).click()
  await page.getByRole('group', { name: 'Arquivo', exact: true })
    .getByRole('button', { name: 'Nova nota', exact: true }).click()
  await expect(field).toBeFocused()
  await field.fill('Nome antes de fechar')
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed
  const next = await launch(dataDir)
  try {
    const win = await next.firstWindow()
    await expect(treeRow(win, 'Nome antes de fechar')).toHaveAttribute('aria-current', 'page')
    expect(await childNames(win, 'Projetos')).toEqual(['ArcoVerde', 'Untitled', 'Nome antes de fechar'])
  } finally {
    await next.close()
  }
})

test('fechamento normal grava a última edição e restaura preferências em outro processo', async ({
  app,
  page,
  dataDir,
}) => {
  await page.getByRole('button', { name: 'Usar tema claro' }).click()
  await page.getByRole('button', { name: 'Recolher painel' }).click()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.fill('Palavra. Outra palavra. Palavra final.')
  await page.keyboard.press('Control+f')
  await page.getByRole('search').getByRole('textbox', { name: 'Pesquisar', exact: true }).fill('palavra')
  await expect(page.getByRole('search')).toContainText('1 de 3')
  await page.getByRole('button', { name: 'Próximo resultado' }).click()
  await expect(page.getByRole('search')).toContainText('2 de 3')
  await page.getByRole('button', { name: 'Fechar pesquisa' }).click()
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText(' Revisão antes de fechar.')
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed
  const next = await launch(dataDir)
  try {
    const window = await next.firstWindow()
    await expect(window.getByRole('textbox', { name: 'Conteúdo da nota' })).toContainText(
      'Revisão antes de fechar.',
    )
    await expect(window.getByRole('button', { name: 'Usar tema escuro' })).toBeVisible()
    await expect(window.getByRole('button', { name: 'Mostrar cadernos' })).toBeVisible()
  } finally {
    await next.close()
  }
})

test('interface inicial carrega localmente e exibe a paleta com dez cores', async ({
  page,
}, testInfo) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor.locator('h1')).toHaveText('Direitos fundamentais')
  await page.screenshot({ path: testInfo.outputPath('folio-dark.png') })
  await page.getByRole('button', { name: 'Cores do marca-texto' }).click()
  await expect(page.locator('.swatches button')).toHaveCount(10)
  expect(
    await page.evaluate(() => ({
      node: typeof Reflect.get(window, 'require'),
      process: typeof Reflect.get(window, 'process'),
      bridge: typeof window.desktop.list,
    })),
  ).toEqual({ node: 'undefined', process: 'undefined', bridge: 'function' })
})

async function holdTreeDrag(page: Page, source: string, target: string) {
  const start = (await treeRow(page, source).boundingBox())!
  const end = (await treeRow(page, target).boundingBox())!
  const x = Math.round(end.x + 100), y = Math.round(end.y + end.height / 2)
  await page.mouse.move(start.x + 100, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(start.x + 115, start.y + start.height / 2, { steps: 3 })
  await page.mouse.move(x, y, { steps: 5 })
  return { x, y }
}

test('arraste sinaliza ciclo, expande o destino em hover e permite rolar a raiz pela roda', async ({ page }) => {
  await page.evaluate(async () => {
    for (let n = 0; n < 40; n++) await window.desktop.create('notebook', null, 'Pesquisa ' + n)
  })
  await page.reload()
  const tree = page.getByRole('tree')
  const row = (name: string) => treeRow(page, name)
  await row('Projetos').getByRole('button', { name: 'Recolher Projetos' }).click()
  await expect(row('Projetos')).toHaveAttribute('aria-expanded', 'false')
  const feedback = page.locator('.drop-hint, .tree-drag-preview')
  await holdTreeDrag(page, 'Estudos', 'Direito')
  await expect(row('Direito')).toHaveClass(/invalid/)
  await expect(page.locator('.drop-hint')).toContainText('circular')
  await page.keyboard.press('Escape')
  await expect(row('Direito')).not.toHaveClass(/invalid/)
  await expect(feedback).toHaveCount(0)
  await page.mouse.up()
  await holdTreeDrag(page, 'Artigo 5º', 'Projetos')
  await expect(row('Projetos')).toHaveClass(/inside/)
  await expect(row('Projetos')).toHaveAttribute('aria-expanded', 'true')
  await page.mouse.wheel(0, 90)
  await expect.poll(() => tree.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(feedback).toHaveCount(0)
  expect(await childNames(page, 'Constitucional')).toEqual(['Artigo 5º'])
})

test('a linha não pisca ao entrar no caderno fechado e a soltura rápida na borda insere depois do ramo', async ({ page }) => {
  const folder = treeRow(page, 'Direito')
  await folder.getByRole('button', { name: 'Recolher Direito' }).click()
  const source = (await treeRow(page, 'ArcoVerde').boundingBox())!
  const target = (await folder.boundingBox())!
  const x = target.x + 85, edge = target.y + target.height - 3
  const hint = page.locator('.drop-hint')
  const line = page.locator('.tree-insertion')
  // Capture the first style before Playwright's round trip, then hold the visual
  // delay so a slow runner can still exercise both crossing and releasing early.
  const initial = await folder.evaluateHandle(row => {
    const branch = row.parentElement!
    const samples: string[] = []
    const observer = new MutationObserver(() => {
      const marker = branch.querySelector(':scope > .tree-insertion.below')
      if (!marker) return
      samples.push(getComputedStyle(marker).visibility)
      for (const animation of marker.getAnimations()) animation.pause()
      if (samples.length === 2) observer.disconnect()
    })
    observer.observe(branch, { childList: true })
    return samples
  })
  await page.mouse.move(source.x + 85, source.y + source.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, edge)
  await expect(hint).toContainText('Depois de Direito')
  await page.mouse.move(x, target.y + target.height / 2)
  await expect(folder).toHaveClass(/inside/)
  await expect(folder).toHaveCSS('outline-style', 'solid')
  await expect(hint).toContainText('Dentro de Direito')
  await expect(line).toHaveCount(0)

  await page.mouse.move(x, edge)
  await expect(hint).toContainText('Depois de Direito')
  expect(await initial.jsonValue()).toEqual(['hidden', 'hidden'])
  await expect(line).toHaveCSS('visibility', 'hidden')
  await page.mouse.up()
  await expect.poll(() => childNames(page, 'Estudos')).toEqual(['Direito', 'ArcoVerde', 'Informática'])
})

for (const [parent, first] of [['Estudos', 'Direito'], ['Direito', 'Constitucional'], ['Constitucional', 'Artigo 5º']]) {
  test('a divisa entre ' + parent + ' e ' + first + ' mantém a primeira posição dentro do caderno', async ({ page }) => {
    const row = (name: string) => treeRow(page, name)
    const before = await childNames(page, parent)
    const source = (await row('ArcoVerde').boundingBox())!
    const folder = (await row(parent).boundingBox())!
    const child = (await row(first).boundingBox())!
    const hint = page.locator('.drop-hint')
    expect(folder.y + folder.height).toBeCloseTo(child.y, 1)
    await page.mouse.move(source.x + 85, source.y + source.height / 2)
    await page.mouse.down()
    // Cross in both directions, including the rounded corners of the rows.
    for (const x of [child.x + 85, child.x + 1, child.x + child.width - 1]) {
      for (const offset of [3, 0, -1, -5]) {
        await page.mouse.move(x, child.y + offset)
        await expect(hint).toContainText('Antes de ' + first)
        await expect(hint).toContainText('posição 1')
      }
      await page.mouse.move(x, folder.y + folder.height / 2)
      await expect(hint).toContainText('Dentro de ' + parent)
      await expect(row(parent)).toHaveClass(/inside/)
    }
    await page.mouse.move(child.x + 85, child.y - 3)
    const line = page.locator('.tree-insertion.above')
    await expect(line).toBeVisible()
    expect((await line.boundingBox())!.y).toBeCloseTo(child.y, 1)
    await page.mouse.up()
    await expect.poll(() => childNames(page, parent)).toEqual(['ArcoVerde', ...before])
    await expect(page.locator('.library-notices')).not.toContainText('para o fim')
    await page.reload()
    expect(await childNames(page, parent)).toEqual(['ArcoVerde', ...before])
  })
}

test('o topo do irmão seguinte permite inserir depois do ramo expandido', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const items = await api.list()
    const studies = items.find(node => node.name === 'Estudos')!.id
    const projects = items.find(node => node.name === 'Projetos')!.id
    await api.create('page', studies, 'Rascunho')
    await api.create('page', studies, 'Revisão')
    await api.create('page', projects, 'Entrega')
  })
  await page.reload()
  const row = (name: string) => treeRow(page, name)
  const first = (await row('Rascunho').boundingBox())!
  const target = (await row('Informática').boundingBox())!
  await page.mouse.move(first.x + 85, first.y + first.height / 2)
  await page.mouse.down()
  await page.mouse.move(first.x + 98, first.y + first.height / 2, { steps: 3 })
  await page.mouse.move(target.x + 85, target.y + 3, { steps: 4 })
  await page.mouse.move(target.x + 86, target.y + 3)
  const line = page.locator('.tree-insertion.above')
  await expect(line).toBeVisible()
  await expect(page.locator('.drop-hint')).toContainText('Antes de Informática')
  const marker = (await line.boundingBox())!
  const last = (await row('Administrativo').boundingBox())!
  expect(marker.y).toBeCloseTo(last.y + last.height, 0)
  await page.mouse.up()
  await expect.poll(() => childNames(page, 'Estudos')).toEqual(['Direito', 'Rascunho', 'Informática', 'Revisão'])

  await row('Rascunho').click()
  await row('Revisão').click({ modifiers: ['Control', 'Shift'] })
  await row('Rascunho').dragTo(row('Entrega'), { targetPosition: { x: 80, y: 3 } })
  const confirm = page.getByRole('dialog', { name: 'Confirmar movimentação' })
  await confirm.getByRole('button', { name: 'Mover', exact: true }).click()
  await expect.poll(() => childNames(page, 'Projetos')).toEqual(['ArcoVerde', 'Rascunho', 'Revisão', 'Entrega'])
  expect(await childNames(page, 'Estudos')).toEqual(['Direito', 'Informática'])
})

test('a prévia de arraste deixa o ponteiro livre e resume uma seleção múltipla', async ({ page }) => {
  const name = 'Referências bibliográficas para o projeto de organização das notas de pesquisa'
  await page.evaluate(async name => {
    const items = await window.desktop.list()
    await window.desktop.rename(items.find(item => item.name === 'Informática')!.id, name)
  }, name)
  await page.reload()

  const preview = page.locator('body > .tree-drag-preview')
  const label = preview.locator(':scope > span')
  async function checkPreview(source: string, target: string, title: string) {
    const { x, y } = await holdTreeDrag(page, source, target)
    await expect(label).toBeVisible()
    await expect(label).toHaveText(title)
    const bounds = (await preview.boundingBox())!
    const caption = (await label.boundingBox())!
    expect(bounds.width).toBeGreaterThan(0)
    expect(bounds.width).toBeLessThanOrEqual(180)
    expect(caption.x - x).toBeGreaterThan(0)
    expect(caption.y - y).toBeGreaterThan(0)
    await page.mouse.up()
    await expect(preview).toHaveCount(0)
  }

  await checkPreview(name, 'Projetos', name)
  await expect.poll(() => childNames(page, 'Projetos')).toContain(name)
  await treeRow(page, name).click()
  await treeRow(page, 'ArcoVerde').click({ modifiers: ['Control', 'Shift'] })
  await checkPreview('ArcoVerde', 'Estudos', '2 itens')
  await expect(page.getByRole('dialog', { name: 'Confirmar movimentação' })).toBeVisible()
})

test('o nome seleciona e abre a página local; só a seta alterna a árvore', async ({
  page,
  app,
  dataDir,
}) => {
  const ids = await page.evaluate(async () => {
    const api = window.desktop
    const lab = await api.create('notebook', null, 'Laboratório')
    const branch = await api.create('notebook', lab.id, 'Experimentos')
    await api.create('page', branch.id, 'Teste', 'Conteúdo do subcaderno')
    await api.create('page', lab.id, 'Introdução', 'Primeira página direta')
    const results = await api.create('page', lab.id, 'Resultados', 'Resultados guardados')
    return { branch: branch.id, results: results.id }
  })
  await page.reload()
  const row = (name: string) => treeRow(page, name)
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const lab = row('Laboratório')
  await expect(lab).toHaveAttribute('aria-expanded', 'false')
  await lab.click()
  await expect(editor).toHaveText('Primeira página direta')
  await expect(lab).toHaveAttribute('aria-selected', 'true')
  await expect(lab).toHaveAttribute('aria-expanded', 'false')
  await expect(row('Resultados')).toHaveCount(0)
  await lab.getByRole('button', { name: 'Expandir Laboratório' }).click()
  await expect(editor).toHaveText('Primeira página direta')
  await expect(lab).toHaveAttribute('aria-expanded', 'true')
  await row('Resultados').click()
  await expect(editor).toHaveText('Resultados guardados')
  await row('Experimentos').click()
  await expect(editor).toHaveText('Conteúdo do subcaderno')
  await row('Experimentos').press('ArrowRight')
  await expect(row('Teste')).toBeVisible()
  await row('Experimentos').getByRole('button', { name: 'Recolher Experimentos' }).click()
  await expect(row('Teste')).toHaveCount(0)
  await expect(row('Experimentos')).toHaveAttribute('aria-expanded', 'false')
  await row('Experimentos').press('ArrowLeft')
  await expect(lab).toBeFocused()
  await expect(editor).toHaveText('Conteúdo do subcaderno')
  await expect(row('Resultados')).toBeVisible()
  await expect(row('ArcoVerde')).toBeVisible()
  await lab.click()
  await expect(editor).toHaveText('Resultados guardados')
  await expect(lab).toHaveAttribute('aria-expanded', 'true')
  await row('Informática').click()
  await expect(row('Informática')).toHaveAttribute('aria-selected', 'true')
  await expect(row('Informática').getByRole('button', { name: /Expandir|Recolher/ })).toHaveCount(0)
  await expect(editor).toHaveCount(0)
  await expect(page.getByText('Nenhuma nota neste caderno', { exact: true })).toBeVisible()
  await lab.getByRole('button', { name: 'Recolher Laboratório' }).click()
  await expect(row('Informática')).toHaveAttribute('aria-selected', 'true')
  await expect(editor).toHaveCount(0)
  await row('Projetos').click()
  await expect(editor.locator('h1')).toHaveText('ArcoVerde')

  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed
  const next = await launch(dataDir)
  try {
    const win = await next.firstWindow()
    const reopened = treeRow(win, 'Laboratório')
    const content = win.getByRole('textbox', { name: 'Conteúdo da nota' })
    await expect(content.locator('h1')).toHaveText('ArcoVerde')
    await reopened.click()
    await expect(reopened).toHaveAttribute('aria-expanded', 'false')
    await expect(content).toHaveText('Resultados guardados')
    await reopened.press('ArrowRight')
    await expect(treeRow(win, 'Experimentos')).toHaveAttribute('aria-expanded', 'false')
    await expect(treeRow(win, 'Teste')).toHaveCount(0)
    // Simulate a remembered page that moved to another notebook.
    await win.evaluate(async ({ results, branch }) => {
      await window.desktop.move(results, branch, 1)
    }, ids)
    await win.reload()
    await reopened.click()
    await expect(content).toHaveText('Primeira página direta')
  } finally {
    await next.close()
  }
})

test('Shift estende e reduz o intervalo na ordem visível, inclusive pelo teclado', async ({ page }) => {
  const row = (name: string) => treeRow(page, name)
  const selectedNames = () => page.getByRole('treeitem', { selected: true })
    .evaluateAll((rows) => rows.map((element) => element.getAttribute('aria-label')))
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await row('Artigo 5º').click()
  await row('Projetos').click({ modifiers: ['Shift'] })
  expect(await selectedNames()).toEqual(['Artigo 5º', 'Administrativo', 'Informática', 'Projetos'])
  await row('Projetos').press('Shift+ArrowUp')
  expect(await selectedNames()).toEqual(['Artigo 5º', 'Administrativo', 'Informática'])
  await row('Direito').click({ modifiers: ['Shift'] })
  expect(await selectedNames()).toEqual(['Direito', 'Constitucional', 'Artigo 5º'])
  await expect(editor.getByRole('heading', { name: 'Direitos fundamentais' })).toBeVisible()

  await row('Direito').getByRole('button', { name: 'Recolher Direito' }).click()
  await row('Estudos').click()
  await row('Informática').click({ modifiers: ['Shift'] })
  expect(await selectedNames()).toEqual(['Estudos', 'Direito', 'Informática'])
  await row('Direito').click({ modifiers: ['Control', 'Shift'] })
  expect(await selectedNames()).toEqual(['Estudos', 'Informática'])
})

test('a página aberta mantém um indicador próprio ao selecionar cadernos', async ({ page }) => {
  const article = treeRow(page, 'Artigo 5º')
  const folder = treeRow(page, 'Constitucional')
  await folder.click()
  await page.getByRole('button', { name: 'Arquivo', exact: true }).hover()
  await expect(folder).toHaveAttribute('aria-selected', 'true')
  await expect(article).toHaveAttribute('aria-current', 'page')
  await expect(article).toHaveAttribute('aria-selected', 'false')
  const activeFill = await article.evaluate((row) => getComputedStyle(row).backgroundColor)
  expect(activeFill).not.toBe('rgba(0, 0, 0, 0)')
  expect(await folder.evaluate((row) => getComputedStyle(row).backgroundColor)).not.toBe(activeFill)
  expect(await article.evaluate((row) => getComputedStyle(row, '::after').content)).toBe('""')
  expect(await folder.evaluate((row) => getComputedStyle(row, '::after').content)).toBe('none')
  await article.click({ modifiers: ['Shift'] })
  await expect(article).toHaveAttribute('aria-selected', 'true')
  await expect(folder).toHaveAttribute('aria-selected', 'true')
  await expect(article).toHaveAttribute('aria-current', 'page')
})

test('Ctrl+Shift+clique permite mover e enviar subárvores juntas à lixeira com confirmação', async ({
  page,
  dataDir,
}) => {
  const row = (name: string) => treeRow(page, name)
  const selected = page.getByRole('treeitem', { selected: true })
  const dialog = page.getByRole('dialog')
  const initial = await page.evaluate(() => window.desktop.list())
  const article = initial.find((n) => n.name === 'Artigo 5º')!
  await row('Informática').click()
  await row('Direito').click({ modifiers: ['Control', 'Shift'] })
  await row('Constitucional').click({ modifiers: ['Control', 'Shift'] })
  await expect(selected).toHaveCount(3)
  // Editing a selection of notebooks keeps the current document open.
  await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' })).toHaveCount(0)
  await row('Constitucional').click({ modifiers: ['Control', 'Shift'] })
  await expect(selected).toHaveCount(2)
  await expect(row('Direito')).toHaveAttribute('aria-selected', 'true')
  await row('Constitucional').click({ modifiers: ['Control', 'Shift'] })
  await expect(selected).toHaveCount(3)
  await row('Direito').press('Delete')
  await expect(dialog).toHaveCount(0)
  expect(await page.evaluate(() => window.desktop.list())).toEqual(initial)

  await row('Direito').click({ button: 'right' })
  await page.getByRole('button', { name: /Mover para/ }).click()
  const destination = dialog.getByLabel('Caderno de destino')
  await expect(
    destination.getByRole('option', { name: /Direito|Constitucional|Informática/ }),
  ).toHaveCount(0)
  await destination.selectOption({ label: 'Projetos' })
  await dialog.getByRole('button', { name: 'Mover', exact: true }).click()
  const confirmation = page.getByRole('dialog', { name: 'Confirmar movimentação' })
  await expect(confirmation).toContainText('Projetos')
  await expect(confirmation).toContainText('Outro item selecionado já acompanha seu caderno.')
  await expect(confirmation.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  expect(await page.evaluate(() => window.desktop.list())).toEqual(initial)
  await confirmation.getByRole('button', { name: 'Mover', exact: true }).click()
  await expect.poll(() => childNames(page, 'Projetos')).toEqual(['ArcoVerde', 'Direito', 'Informática'])
  expect(await childNames(page, 'Direito')).toEqual(['Constitucional', 'Administrativo'])
  expect(await childNames(page, 'Constitucional')).toEqual(['Artigo 5º'])

  // Opening the context menu from the keyboard preserves the group.
  const projects = row('Projetos')
  if ((await projects.getAttribute('aria-expanded')) === 'false') {
    await projects.getByRole('button', { name: 'Expandir Projetos' }).click()
  }
  await row('Artigo 5º').click()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const lastEdit = 'Direitos fundamentais — revisão final'
  await editor.fill(lastEdit)
  await row('Artigo 5º').click({ modifiers: ['Control', 'Shift'] })
  await row('Direito').click({ modifiers: ['Control', 'Shift'] })
  await row('Informática').click({ modifiers: ['Control', 'Shift'] })
  await expect(selected).toHaveCount(2)
  await expect(editor).toHaveText(lastEdit)
  await row('Direito').press('Shift+F10')
  await page.getByRole('button', { name: /Enviar para a lixeira/ }).click()
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  expect(await childNames(page, 'Projetos')).toEqual(['ArcoVerde', 'Direito', 'Informática'])
  await trashViaContextMenu(page, 'Informática')
  await dialog.getByRole('button', { name: 'Enviar para a lixeira', exact: true }).click()
  await expect.poll(() => childNames(page, 'Projetos')).toEqual(['ArcoVerde'])
  const remaining = await page.evaluate(async () => (await window.desktop.list()).map((n) => n.name))
  expect(remaining.sort()).toEqual(['ArcoVerde', 'Estudos', 'Projetos'])
  expect(await readFile(join(dataDir, 'trash', article.id + '.md'), 'utf8')).toContain(lastEdit)
})

test('arraste misto confirma a movimentação e a reordenação e mantém a árvore ao cancelar', async ({
  page,
}) => {
  const row = (name: string) => treeRow(page, name)
  const initial = await page.evaluate(() => window.desktop.list())
  const article = initial.find((item) => item.name === 'Artigo 5º')!
  const content = await page.evaluate((id) => window.desktop.readPage(id), article.id)
  await row('Informática').click()
  await row('Artigo 5º').click({ modifiers: ['Control', 'Shift'] })
  await expect(page.getByRole('treeitem', { selected: true })).toHaveCount(2)

  const move = page.getByRole('dialog', { name: 'Confirmar movimentação' })
  await row('Artigo 5º').dragTo(row('Projetos'))
  await expect(move).toContainText('Artigo 5º')
  await expect(move).toContainText('Informática')
  await expect(move).toContainText('Estudos / Direito / Constitucional')
  await expect(move).toContainText('Projetos')
  await expect(move.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  expect(await page.evaluate(() => window.desktop.list())).toEqual(initial)
  await move.getByRole('button', { name: 'Cancelar' }).click()
  expect(await page.evaluate(() => window.desktop.list())).toEqual(initial)
  await expect(page.getByRole('treeitem', { selected: true })).toHaveCount(2)

  await row('Informática').dragTo(row('Projetos'))
  await move.getByRole('button', { name: 'Mover', exact: true }).click()
  await expect.poll(() => childNames(page, 'Projetos')).toEqual(['ArcoVerde', 'Artigo 5º', 'Informática'])
  expect(await childNames(page, 'Estudos')).toEqual(['Direito'])
  expect(await childNames(page, 'Constitucional')).toEqual([])
  expect(await page.evaluate((id) => window.desktop.readPage(id), article.id)).toEqual(content)

  const projects = row('Projetos')
  if ((await projects.getAttribute('aria-expanded')) === 'false') {
    await projects.getByRole('button', { name: 'Expandir Projetos' }).click()
  }
  await row('Informática').click()
  await row('Artigo 5º').click({ modifiers: ['Control', 'Shift'] })
  await row('Artigo 5º').dragTo(row('ArcoVerde'), { targetPosition: { x: 75, y: 3 } })
  const reorder = page.getByRole('dialog', { name: 'Confirmar reordenação' })
  await expect(reorder).toContainText('Projetos')
  expect(await childNames(page, 'Projetos')).toEqual(['ArcoVerde', 'Artigo 5º', 'Informática'])
  await reorder.getByRole('button', { name: 'Reordenar', exact: true }).click()
  await expect.poll(() => childNames(page, 'Projetos')).toEqual(['Artigo 5º', 'Informática', 'ArcoVerde'])
  await row('Artigo 5º').dragTo(row('ArcoVerde'), { targetPosition: { x: 75, y: 3 } })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await childNames(page, 'Projetos')).toEqual(['Artigo 5º', 'Informática', 'ArcoVerde'])
})

test('um único item move diretamente e a preferência para grupos persiste entre sessões', async ({
  page,
  app,
  dataDir,
}) => {
  await treeRow(page, 'Artigo 5º').click({ button: 'right' })
  await page.getByRole('button', { name: 'Mover para…' }).click()
  const picker = page.getByRole('dialog', { name: 'Mover para', exact: true })
  await picker.getByLabel('Caderno de destino').selectOption({ label: 'Projetos' })
  await picker.getByRole('button', { name: 'Mover', exact: true }).click()
  await expect.poll(() => childNames(page, 'Projetos')).toEqual(['ArcoVerde', 'Artigo 5º'])
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: /^Preferências/ }).click()
  const prefs = page.getByRole('dialog', { name: 'Preferências' })
  const label = 'Pedir confirmação ao mover vários itens'
  await expect(prefs.getByRole('checkbox', { name: label })).toBeChecked()
  await prefs.getByRole('checkbox', { name: label }).uncheck()
  await prefs.getByRole('button', { name: 'Salvar' }).click()
  await expect(prefs).toHaveCount(0)
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed

  const next = await launch(dataDir)
  try {
    const win = await next.firstWindow()
    await win.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await win.getByRole('button', { name: /^Preferências/ }).click()
    const saved = win.getByRole('dialog', { name: 'Preferências' })
    await expect(saved.getByRole('checkbox', { name: label })).not.toBeChecked()
    await saved.getByRole('button', { name: 'Cancelar' }).click()

    await treeRow(win, 'ArcoVerde').click()
    await treeRow(win, 'Administrativo').click({ modifiers: ['Control', 'Shift'] })
    await expect(win.getByRole('treeitem', { selected: true })).toHaveCount(2)
    await treeRow(win, 'ArcoVerde').click({ button: 'right' })
    await win.getByRole('button', { name: 'Mover para…' }).click()
    const destination = win.getByRole('dialog', { name: 'Mover para', exact: true })
    const chooser = destination.getByLabel('Caderno de destino')
    await expect(chooser.getByRole('option', { name: 'Raiz da biblioteca' })).toHaveCount(1)
    await chooser.selectOption({ label: 'Estudos / Informática' })
    await destination.getByRole('button', { name: 'Mover', exact: true }).click()
    await expect.poll(() => childNames(win, 'Informática')).toEqual(['Administrativo', 'ArcoVerde'])
    await expect(win.getByRole('dialog')).toHaveCount(0)
    expect(await childNames(win, 'Projetos')).toEqual(['Artigo 5º'])
  } finally {
    await next.close()
  }
})

test('expandir e recolher tudo inclui ramos ocultos, preserva a seleção e persiste a árvore', async ({
  page,
  app,
  dataDir,
}) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const projects = (await api.list()).find((n) => n.name === 'Projetos')!
    const section = await api.create('notebook', projects.id, 'Entregas')
    const month = await api.create('notebook', section.id, 'Março')
    const timing = await api.create('notebook', month.id, 'Prazos')
    await api.create('page', timing.id, 'Entrega prioritária')
    const notes = await api.create('notebook', null, 'Notas avulsas')
    await api.create('page', notes.id, 'Sumário das notas')
  })
  await page.reload()
  const row = (name: string) => treeRow(page, name)
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await row('Estudos').click({ modifiers: ['Control', 'Shift'] })
  await row('Direito').click({ modifiers: ['Control', 'Shift'] })
  const expandAll = page.getByRole('button', { name: 'Expandir tudo', exact: true })
  const collapseAll = page.getByRole('button', { name: 'Recolher tudo', exact: true })
  await expect(expandAll).toHaveAttribute('title', 'Expandir tudo')
  await expect(expandAll).toHaveText('')
  await expect(expandAll.locator('svg')).toBeVisible()
  await expandAll.click()
  for (const name of ['Estudos', 'Direito', 'Projetos', 'Entregas', 'Março', 'Prazos', 'Notas avulsas']) {
    await expect(row(name)).toHaveAttribute('aria-expanded', 'true')
  }
  await expect(row('Entrega prioritária')).toBeVisible()
  await expect(row('Sumário das notas')).toBeVisible()
  await expect(row('Estudos')).toHaveAttribute('aria-selected', 'true')
  await expect(row('Direito')).toHaveAttribute('aria-selected', 'true')
  await expect(editor.locator('h1')).toHaveText('Direitos fundamentais')
  await expect(collapseAll).toHaveAttribute('title', 'Recolher tudo')
  await expect(collapseAll).toHaveText('')
  await expect(collapseAll.locator('svg')).toBeVisible()
  await collapseAll.click()
  await expect(row('Estudos')).toHaveAttribute('aria-expanded', 'false')
  await expect(row('Projetos')).toHaveAttribute('aria-expanded', 'false')
  await expect(row('Entrega prioritária')).toHaveCount(0)
  await expect(row('Notas avulsas')).toHaveAttribute('aria-expanded', 'false')
  await expect(row('Sumário das notas')).toHaveCount(0)
  await row('Estudos').getByRole('button', { name: 'Expandir Estudos' }).click()
  await expect(row('Direito')).toHaveAttribute('aria-expanded', 'false')
  await expect(row('Direito')).toHaveAttribute('aria-selected', 'true')
  await expect(editor.locator('h1')).toHaveText('Direitos fundamentais')
  // From a mixed state a single click expands the entire tree, including hidden branches.
  await expandAll.click()
  await expect(row('Entrega prioritária')).toBeVisible()
  await expect(row('Sumário das notas')).toBeVisible()
  await expect(row('Direito')).toHaveAttribute('aria-selected', 'true')
  await collapseAll.click()
  await expect(row('Direito')).toHaveCount(0)

  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed
  const next = await launch(dataDir)
  try {
    const win = await next.firstWindow()
    await expect(treeRow(win, 'Estudos')).toHaveAttribute('aria-expanded', 'false')
    await expect(treeRow(win, 'Projetos')).toHaveAttribute('aria-expanded', 'false')
    await expect(treeRow(win, 'Sumário das notas')).toHaveCount(0)
    await expect(win.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('h1')).toHaveText(
      'Direitos fundamentais',
    )
    await treeRow(win, 'Projetos').getByRole('button', { name: 'Expandir Projetos' }).click()
    await expect(treeRow(win, 'Entregas')).toHaveAttribute('aria-expanded', 'false')
    await expect(treeRow(win, 'Março')).toHaveCount(0)
  } finally {
    await next.close()
  }
})

test('o controle global de uma biblioteca sem subcadernos oculta e mostra as páginas das raízes', async ({
  page,
}) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const studies = (await api.list()).find((n) => n.name === 'Estudos')!
    await api.removeMany([studies.id], true)
  })
  await page.reload()
  const row = (name: string) => treeRow(page, name)
  const projects = row('Projetos')
  await expect(projects.getByRole('button', { name: 'Recolher Projetos' })).toBeVisible()
  await projects.press('ArrowRight')
  await expect(row('ArcoVerde')).toBeFocused()
  await row('ArcoVerde').press('ArrowLeft')
  await expect(projects).toBeFocused()
  await projects.press('ArrowLeft')
  await expect(projects.getByRole('button', { name: 'Expandir Projetos' })).toBeVisible()
  await expect(row('ArcoVerde')).toHaveCount(0)
  await projects.getByRole('button', { name: 'Expandir Projetos' }).click()
  await expect(row('ArcoVerde')).toBeVisible()
  await page.getByRole('button', { name: 'Recolher tudo', exact: true }).click()
  await expect(projects).toBeVisible()
  await expect(row('ArcoVerde')).toHaveCount(0)
  await projects.click()
  await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('h1')).toHaveText(
    'ArcoVerde',
  )
  await expect(row('ArcoVerde')).toHaveCount(0)
  await page.getByRole('button', { name: 'Expandir tudo', exact: true }).click()
  await expect(row('ArcoVerde')).toBeVisible()
  await expect(projects).toHaveAttribute('aria-selected', 'true')
  await expect(projects.getByRole('button', { name: 'Recolher Projetos' })).toBeVisible()
})
