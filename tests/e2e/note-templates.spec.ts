import type { Page } from '@playwright/test'
import { expect, launch, test } from './studyFixture'
import { childNames, treeRow } from './tree'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const gallery = (page: Page) => page.getByRole('dialog', { name: 'Templates de notas' })
const galleryAction = (page: Page, name: string) => gallery(page).getByRole('button', { name, exact: true }).click()

async function menu(page: Page, group: string, action: string) {
  await button(page, group).click()
  await page.getByRole('group', { name: group, exact: true }).getByRole('button', { name: action, exact: true }).click()
}

async function saveTemplate(page: Page, name: string, selection = false) {
  await menu(page, 'Arquivo', 'Salvar como template…')
  const save = page.getByRole('dialog', { name: 'Salvar como template' })
  if (selection) await save.getByRole('radio', { name: 'Seleção', exact: true }).check()
  await save.getByRole('textbox', { name: 'Nome do template' }).fill(name)
  await save.getByRole('button', { name: 'Salvar template' }).click()
  await expect(gallery(page)).toBeVisible()
}

async function nameNote(page: Page, name: string) {
  const field = page.getByRole('tree').getByRole('textbox', { name: 'Nome da nova nota' })
  await field.fill(name)
  await field.press('Enter')
  await expect(page.getByRole('tab', { name, exact: true, selected: true })).toBeVisible()
}

test('o padrão do caderno prevalece sobre o global e cada nota é independente após reiniciar', async ({ page, app, dataDir }) => {
  const source = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const original = await api.readPage(id)
    await api.savePage(id, original.markdown + '\n\n| Obra | Página |\n| --- | --- |\n| Manual | 42 |', original.revision)
    await api.updateHeaders((await api.headers()).revision, {
      type: 'page', pageId: id, layout: { fields: [
        { kind: 'name' }, { kind: 'tags' }, { kind: 'text', name: 'Autor', value: 'Ana' },
      ] },
    })
    await api.updateTags((await api.tags()).revision, { type: 'create', path: 'Revisão', pageId: id })
    return { id, original: await api.readPage(id) }
  })
  await page.reload()
  await expect(editor(page).locator('table')).toContainText('Manual')
  await saveTemplate(page, 'Ficha de artigo')
  await expect(gallery(page)).toContainText('Manual')
  await galleryAction(page, 'Padrões')
  await gallery(page).getByRole('combobox', { name: 'Todas as notas' }).selectOption({ label: 'Reunião' })
  await gallery(page).getByRole('combobox', { name: 'Neste caderno' }).selectOption({ label: 'Ficha de artigo' })
  await galleryAction(page, 'Salvar padrões')
  await expect(gallery(page).getByRole('status')).toContainText('Padrões salvos')
  await galleryAction(page, 'Fechar')
  const models = await page.evaluate(() => window.desktop.noteTemplates())

  for (const name of ['Ficha A', 'Ficha B']) {
    await button(page, 'Nova nota').click()
    await nameNote(page, name)
    await expect(editor(page).locator('h1')).toHaveText('Direitos fundamentais')
    await expect(editor(page).locator('ol strong').first()).toHaveText('Direitos individuais')
    await expect(editor(page).locator('ol ul ul')).toContainText('Liberdade religiosa')
    await expect(editor(page).locator('td')).toHaveText(['Manual', '42'])
    await expect(button(page, 'Editar valor de Autor')).toHaveText('Ana')
    await expect(page.getByRole('group', { name: 'Tags da nota' }).getByRole('button', { name: 'Revisão' })).toBeVisible()
  }
  expect(await childNames(page, 'Constitucional')).toEqual(['Artigo 5º', 'Ficha A', 'Ficha B'])
  await treeRow(page, 'Ficha A').click()
  await editor(page).press('Control+Home')
  await page.keyboard.insertText('Editada · ')
  await expect(editor(page).locator('h1')).toHaveText('Editada · Direitos fundamentais')
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed

  const reopened = await launch(dataDir)
  try {
    const win = await reopened.firstWindow()
    await expect(editor(win).locator('h1')).toHaveText('Editada · Direitos fundamentais')
    await treeRow(win, 'Ficha B').click()
    await expect(editor(win).locator('h1')).toHaveText('Direitos fundamentais')
    await expect(editor(win).locator('td')).toHaveText(['Manual', '42'])
    expect(await win.evaluate(id => window.desktop.readPage(id), source.id)).toEqual(source.original)
    expect(await win.evaluate(() => window.desktop.noteTemplates())).toEqual(models)

    await treeRow(win, 'ArcoVerde').click()
    await button(win, 'Nova nota').click()
    await nameNote(win, 'Equipe')
    await expect(editor(win)).toContainText('Participantes')
    await button(win, 'Nova nota a partir de template').click()
    await galleryAction(win, 'Nota em branco')
    await galleryAction(win, 'Criar nota')
    await nameNote(win, 'Avulsa')
    await expect(editor(win)).toHaveText('')
  } finally {
    await reopened.close()
  }
})

