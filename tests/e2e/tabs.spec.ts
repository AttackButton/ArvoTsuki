import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, launch, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow, trashViaContextMenu } from './tree'

test('Abrir nota em nova aba evita duplicatas, clique simples reutiliza a ativa e voltar preserva o histórico de edição', async ({
  page,
}) => {
  const { artigo, terceira } = await page.evaluate(async () => {
    const nodes = await window.desktop.list()
    const folder = nodes.find((node) => node.name === 'Projetos')!
    const extra = await window.desktop.create('page', folder.id, 'Terceira', '# Terceira\n')
    return { artigo: nodes.find((node) => node.name === 'Artigo 5º')!.id, terceira: extra.id }
  })
  await page.reload()
  const tabs = page.getByRole('tab')
  const original = page.getByRole('tab', { name: 'Artigo 5º', exact: true })
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(original).toHaveAttribute('aria-selected', 'true')
  await expect(original).toHaveText('Artigo 5º')
  await expect(original).toHaveAttribute('title', 'Estudos › Direito › Constitucional › Artigo 5º')
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText(' texto guardado')
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(tabs).toHaveCount(2)
  const project = page.getByRole('tab', { name: 'ArcoVerde', exact: true })
  await expect(project).toHaveAttribute('aria-selected', 'true')
  expect(
    await page.evaluate(async (id) => (await window.desktop.readPage(id)).markdown, artigo),
  ).toContain('texto guardado')
  await openTreeNoteInNewTab(page, 'Artigo 5º')
  await expect(tabs).toHaveCount(2)
  await expect(original).toHaveAttribute('aria-selected', 'true')
  await editor.focus()
  await page.keyboard.press('Control+z')
  await expect(editor).not.toContainText('texto guardado')
  await page.keyboard.press('Control+y')
  await expect(editor).toContainText('texto guardado')
  await original.press('ArrowRight')
  await expect(project).toHaveAttribute('aria-selected', 'true')
  await treeRow(page, 'Terceira').click()
  await expect(tabs).toHaveCount(2)
  await expect(project).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Terceira', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect
    .poll(() => page.evaluate(async () => (await window.desktop.preferences()).openPageIds))
    .toEqual([artigo, terceira])
})

