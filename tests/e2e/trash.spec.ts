import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from './studyFixture'
import { treeRow, childNames, trashViaContextMenu } from './tree'

async function openPreferences(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: /^Preferências/ }).click()
}

test('lixeira confirma várias notas, restaura no caderno original e pede confirmação para apagar de vez', async ({
  page,
}) => {
  const extra = await page.evaluate(async () => {
    const api = window.desktop
    const projects = (await api.list()).find((node) => node.name === 'Projetos')!
    return api.create('page', projects.id, 'Próxima versão', 'Rascunho que precisa ser recuperado')
  })
  await page.reload()
  const row = (name: string) => treeRow(page, name)
  const dialog = page.getByRole('dialog')
  await row('ArcoVerde').click()
  await row('Próxima versão').click({ modifiers: ['Shift'] })
  await expect(page.getByRole('treeitem', { selected: true })).toHaveCount(2)
  await trashViaContextMenu(page, 'ArcoVerde')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  expect(await childNames(page, 'Projetos')).toEqual(['ArcoVerde', 'Próxima versão'])
  await trashViaContextMenu(page, 'Próxima versão')
  await dialog.getByRole('button', { name: 'Enviar para a lixeira', exact: true }).click()
  await expect.poll(() => childNames(page, 'Projetos')).toEqual([])
  await expect(row('Projetos')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { name: 'Nenhuma nota neste caderno' })).toBeVisible()
  await page.getByRole('button', { name: 'Lixeira · 2 itens', exact: true }).click()
  const trash = page.getByRole('dialog', { name: 'Lixeira', exact: true })
  const project = trash.getByRole('listitem', { name: 'ArcoVerde', exact: true })
  await expect(project).toBeVisible()
  const next = trash.getByRole('listitem', { name: 'Próxima versão', exact: true })
  await next.getByRole('button', { name: 'Restaurar', exact: true }).click()
  const restore = page.getByRole('dialog', { name: 'Restaurar da lixeira', exact: true })
  await expect(restore.getByLabel('Caderno de destino')).toHaveValue('original')
  await restore.getByRole('button', { name: 'Cancelar', exact: true }).click()
  await expect(next).toBeVisible()
  expect(await childNames(page, 'Projetos')).toEqual([])
  await next.getByRole('button', { name: 'Restaurar', exact: true }).click()
  await restore.getByRole('button', { name: 'Confirmar restauração', exact: true }).click()
  await expect(next).toHaveCount(0)
  await expect(page.locator('.library-trash-count')).toHaveText('1')
  expect(await childNames(page, 'Projetos')).toEqual(['Próxima versão'])
  expect(
    await page.evaluate(async (id) => (await window.desktop.readPage(id)).markdown, extra.id),
  ).toBe('Rascunho que precisa ser recuperado')
  await project.getByRole('button', { name: 'Excluir permanentemente', exact: true }).click()
  const purge = page.getByRole('dialog', { name: 'Excluir permanentemente', exact: true })
  await purge.getByRole('button', { name: 'Cancelar', exact: true }).click()
  await expect(project).toBeVisible()
  await project.getByRole('button', { name: 'Excluir permanentemente', exact: true }).click()
  await purge.getByRole('button', { name: 'Confirmar exclusão permanente', exact: true }).click()
  await expect(project).toHaveCount(0)
  await trash.getByRole('button', { name: 'Fechar', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Lixeira · 0 itens', exact: true })).toBeVisible()
  await expect(page.locator('.library-trash-count')).toBeHidden()
  await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' })).toHaveText(
    'Rascunho que precisa ser recuperado',
  )
})

test('com a lixeira desativada, até uma única página exige confirmação de exclusão permanente', async ({
  page,
  dataDir,
}) => {
  await openPreferences(page)
  const dialog = page.getByRole('dialog')
  const setting = dialog.getByRole('checkbox', { name: 'Enviar itens excluídos para a lixeira' })
  await expect(setting).toBeChecked()
  await setting.uncheck()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  const id = await page.evaluate(
    async () => (await window.desktop.list()).find((n) => n.name === 'Artigo 5º')!.id,
  )
  const row = treeRow(page, 'Artigo 5º')
  await row.click({ button: 'right' })
  await page.getByRole('button', { name: /Excluir permanentemente/ }).click()
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(row).toBeVisible()
  await page.reload()
  await row.click({ button: 'right' })
  await page.getByRole('button', { name: /Excluir permanentemente/ }).click()
  await dialog.getByRole('button', { name: 'Excluir permanentemente', exact: true }).click()
  await expect(row).toHaveCount(0)
  await expect(readFile(join(dataDir, 'pages', id + '.md'))).rejects.toMatchObject({ code: 'ENOENT' })
  await expect(readFile(join(dataDir, 'trash', id + '.md'))).rejects.toMatchObject({ code: 'ENOENT' })
  await page.getByRole('button', { name: 'Lixeira · 0 itens', exact: true }).click()
  await expect(
    page
      .getByRole('dialog', { name: 'Lixeira', exact: true })
      .getByRole('listitem', { name: 'Artigo 5º', exact: true }),
  ).toHaveCount(0)
})

