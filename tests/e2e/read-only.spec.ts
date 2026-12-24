import { mediaPath } from '../synthetic/paths'
import type { Page } from '@playwright/test'
import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './studyFixture'
import { returnToSource } from './navigation'

const body = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const toggle = 'Control+Shift+m'

async function protect(page: Page) {
  await button(page, 'Modo somente leitura').click()
  await expect(body(page)).toHaveAttribute('aria-readonly', 'true')
  await expect(body(page)).toHaveAttribute('contenteditable', 'false')
  await expect(page.getByRole('tab', { selected: true })).toHaveAccessibleDescription('Somente leitura')
  await expect(page.getByRole('toolbar', { name: 'Leitura' })).toContainText('Somente leitura')
}

test('salva a edição pendente, conserva a seleção e o histórico e só volta a aceitar digitação ao pedir', async ({ page, app }) => {
  const editor = body(page)
  await editor.press('Control+End')
  await page.keyboard.type('ABCDEF')
  await page.keyboard.press('Shift+ArrowLeft')
  await protect(page)
  await expect(page.getByRole('toolbar', { name: 'Formatação' })).toHaveCount(0)
  const saved = () => page.evaluate(async () => {
    const api = window.desktop
    return api.readPage((await api.preferences()).lastPageId!)
  })
  const before = await saved()
  expect(before.markdown).toContain('ABCDEF')
  const selection = () => page.evaluate(() => getSelection()?.toString())
  await expect.poll(selection).toBe('F')
  await app.evaluate(({ clipboard }) => clipboard.writeText('Tentativa'))
  for (const key of ['Control+v', 'Control+x', 'Control+b', 'Delete', 'Backspace', 'Enter', 'Control+z', 'Control+Shift+g'])
    await page.keyboard.press(key)
  await page.keyboard.type('NOVA')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(editor).toContainText('ABCDEF')
  await expect(editor).not.toContainText('Tentativa')
  await expect(editor).not.toContainText('NOVA')
  expect(await saved()).toEqual(before)
  await button(page, 'Editar nota').click()
  await expect(editor).toBeEditable()
  await editor.press('Control+z')
  await expect(editor).not.toContainText('ABCDEF')
  await page.keyboard.type('Editada')
  await expect(editor).toContainText('Editada')
})

test('aguarda o título e mantém a edição disponível quando há um erro de validação', async ({ page }) => {
  await page.locator('.page-name h1 button').dblclick()
  const title = page.getByRole('textbox', { name: 'Nome da nota', exact: true })
  await title.fill('')
  await title.press(toggle)
  await expect(title).toHaveAttribute('aria-invalid', 'true')
  await expect(body(page)).toBeEditable()
  expect((await page.evaluate(() => window.desktop.preferences())).readOnlyPageIds).toEqual([])
  await title.fill('Revisão final')
  await title.press(toggle)
  await expect(body(page)).toHaveAttribute('aria-readonly', 'true')
  await expect(page.locator('.page-name h1')).toHaveText('Revisão final')
  await page.reload()
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Revisão final')
  await expect(body(page)).toHaveAttribute('aria-readonly', 'true')
})