test('restaura a ordem e a página ativa e lembra o fechamento da última aba', async ({
  page,
  app,
  dataDir,
}) => {
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(page.getByRole('tab')).toHaveCount(2)
  const tab = page.getByRole('tab', { name: 'ArcoVerde', exact: true })
  await expect(tab).toHaveText('ArcoVerde')
  await expect(tab).toHaveAttribute('title', 'Projetos › ArcoVerde')
  const stopped = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await stopped
  const reopened = await launch(dataDir)
  try {
    const win = await reopened.firstWindow()
    await expect(win.getByRole('tab')).toHaveText(['Artigo 5º', 'ArcoVerde'])
    await expect(win.getByRole('tab', { name: 'ArcoVerde' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await win.getByRole('button', { name: 'Fechar aba Projetos / ArcoVerde' }).press('Enter')
    await expect(win.getByRole('tab', { name: 'Artigo 5º' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(win.getByRole('tab', { name: 'Artigo 5º' })).toBeFocused()
    await win.getByRole('button', { name: /Fechar aba .*Artigo 5º/ }).click()
    await expect(win.getByRole('tab')).toHaveCount(0)
    await expect
      .poll(() => win.evaluate(async () => (await window.desktop.preferences()).openPageIds))
      .toEqual([])
    await win.reload()
    await expect(win.getByRole('heading', { name: 'Biblioteca aberta' })).toBeVisible()
    await expect(win.getByRole('tab')).toHaveCount(0)
  } finally {
    await reopened.close()
  }
})

test('recarrega uma revisão externa e mantém a aba ativa quando a gravação entra em conflito', async ({
  page,
  dataDir,
}) => {
  const id = await page.evaluate(async () => (await window.desktop.preferences()).lastPageId!)
  const path = join(dataDir, 'pages', id + '.md')
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(page.getByRole('tab')).toHaveCount(2)
  await writeFile(path, '# Revisão externa\n')
  const artigo = page.getByRole('tab', { name: /Artigo 5º$/ })
  await artigo.click()
  await expect(page.getByRole('heading', { name: 'Revisão externa' })).toBeVisible()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await writeFile(path, '# Alteração concorrente\n')
  await editor.fill('Minha edição')
  await page.getByRole('button', { name: /Fechar aba .*Artigo 5º/ }).click()
  await expect(page.getByRole('button', { name: 'Salvar cópia' })).toBeVisible()
  await expect(artigo).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab')).toHaveCount(2)
  await page.getByRole('tab', { name: 'ArcoVerde', exact: true }).click()
  await expect(artigo).toHaveAttribute('aria-selected', 'true')
  await expect(editor).toBeEditable()
  await page.getByRole('button', { name: 'Salvar cópia' }).click()
  await expect(page.getByRole('tab', { name: /Artigo 5º \(cópia\)$/ })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(editor).toHaveText('Minha edição')
  expect(await readFile(path, 'utf8')).toBe('# Alteração concorrente\n')
})

test('abas seguem renomeação e excluem as páginas de um caderno enviado à lixeira', async ({
  page,
}) => {
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  const pageRow = treeRow(page, 'ArcoVerde')
  await pageRow.press('F2')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Nome').fill('Rascunho / versão 1')
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  const renamed = page.getByRole('tab', { name: 'Rascunho / versão 1', exact: true })
  await expect(renamed).toHaveAttribute('aria-selected', 'true')
  await expect(renamed).toHaveAttribute('title', 'Projetos › Rascunho / versão 1')
  await trashViaContextMenu(page, 'Projetos')
  await dialog.getByRole('button', { name: 'Enviar para a lixeira', exact: true }).click()
  await expect(page.getByRole('tab')).toHaveCount(1)
  await expect(page.getByRole('tab', { name: /Artigo 5º$/ })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(page.getByRole('heading', { name: 'Direitos fundamentais' })).toBeVisible()
})

test('nomes longos cabem na faixa e uma aba fora da área visível aparece ao ser ativada', async ({
  page,
}) => {
  const names = ['Primeira', 'Segunda', 'Terceira'].map(n => n + ' revisão das matérias de direito constitucional para as provas de concurso')
  await page.evaluate(async (names) => {
    const api = window.desktop
    const current = await api.preferences()
    const parent = (await api.list()).find((node) => node.name === 'Projetos')!
    const folder = await api.create(
      'notebook',
      parent.id,
      'Arquivo de matérias e revisões por período para a preparação das provas',
    )
    for (const name of names) await api.create('page', folder.id, name, name)
    await api.setPreferences({ expanded: [...current.expanded, folder.id] })
  }, names)
  await page.reload()
  await page.setViewportSize({ width: 760, height: 640 })
  for (const name of names) await openTreeNoteInNewTab(page, name)
  const bar = page.getByRole('tablist')
  await expect(bar.getByRole('tab')).toHaveCount(4)
  const last = bar.getByRole('tab', { name: names[2], exact: true })
  await expect(last).toHaveAttribute('aria-selected', 'true')
  await expect(last).toHaveText(names[2])
  await expect(last).toHaveAttribute('title', 'Projetos › Arquivo de matérias e revisões por período para a preparação das provas › ' + names[2])
  const bounds = await last.evaluate((el) => {
    const strip = el.closest('[role="tablist"]')!
    const name = el.querySelector('.tab-name')!
    const rect = el.getBoundingClientRect()
    const area = strip.getBoundingClientRect()
    return {
      clippedName: name.scrollWidth > name.clientWidth,
      hasScroll: strip.scrollWidth > strip.clientWidth,
      visibleTab: rect.left >= area.left - 1 && rect.right <= area.right + 1,
      fitsWindow: document.body.scrollWidth <= window.innerWidth,
    }
  })
  expect(bounds).toEqual({ clippedName: true, hasScroll: true, visibleTab: true, fitsWindow: true })
  await last.press('Home')
  await expect(bar.getByRole('tab', { name: /Artigo 5º$/ })).toHaveAttribute(
    'aria-selected',
    'true',
  )
})

test('voltar à aba recupera o trecho visível e o ponto de edição de um documento longo', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const snapshot = await api.readPage(id)
    const md = Array.from({ length: 120 }, (_, index) => 'Linha de estudo ' + index).join('\n\n')
    await api.savePage(id, md, snapshot.revision)
  })
  await page.reload()
  const line = page.getByRole('textbox', { name: 'Conteúdo da nota' }).getByText('Linha de estudo 65', { exact: true })
  await line.click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  const area = page.locator('.paper-scroll')
  const top = await area.evaluate(el => el.scrollTop)
  expect(top).toBeGreaterThan(200)
  await openTreeNoteInNewTab(page, 'ArcoVerde')
  await expect(area.getByRole('textbox', { name: 'Conteúdo da nota' }).locator('h1')).toHaveText('ArcoVerde')
  await page.getByRole('tab', { name: 'ArcoVerde', exact: true }).press('ArrowLeft')
  await expect(line).toBeInViewport()
  expect(await area.evaluate(el => el.scrollTop)).toBeCloseTo(top, 0)
  await expect(page.getByRole('tab', { name: /Artigo 5º$/ })).toBeFocused()
  await page.getByRole('textbox', { name: 'Conteúdo da nota' }).focus()
  const caret = await page.evaluate(() => {
    const selection = window.getSelection()!
    return { text: selection.anchorNode?.textContent, offset: selection.anchorOffset }
  })
  expect(caret).toEqual({ text: 'Linha de estudo 65', offset: 'Linha de estudo 65'.length - 1 })
})