test('restaura notas com pai ausente em outro caderno ou em Recuperados e preserva a subárvore restaurada', async ({
  page,
}) => {
  const ids = await page.evaluate(async () => {
    const api = window.desktop
    const nodes = await api.list()
    const projects = nodes.find((n) => n.name === 'Projetos')!
    const studies = nodes.find((n) => n.name === 'Estudos')!
    const manual = await api.create('page', projects.id, 'Manual', 'Manual recuperado')
    await api.create('page', projects.id, 'Rascunho', 'Voltar ao caderno original')
    const sub = await api.create('notebook', projects.id, 'Etapa 1')
    const design = await api.create('page', sub.id, 'Projeto gráfico', 'Detalhes originais')
    return {
      projects: projects.id,
      studies: studies.id,
      sub: sub.id,
      design: design.id,
      manual: manual.id,
    }
  })
  await page.reload()
  const row = (name: string) => treeRow(page, name)
  const dialog = page.getByRole('dialog')
  await row('ArcoVerde').click()
  await row('Manual').click({ modifiers: ['Shift'] })
  await row('Rascunho').click({ modifiers: ['Shift'] })
  await trashViaContextMenu(page, 'Manual')
  await dialog.getByRole('button', { name: 'Enviar para a lixeira', exact: true }).click()
  await expect(row('Manual')).toHaveCount(0)
  await trashViaContextMenu(page, 'Projetos')
  await dialog.getByRole('button', { name: 'Enviar para a lixeira', exact: true }).click()
  await expect(row('Projetos')).toHaveCount(0)
  await page.getByRole('button', { name: 'Lixeira · 6 itens', exact: true }).click()
  const trash = page.getByRole('dialog', { name: 'Lixeira', exact: true })
  const entry = (name: string) => trash.getByRole('listitem', { name, exact: true })
  const restore = page.getByRole('dialog', { name: 'Restaurar da lixeira', exact: true })
  for (const [name, destination] of [
    ['ArcoVerde', ids.studies],
    ['Manual', 'recovered'],
  ]) {
    await entry(name).getByRole('button', { name: 'Restaurar', exact: true }).click()
    const picker = restore.getByLabel('Caderno de destino')
    await expect(picker).toBeVisible()
    await picker.selectOption(destination)
    await restore.getByRole('button', { name: 'Confirmar restauração', exact: true }).click()
    await expect(entry(name)).toHaveCount(0)
  }
  await entry('Rascunho').getByRole('button', { name: 'Restaurar', exact: true }).click()
  await restore
    .getByRole('button', { name: 'Restaurar o caderno “Projetos” primeiro' })
    .click()
  await restore.getByRole('button', { name: 'Confirmar restauração', exact: true }).click()
  await expect(entry('Projetos')).toHaveCount(0)
  expect(await childNames(page, 'Projetos')).toEqual(['Etapa 1'])
  await entry('Rascunho').getByRole('button', { name: 'Restaurar', exact: true }).click()
  await restore.getByRole('button', { name: 'Confirmar restauração', exact: true }).click()
  await expect(entry('Rascunho')).toHaveCount(0)
  expect(await childNames(page, 'Projetos')).toContain('Rascunho')
  expect(await childNames(page, 'Estudos')).toContain('ArcoVerde')
  expect(await childNames(page, 'Recuperados')).toEqual(['Manual'])
  const nodes = await page.evaluate(() => window.desktop.list())
  expect(nodes.find((n) => n.id === ids.projects)?.parentId).toBeNull()
  expect(nodes.find((n) => n.id === ids.sub)?.parentId).toBe(ids.projects)
  expect(nodes.find((n) => n.id === ids.design)?.parentId).toBe(ids.sub)
  expect(
    await page.evaluate(async (id) => (await window.desktop.readPage(id)).markdown, ids.design),
  ).toBe('Detalhes originais')
  expect(
    await page.evaluate(async (id) => (await window.desktop.readPage(id)).markdown, ids.manual),
  ).toBe('Manual recuperado')
})

