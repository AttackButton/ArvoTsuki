import { mkdir, readFile, rename, rmdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow } from './tree'

const original = 'Artigo 5º'
const reference = 'ArcoVerde'
const active = 'Resumo'

for (const { command, remaining } of [
  { command: 'Fechar aba', remaining: [original, 'Apoio', active] },
  { command: 'Fechar outras abas', remaining: [reference] },
  { command: 'Fechar abas à esquerda', remaining: [reference, 'Apoio', active] },
  { command: 'Fechar abas à direita', remaining: [original, reference] },
]) {
  test(`${command} toma como referência a aba clicada mesmo quando outra está ativa`, async ({ page }) => {
    await page.evaluate(async () => {
      const api = window.desktop
      const tree = await api.list()
      const projects = tree.find(item => item.name === 'Projetos')!
      const support = await api.create('page', projects.id, 'Apoio')
      const summary = await api.create('page', projects.id, 'Resumo')
      await api.setPreferences({
        openPageIds: [tree.find(item => item.name === 'Artigo 5º')!.id,
          tree.find(item => item.name === 'ArcoVerde')!.id, support.id, summary.id],
        lastPageId: summary.id,
      })
    })
    await page.reload()
    const tabs = page.getByRole('tab')
    await expect(tabs).toHaveText([original, reference, 'Apoio', active])
    await page.getByRole('tab', { name: reference }).click({ button: 'right' })
    await expect(page.getByRole('tab', { name: active })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('menuitem', { name: command, exact: true }).click()
    await expect(tabs).toHaveText(remaining)
    await expect(page.getByRole('tab', { name: remaining.includes(active) ? active : reference }))
      .toHaveAttribute('aria-selected', 'true')
  })
}

test('fechar todas salva a edição, conserva a faixa vazia e permite escolher entre homônimas após reabrir', async ({ page }) => {
  const edited = await page.evaluate(async () => {
    const api = window.desktop
    const items = await api.list()
    const studies = await api.create('page', items.find(n => n.name === 'Estudos')!.id, 'Revisão', 'Anotações de estudos')
    const projects = await api.create('page', items.find(n => n.name === 'Projetos')!.id, 'Revisão', 'Anotações dos projetos')
    await api.setPreferences({ openPageIds: [studies.id, projects.id], lastPageId: projects.id })
    return projects.id
  })
  await page.reload()
  const tabs = page.getByRole('tab')
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toHaveText('Anotações dos projetos')
  await editor.fill('Última edição dos projetos')
  await tabs.first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Fechar todas as abas', exact: true }).click()
  await expect(tabs).toHaveCount(0)
  expect(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, edited))
    .toContain('Última edição dos projetos')
  await page.evaluate(async () => {
    const api = window.desktop
    const folder = (await api.list()).find(n => n.name === 'Estudos')!
    await api.rename(folder.id, 'Meus estudos')
  })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Biblioteca aberta' })).toBeVisible()
  await expect(tabs).toHaveCount(0)

  await page.getByRole('button', { name: 'Menu de abas', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Abas fechadas recentemente', exact: true }).click()
  const history = page.getByRole('menu', { name: 'Abas fechadas recentemente', exact: true })
  await expect(history.getByRole('menuitem', { name: /Projetos.*Revisão/ })).toBeVisible()
  await history.getByRole('menuitem', { name: /Meus estudos.*Revisão/ }).click()
  await expect(editor).toHaveText('Anotações de estudos')
  await editor.focus()
  await page.keyboard.press('Control+Shift+t')
  await expect(tabs).toHaveText(['Revisão', 'Revisão'])
  await expect(editor).toHaveText('Última edição dos projetos')
  await page.keyboard.press('Control+Shift+t')
  await expect(tabs).toHaveCount(2)
})

test('Ctrl+Shift+T reabre primeiro a aba que estava ativa no lote, inclusive com a faixa vazia', async ({ page }) => {
  await openTreeNoteInNewTab(page, reference)
  const tabs = page.getByRole('tab')
  await expect(tabs).toHaveText([original, reference])
  await page.getByRole('tab', { name: original }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Fechar todas as abas' }).click()
  await expect(tabs).toHaveCount(0)
  await page.keyboard.press('Control+Shift+t')
  await expect(tabs).toHaveText([reference])
  await page.keyboard.press('Control+Shift+t')
  await expect(tabs).toHaveCount(2)
  await expect(page.getByRole('tab', { name: original })).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Control+w')
  await expect(tabs).toHaveText([reference])
  await page.keyboard.press('Control+Shift+t')
  await expect(tabs).toHaveCount(2)
  await expect(page.getByRole('tab', { name: original })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: reference }).click({ button: 'middle' })
  await expect(tabs).toHaveText([original])
  await expect(page.getByRole('tab', { name: original })).toHaveAttribute('aria-selected', 'true')
})

test('o histórico distingue duas páginas Untitled do mesmo caderno pela posição entre as homônimas', async ({ page }) => {
  const secondId = await page.evaluate(async () => {
    const api = window.desktop
    const projects = (await api.list()).find(n => n.name === 'Projetos')!
    const first = await api.create('page', projects.id, 'Untitled', 'Primeiro rascunho')
    const second = await api.create('page', projects.id, 'Untitled', 'Segundo rascunho')
    await api.setPreferences({ openPageIds: [first.id, second.id], lastPageId: first.id })
    return second.id
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toHaveText('Primeiro rascunho')
  await page.getByRole('tab').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Fechar todas as abas' }).click()
  await expect(page.getByRole('tab')).toHaveCount(0)
  await page.getByRole('button', { name: 'Menu de abas' }).click()
  const recent = page.getByRole('menuitem', { name: 'Abas fechadas recentemente' })
  await recent.press('ArrowRight')
  const first = page.getByRole('menuitem', { name: /Projetos.*Untitled \(1\/2\)/ })
  const second = page.getByRole('menuitem', { name: /Projetos.*Untitled \(2\/2\)/ })
  await expect(first).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(recent).toBeFocused()
  await recent.press('Enter')
  await second.press('Enter')
  await expect(editor).toHaveText('Segundo rascunho')
  await expect.poll(() => page.evaluate(async () => (await window.desktop.preferences()).lastPageId)).toBe(secondId)
})

test('uma falha ao gravar as preferências permite editar a aba e tentar fechá-la novamente', async ({ page, dataDir }) => {
  await openTreeNoteInNewTab(page, reference)
  const tabs = page.getByRole('tab')
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(tabs).toHaveText([original, reference])
  await expect.poll(() => page.evaluate(async () => (await window.desktop.preferences()).openPageIds?.length)).toBe(2)
  const path = join(dataDir, 'preferences.json')
  const backup = path + '.backup'
  await rename(path, backup)
  try {
    await mkdir(path)
    await editor.press('Control+w')
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(tabs).toHaveText([original, reference])
    await expect(page.getByRole('tab', { name: reference })).toHaveAttribute('aria-selected', 'true')
    await editor.fill('Texto editado após a falha')
  } finally {
    await rmdir(path)
    await rename(backup, path)
  }
  await editor.press('Control+w')
  await expect(tabs).toHaveText([original])
  await page.keyboard.press('Control+Shift+t')
  await expect(editor).toHaveText('Texto editado após a falha')
})

test('fechar um lote mantém todas as abas abertas quando há conflito ao salvar', async ({ page, dataDir }) => {
  await openTreeNoteInNewTab(page, reference)
  const tab = page.getByRole('tab', { name: reference })
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  const id = await page.evaluate(async () => (await window.desktop.list()).find(n => n.name === 'ArcoVerde')!.id)
  const path = join(dataDir, 'pages', id + '.md')
  await writeFile(path, 'Revisão em disco\n')
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.fill('Minha edição')
  await page.getByRole('tab', { name: original }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Fechar todas as abas' }).click()
  await expect(page.getByRole('button', { name: 'Salvar cópia' })).toBeVisible()
  await expect(page.getByRole('tab')).toHaveText([original, reference])
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(editor).toHaveText('Minha edição')
  expect(await readFile(path, 'utf8')).toBe('Revisão em disco\n')
  await page.getByRole('button', { name: 'Salvar cópia' }).click()
  await expect(page.getByRole('tab', { name: 'ArcoVerde (cópia)' })).toHaveAttribute('aria-selected', 'true')
})

test('o menu pelo teclado revela e foca a página de uma aba inativa na árvore recolhida', async ({ page }) => {
  await openTreeNoteInNewTab(page, reference)
  await page.getByRole('button', { name: 'Recolher tudo' }).click()
  await page.getByRole('button', { name: 'Recolher painel' }).click()
  const source = page.getByRole('tab', { name: original })
  await source.press('Shift+F10')
  await expect(page.getByRole('menuitem', { name: 'Fechar abas à esquerda' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(source).toBeFocused()
  await source.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Mostrar nota na árvore' }).press('Enter')
  await expect(treeRow(page, original)).toHaveAttribute('aria-selected', 'true')
  await expect(treeRow(page, original)).toBeFocused()
  await expect(page.getByRole('tab', { name: reference })).toHaveAttribute('aria-selected', 'true')
})

test('a seta para a última nota acessada não desloca as abas durante o duplo clique para revelar a nota', async ({ page }) => {
  await page.evaluate(async ({ original, reference }) => {
    const api = window.desktop
    const items = await api.list()
    const source = items.find(item => item.name === original)!.id
    const target = items.find(item => item.name === reference)!.id
    await api.savePage(source, '[Destino](arvotsuki://note/' + target + ')', (await api.readPage(source)).revision)
    await api.setPreferences({ lastPageId: source, openPageIds: [source, target] })
  }, { original, reference })
  await page.reload()
  const tab = page.getByRole('tab', { name: original })
  const back = page.getByRole('button', { name: 'Voltar à última nota acessada', exact: true })
  await expect(back).toBeVisible()
  await expect(back).toBeDisabled()
  const start = (await tab.boundingBox())!
  await page.getByRole('link', { name: 'Destino' }).click({ modifiers: ['Control'] })
  await expect(back).toBeEnabled()
  await expect(back).toHaveAttribute('title', new RegExp(original))
  await page.getByRole('button', { name: 'Recolher Estudos', exact: true }).click()
  await expect(treeRow(page, original)).toBeHidden()
  const box = (await tab.boundingBox())!
  expect(box.x).toBe(start.x)

  // The second click lands at the same screen position after the active note changes.
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.click(x, y)
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(back).toHaveAttribute('title', new RegExp(reference))
  expect((await tab.boundingBox())!.x).toBe(start.x)
  await page.mouse.click(x, y, { clickCount: 2 })
  await expect(treeRow(page, original)).toBeInViewport()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab')).toHaveText([original, reference])
})

test('o duplo clique na aba revela a nota no painel recolhido e conserva a seleção múltipla', async ({ page }) => {
  await openTreeNoteInNewTab(page, reference)
  const row = treeRow(page, original)
  await row.click({ modifiers: ['Control'] })
  await expect(page.getByRole('treeitem', { selected: true })).toHaveCount(2)
  await page.getByRole('button', { name: 'Recolher Estudos', exact: true }).click()
  await expect(row).toBeHidden()
  await page.getByRole('button', { name: 'Recolher painel' }).click()
  await expect(page.getByRole('tree')).toBeHidden()

  const tab = page.getByRole('tab', { name: original })
  await tab.dblclick()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(row).toBeInViewport()
  await expect(row).toHaveAttribute('aria-current', 'page')
  await expect(row).toHaveAttribute('aria-selected', 'true')
  await expect(treeRow(page, reference)).toHaveAttribute('aria-selected', 'true')
})

test('com cores forçadas, duplo clique e menu realçam a nota sem mudar de aba ou deixar contornos antigos', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'no-preference' })
  await openTreeNoteInNewTab(page, reference)
  const tab = page.getByRole('tab', { name: reference })
  const row = treeRow(page, reference)
  const other = treeRow(page, original)
  const border = (item: typeof row) => item.evaluate(el => getComputedStyle(el, '::before').borderTopWidth)
  await expect(row).toHaveAttribute('aria-selected', 'true')
  const before = await row.boundingBox()
  await tab.dblclick()
  await expect.poll(() => border(row)).toBe('2px')
  expect(await row.boundingBox()).toEqual(before)
  expect(await row.evaluate(el => el.getAnimations().some(a => a.id === 'tree-reveal'))).toBe(false)

  await page.getByRole('tab', { name: original }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Mostrar nota na árvore' }).click()
  await expect(other).toBeFocused()
  expect(await border(other)).toBe('2px')
  expect(await border(row)).toBe('0px')
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => border(other)).toBe('0px')
})

test('Renomear usa a nota da aba apontada e respeita sua proteção mesmo quando outra está ativa', async ({ page }) => {
  const protectedTab = page.getByRole('tab', { name: original })
  await page.getByRole('button', { name: 'Modo somente leitura', exact: true }).click()
  await expect(protectedTab).toHaveAccessibleDescription('Somente leitura')
  await treeRow(page, reference).click({ button: 'middle' })
  await page.getByRole('tab', { name: reference }).click({ button: 'right' })
  const rename = page.getByRole('menuitem', { name: 'Renomear', exact: true })
  await rename.click()
  const dialog = page.getByRole('dialog', { name: 'Renomear', exact: true })
  await expect(dialog.getByLabel('Nome')).toHaveValue(reference)
  await dialog.getByLabel('Nome').fill('Novo projeto')
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(page.getByRole('tab')).toHaveText([original, 'Novo projeto'])
  await expect(treeRow(page, 'Novo projeto')).toBeVisible()
  await expect(protectedTab).toHaveAttribute('aria-selected', 'true')

  await page.getByRole('tab', { name: 'Novo projeto' }).click()
  await expect(protectedTab).toHaveAttribute('aria-selected', 'false')
  await protectedTab.click({ button: 'right' })
  await expect(rename).toBeDisabled()
})