test('mantém a proteção ao reabrir, permite pesquisar e copiar com teclado e menu sem expor colagem', async ({ page, app }) => {
  await protect(page)
  await page.reload()
  const editor = body(page)
  await expect(editor).toHaveAttribute('aria-readonly', 'true')
  const clip = () => app.evaluate(({ clipboard }) => clipboard.readText())
  await editor.press('Control+a')
  await page.keyboard.press('Control+c')
  await expect.poll(clip).toContain('Direitos fundamentais')
  expect(await clip()).toContain('exemplo cotidiano')
  expect(await clip()).not.toContain('Somente leitura')
  await editor.press('Control+f')
  await page.getByRole('search', { name: 'Busca' }).getByLabel('Pesquisar', { exact: true }).fill('liberdade religiosa')
  await expect(editor.locator('.search-hit').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(editor).toBeFocused()
  await page.keyboard.press('Control+c')
  await expect.poll(clip).toMatch(/^\s*▪ Liberdade religiosa$/)
  const heading = editor.locator('h1')
  await heading.dblclick({ position: { x: 10, y: 16 } })
  await expect.poll(() => page.evaluate(() => getSelection()?.toString().trim())).toBe('Direitos')
  await heading.click({ button: 'right' })
  const menu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  await expect(menu.getByRole('heading', { name: 'Título 1', exact: true })).toBeVisible()
  await expect(menu.getByRole('button', { name: 'Colar', exact: true })).toHaveCount(0)
  await menu.getByRole('button', { name: 'Copiar', exact: true }).click()
  await expect.poll(async () => (await clip()).trim()).toBe('Direitos')
  await page.keyboard.press(toggle)
  await expect(editor).toBeEditable()
})

test('tarefas, título e campos ficam protegidos e links abrem com clique, sem afetar a outra nota', async ({ page }) => {
  const info = await page.evaluate(async () => {
    const api = window.desktop
    const dest = await api.create('page', null, 'Destino', 'Texto editável')
    const page = await api.create('page', null, 'Roteiro', '- [ ] Conferir\n\n[Outra nota](arvotsuki://note/' + dest.id + ')')
    await api.updateHeaders((await api.headers()).revision, { type: 'page', pageId: page.id,
      layout: { fields: [{ kind: 'name' }, { kind: 'tags' }, { kind: 'text', name: 'Assunto', value: 'Leitura' }] } })
    await api.setPreferences({ openPageIds: [page.id], lastPageId: page.id, openLinksOnClick: false })
    return { id: page.id, before: await api.readPage(page.id) }
  })
  await page.reload()
  const editor = body(page)
  await expect(button(page, 'Editar propriedade Assunto')).toBeVisible()
  await protect(page)
  await expect(button(page, 'Editar propriedade Assunto')).toHaveCount(0)
  await expect(page.locator('.page-name h1')).toHaveText('Roteiro')
  await expect(page.getByText('Leitura', { exact: true }).first()).toBeVisible()
  const box = editor.getByRole('checkbox')
  await box.evaluate((input: HTMLInputElement) => input.click())
  await expect(box).not.toBeChecked()
  await editor.getByText('Outra nota').click()
  await expect(editor).toHaveText('Texto editável')
  await expect(editor).toBeEditable()
  await returnToSource(page)
  await expect(editor).toHaveAttribute('aria-readonly', 'true')
  expect(await page.evaluate(id => window.desktop.readPage(id), info.id)).toEqual(info.before)
  await page.keyboard.press(toggle)
  await expect(editor).toBeEditable()
  await box.click()
  await expect(box).toBeChecked()
})

test('a paleta permite consultas, impede alterações de plugins e oferece a volta à edição', async ({ page }) => {
  await button(page, 'Exibir').click()
  await page.getByRole('group', { name: 'Exibir', exact: true }).getByText('Modo somente leitura').click()
  await expect(body(page)).toHaveAttribute('aria-readonly', 'true')
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
  const search = palette.getByRole('combobox')
  async function run(term: string) {
    await page.keyboard.press('Control+p')
    await search.fill(term)
    await search.press('Enter')
  }
  await run('contar palavras')
  await expect(page.getByRole('dialog')).toContainText('palavras')
  await button(page, 'Concluir').click()
  await run('pauta de reunião')
  await expect(page.getByRole('alert')).toContainText('somente leitura')
  await expect(button(page, 'Inserir')).toHaveCount(0)
  await page.getByRole('dialog', { name: 'Comandos de plugins' }).getByText('Voltar').click()
  await search.fill('Inserir tabela')
  await palette.getByRole('button', { name: 'Comandos', exact: true }).click()
  await expect(palette).toContainText('Nenhum resultado')
  await search.fill('Editar nota')
  await search.press('Enter')
  await expect(body(page)).toBeEditable()
  await expect(body(page)).not.toContainText('Participantes')
})

test('mantém o áudio e a tabela disponíveis e rejeita arraste, soltar e comandos que alteram o documento', async ({ page, dataDir }) => {
  const audio = '3e79a355-d379-46d6-aaf3-ea182bf399d8.mp3'
  await copyFile(mediaPath('playback/audio.mp3'), join(dataDir, 'assets', audio))
  const note = await page.evaluate(async file => {
    const api = window.desktop
    const md = '<figure data-notarium="media"><a href="../assets/' + file + '">Faixa</a></figure>\n\n' +
      '| Fase | Tempo |\n| --- | --- |\n| Início | 12 s |'
    const { id } = await api.create('page', null, 'Ensaio', md)
    await api.setPreferences({ lastPageId: id, openPageIds: [id] })
    return { id, before: await api.readPage(id) }
  }, audio)
  await page.reload()
  const editor = body(page)
  await protect(page)
  await editor.getByRole('button', { name: /^Reproduzir áudio/ }).click()
  await expect(editor.locator('audio')).toHaveJSProperty('paused', false)
  await expect(editor.locator('table')).toContainText('Início')
  await expect(editor.locator('.table-expand:visible')).toHaveCount(0)
  const attempts = await editor.evaluate(dom => {
    const file = dom.querySelector('figure')!
    const dataTransfer = new DataTransfer()
    dataTransfer.setData('text/plain', 'Não inserir')
    const events = ['dragstart', 'drop'].map(type => {
      const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer })
      file.dispatchEvent(event)
      return event.defaultPrevented
    })
    const instance = (dom as HTMLElement & { editor: import('@tiptap/core').Editor }).editor
    const before = instance.state.doc
    instance.commands.insertContent('Não inserir')
    return { events, same: instance.state.doc === before }
  })
  expect(attempts).toEqual({ events: [true, true], same: true })
  await editor.locator('td').first().click({ button: 'right' })
  await expect(button(page, 'Inserir tabela…')).toHaveCount(0)
  await expect(button(page, 'Copiar')).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await page.evaluate(id => window.desktop.readPage(id), note.id)).toEqual(note.before)
})