test('restaura apenas os itens marcados, com os descendentes do caderno e os destinos originais', async ({ page, dataDir }) => {
  const ids = await page.evaluate(async () => {
    const api = window.desktop
    const list = await api.list()
    const projects = list.find(item => item.name === 'Projetos')!
    const studies = list.find(item => item.name === 'Estudos')!
    const folder = await api.create('notebook', projects.id, 'Entregas')
    const inner = await api.create('page', folder.id, 'Desenho', 'Esboço preservado.')
    const branch = await api.create('notebook', folder.id, 'Detalhes')
    const separate = await api.create('page', branch.id, 'Orçamento', 'Custo previsto.')
    const loose = await api.create('page', studies.id, 'Lembrete', 'Para revisar.')
    const keep = await api.create('page', projects.id, 'Arquivo antigo', 'Ainda arquivado.')
    await api.removeMany([separate.id], true)
    await api.removeMany([folder.id, loose.id, keep.id], true)
    return { projects: projects.id, studies: studies.id, folder: folder.id, inner: inner.id,
      branch: branch.id, separate: separate.id, loose: loose.id, keep: keep.id }
  })
  await page.getByRole('button', { name: /^Lixeira · / }).click()
  const trash = page.getByRole('dialog', { name: 'Lixeira', exact: true })
  await expect(trash.getByRole('listitem')).toHaveCount(4)
  await trash.getByRole('checkbox', { name: 'Selecionar Orçamento', exact: true }).check()
  await trash.getByRole('checkbox', { name: 'Selecionar Entregas', exact: true }).check()
  await trash.getByRole('checkbox', { name: 'Selecionar Lembrete', exact: true }).check()
  await trash.getByRole('button', { name: 'Restaurar selecionados', exact: true }).click()
  const restore = page.getByRole('dialog', { name: 'Restaurar da lixeira', exact: true })
  await expect(restore.getByLabel('Caderno de destino')).toHaveValue('original')
  expect(await page.evaluate(() => window.desktop.listTrash())).toHaveLength(4)
  await restore.getByRole('button', { name: 'Confirmar restauração', exact: true }).click()
  await expect(trash.getByRole('listitem')).toHaveCount(1)
  await expect(trash.getByRole('listitem', { name: 'Arquivo antigo', exact: true })).toBeVisible()
  const list = await page.evaluate(() => window.desktop.list())
  expect(list.find(item => item.id === ids.folder)?.parentId).toBe(ids.projects)
  expect(list.find(item => item.id === ids.inner)?.parentId).toBe(ids.folder)
  expect(list.find(item => item.id === ids.separate)?.parentId).toBe(ids.branch)
  expect(list.find(item => item.id === ids.loose)?.parentId).toBe(ids.studies)
  expect(await readFile(join(dataDir, 'pages', ids.inner + '.md'), 'utf8')).toBe('Esboço preservado.')
  expect(await readFile(join(dataDir, 'pages', ids.loose + '.md'), 'utf8')).toBe('Para revisar.')
  expect(await readFile(join(dataDir, 'trash', ids.keep + '.md'), 'utf8')).toBe('Ainda arquivado.')
})