test('a escolha avulsa usa o caderno de destino sem depender dos plugins nem mudar a próxima nota', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({ plugins: {
    'notarium-properties': { fingerprint: 'builtin', enabled: false, values: {} },
    'notarium-templates': { fingerprint: 'builtin', enabled: false, values: {} },
  } }))
  await page.reload()
  await treeRow(page, 'ArcoVerde').click()
  await menu(page, 'Arquivo', 'Nova nota a partir de template…')
  await galleryAction(page, 'Resumo de aula')
  await expect(gallery(page)).toContainText('Conceitos principais')
  await galleryAction(page, 'Criar nota')
  await nameNote(page, 'Aula 1')
  await expect(editor(page).locator('strong')).toHaveText('Projetos')
  await expect(editor(page)).not.toContainText('{{data}}')
  await button(page, 'Nova nota').click()
  await nameNote(page, 'Rascunho')
  await expect(editor(page)).toHaveText('')
})

test('criar, renomear e excluir um template preserva as notas já criadas com ele', async ({ page }) => {
  const open = button(page, 'Nova nota a partir de template')
  await open.click()
  await galleryAction(page, 'Novo template')
  const draft = page.getByRole('dialog', { name: 'Novo template' })
  await draft.getByRole('textbox', { name: 'Nome do template' }).fill('Leitura semanal')
  await draft.getByRole('textbox', { name: 'Conteúdo' }).fill('## Estudo de {{caderno}}\n\n**Referências**')
  await expect(draft.getByRole('region', { name: 'Prévia' })).toContainText('Estudo de Constitucional')
  await draft.getByRole('button', { name: 'Salvar template' }).click()
  await galleryAction(page, 'Renomear')
  await gallery(page).getByRole('textbox', { name: 'Nome do template' }).fill('Estudo semanal')
  await galleryAction(page, 'Renomear')
  await expect(gallery(page).getByRole('button', { name: 'Estudo semanal' })).toHaveAttribute('aria-pressed', 'true')
  await galleryAction(page, 'Criar nota')
  await nameNote(page, 'Semana 1')
  await open.click()
  await galleryAction(page, 'Estudo semanal')
  await galleryAction(page, 'Excluir')
  await galleryAction(page, 'Excluir template')
  await expect(gallery(page).getByRole('status')).toContainText('Template excluído')
  await galleryAction(page, 'Fechar')
  await page.reload()
  await expect(editor(page).locator('h2')).toHaveText('Estudo de Constitucional')
  await expect(editor(page).locator('strong')).toHaveText('Referências')
  expect(await page.evaluate(async () => (await window.desktop.noteTemplates()).templates)).toEqual([])
})

test('salva só a seleção formatada, preserva o destino ao cancelar e desfaz a inserção em um passo', async ({ page }) => {
  const body = editor(page)
  const selection = () => page.evaluate(() => window.getSelection()?.toString().trim())
  await body.locator('em').dblclick({ position: { x: 15, y: 8 } })
  await expect.poll(selection).toBe('Anotações')
  await saveTemplate(page, 'Trecho em itálico', true)
  await galleryAction(page, 'Fechar')
  await treeRow(page, 'ArcoVerde').click()
  await expect(body.locator('h1')).toHaveText('ArcoVerde')
  const before = await body.textContent()
  await body.press('Control+Home')
  await page.keyboard.press('Shift+End')
  await expect.poll(selection).toBe('ArcoVerde')
  await menu(page, 'Editar', 'Inserir template…')
  await galleryAction(page, 'Trecho em itálico')
  await expect(gallery(page)).toContainText('Anotações')
  await expect(gallery(page)).not.toContainText('Direitos fundamentais')
  await page.keyboard.press('Escape')
  await expect.poll(selection).toBe('ArcoVerde')
  expect(await body.textContent()).toBe(before)
  await body.press('Control+End')
  await menu(page, 'Editar', 'Inserir template…')
  await galleryAction(page, 'Trecho em itálico')
  await galleryAction(page, 'Inserir na nota')
  await expect(body.locator('em')).toHaveText('Anotações')
  await expect(body).not.toContainText('de estudo')
  await body.press('Control+z')
  await expect.poll(() => body.textContent()).toBe(before)
})

test('o link pendente usa o padrão do caderno de destino sem alterar a origem', async ({ page }) => {
  const source = await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const book = (await api.list()).find(item => item.name === 'Projetos')!
    const target = await api.reserveNoteLink('Próxima aula')
    await api.savePage(id, '[Próxima aula](arvotsuki://note/' + target.id + ')', (await api.readPage(id)).revision)
    await api.setPreferences({ linkNoteFolder: book.id })
    await api.updateNoteTemplates((await api.noteTemplates()).revision, {
      type: 'defaults', globalId: 'builtin:daily', notebookId: book.id, localId: 'builtin:class',
    })
    return { id, snapshot: await api.readPage(id) }
  })
  await page.reload()
  await editor(page).getByRole('link', { name: 'Próxima aula', exact: true }).click({ modifiers: ['Control'] })
  await page.getByRole('dialog', { name: 'Criar nota?' }).getByRole('button', { name: 'Criar e abrir', exact: true }).click()
  await expect(editor(page).locator('strong')).toHaveText('Projetos')
  await expect(editor(page)).toContainText('Conceitos principais')
  expect(await page.evaluate(id => window.desktop.readPage(id), source.id)).toEqual(source.snapshot)
})