test('excluir uma seleção e esvaziar a lixeira aguardam confirmação e preservam as notas ativas', async ({ page, dataDir }) => {
  const ids = await page.evaluate(async () => {
    const api = window.desktop
    const folder = (await api.list()).find(item => item.name === 'Projetos')!
    const project = await api.create('notebook', folder.id, 'Projeto encerrado')
    const report = await api.create('page', project.id, 'Relatório', 'Relatório concluído.')
    const draft = await api.create('page', folder.id, 'Rascunho', 'Já enviado.')
    const keep = await api.create('page', folder.id, 'Reserva', 'Cópia arquivada.')
    const active = await api.create('page', folder.id, 'Em andamento', 'Trabalho em andamento.')
    await api.removeMany([project.id, draft.id, keep.id], true)
    return { report: report.id, draft: draft.id, keep: keep.id, active: active.id }
  })
  await page.getByRole('button', { name: /^Lixeira · / }).click()
  const trash = page.getByRole('dialog', { name: 'Lixeira', exact: true })
  await expect(trash.getByRole('listitem')).toHaveCount(3)
  const all = trash.getByRole('checkbox', { name: 'Selecionar todos', exact: true })
  await all.check()
  await trash.getByRole('checkbox', { name: 'Selecionar Reserva', exact: true }).uncheck()
  const remove = trash.getByRole('button', { name: 'Excluir selecionados', exact: true })
  const purge = page.getByRole('dialog', { name: 'Excluir permanentemente', exact: true })
  await remove.click()
  await purge.getByRole('button', { name: 'Cancelar', exact: true }).click()
  await expect(trash.getByRole('checkbox', { name: 'Selecionar Projeto encerrado', exact: true })).toBeChecked()
  await expect(trash.getByRole('checkbox', { name: 'Selecionar Rascunho', exact: true })).toBeChecked()
  await expect(trash.getByRole('listitem')).toHaveCount(3)
  await remove.click()
  await purge.getByRole('button', { name: 'Confirmar exclusão permanente', exact: true }).click()
  await expect(trash.getByRole('listitem')).toHaveCount(1)
  await expect(trash.getByRole('listitem', { name: 'Reserva', exact: true })).toBeVisible()
  for (const id of [ids.report, ids.draft]) {
    await expect(readFile(join(dataDir, 'trash', id + '.md'))).rejects.toMatchObject({ code: 'ENOENT' })
  }
  const empty = trash.getByRole('button', { name: 'Esvaziar lixeira', exact: true })
  const confirmation = page.getByRole('dialog', { name: 'Esvaziar lixeira', exact: true })
  await empty.click()
  await confirmation.getByRole('button', { name: 'Cancelar', exact: true }).click()
  expect(await readFile(join(dataDir, 'trash', ids.keep + '.md'), 'utf8')).toBe('Cópia arquivada.')
  await empty.click()
  await confirmation.getByRole('button', { name: 'Confirmar exclusão permanente', exact: true }).click()
  await expect(trash.getByText('Lixeira vazia.', { exact: true })).toBeVisible()
  await expect(readFile(join(dataDir, 'trash', ids.keep + '.md'))).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await readFile(join(dataDir, 'pages', ids.active + '.md'), 'utf8')).toBe('Trabalho em andamento.')
})

test('as confirmações da lixeira podem ser personalizadas por tipo de seleção e persistem', async ({
  page,
}) => {
  await page.evaluate(async () => {
    const n = (await window.desktop.list()).find((i) => i.name === 'Projetos')!
    await window.desktop.create('page', n.id, 'Planejamento', 'Segunda página')
  })
  await page.reload()
  const dialog = page.getByRole('dialog')
  await openPreferences(page)
  const group = dialog.getByRole('group', { name: 'Pedir confirmação ao enviar para a lixeira' })
  const notebooks = group.getByRole('checkbox', { name: 'Cadernos', exact: true })
  const multi = group.getByRole('checkbox', { name: 'Várias notas', exact: true })
  const single = group.getByRole('checkbox', { name: 'Uma nota', exact: true })
  await expect(notebooks).toBeChecked()
  await expect(multi).toBeChecked()
  await expect(single).not.toBeChecked()
  await notebooks.uncheck()
  await multi.uncheck()
  await single.check()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await openPreferences(page)
  await expect(notebooks).not.toBeChecked()
  await expect(multi).not.toBeChecked()
  await expect(single).toBeChecked()
  await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click()
  const row = (name: string) => treeRow(page, name)
  await trashViaContextMenu(page, 'ArcoVerde')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(row('ArcoVerde')).toBeVisible()

  await row('ArcoVerde').click()
  await row('Planejamento').click({ modifiers: ['Shift'] })
  await trashViaContextMenu(page, 'ArcoVerde')
  await expect.poll(() => childNames(page, 'Projetos')).toEqual([])
  await expect(dialog).toHaveCount(0)
  await trashViaContextMenu(page, 'Constitucional')
  await expect(row('Constitucional')).toHaveCount(0)
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'Lixeira · 4 itens', exact: true }).click()
  const trash = page.getByRole('dialog', { name: 'Lixeira', exact: true })
  for (const name of ['ArcoVerde', 'Planejamento', 'Constitucional']) {
    await expect(trash.getByRole('listitem', { name, exact: true })).toBeVisible()
  }
})
