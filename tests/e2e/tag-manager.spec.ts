import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

async function manager(page: Page, seeds: [path: string, pageIndex?: number][]) {
  const initial = await page.evaluate(async rows => {
    const api = window.desktop
    const pages = (await api.list()).filter(item => item.kind === 'page')
    let state = await api.tags()
    for (const [path, index] of rows) {
      const pageId = index === undefined ? undefined : pages[index].id
      state = await api.updateTags(state.revision, { type: 'create', path, pageId })
    }
    return state
  }, seeds)
  await page.reload()
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Gerenciar tags…', exact: true }).click()
  const panel = page.getByRole('dialog', { name: 'Gerenciar tags', exact: true })
  await expect(panel).toBeVisible()
  return { panel, initial, read: () => page.evaluate(() => window.desktop.tags()) }
}

test('encontra nomes semelhantes em ramos diferentes e mescla na tag escolhida sem duplicar notas', async ({ page }) => {
  const { panel, initial, read } = await manager(page, [
    ['Direito/Revisão', 0], ['Estudos/Revisao', 1], ['Projetos/Revisao', 0], ['Agenda'],
  ])
  const target = initial.tags.find(tag => tag.name === 'Revisão')!
  await panel.getByRole('button', { name: 'Semelhantes' }).click()
  await panel.getByRole('searchbox').fill('direito/revisao')
  await expect(panel.getByRole('button', { name: /^Ver notas de / })).toHaveCount(3)
  await panel.getByRole('button', { name: 'Selecionar grupo' }).click()
  await panel.getByRole('button', { name: 'Mesclar…' }).click()
  const merge = page.getByRole('dialog', { name: 'Mesclar tags' })
  await merge.getByRole('combobox', { name: 'Tag de destino' }).selectOption(target.id)
  await expect(merge.getByRole('alert')).toContainText('pais diferentes')
  await expect(merge).toContainText('2 notas')
  expect(await read()).toEqual(initial)
  await merge.getByRole('button', { name: 'Mesclar tags' }).click()
  await expect(merge).toBeHidden()
  const saved = (await read()).tags.filter(tag => tag.name.startsWith('Revis'))
  expect(saved).toHaveLength(1)
  expect(saved[0].id).toBe(target.id)
  expect(saved[0].pageIds).toHaveLength(2)
})

test('filtra por quantidade de notas e mescla em uma nova tag com hierarquia e cor', async ({ page }) => {
  const { panel, read } = await manager(page, [
    ['Tema', 0], ['Tema', 1], ['Título', 1], ['Encontro', 0], ['Vazia'],
  ])
  await panel.getByRole('spinbutton', { name: 'Mínimo de notas' }).fill('1')
  await panel.getByRole('spinbutton', { name: 'Máximo de notas' }).fill('1')
  await expect(panel.getByRole('button', { name: /^Ver notas de / })).toHaveCount(2)
  await panel.getByRole('checkbox', { name: 'Selecionar resultados' }).check()
  await panel.getByRole('button', { name: 'Mesclar…' }).click()
  const merge = page.getByRole('dialog', { name: 'Mesclar tags' })
  await merge.getByRole('combobox', { name: 'Tag de destino' }).selectOption('')
  await merge.getByRole('combobox', { name: 'Nome ou caminho' }).fill('Projetos/Reuniões')
  await merge.getByLabel('Cor da tag').fill('#367dda')
  await merge.getByRole('button', { name: 'Mesclar tags' }).click()
  await expect(merge).toBeHidden()
  const { tags } = await read()
  expect(tags.map(tag => tag.name)).toEqual(['Tema', 'Vazia', 'Projetos', 'Reuniões'])
  expect(tags[3]).toMatchObject({ parentId: tags[2].id, color: '#367dda' })
  expect(tags[3].pageIds.toSorted()).toEqual(tags[0].pageIds.toSorted())
})

test('formata prefixo e sufixo em lote e confirma os caminhos das subtags antes de salvar', async ({ page }) => {
  const { panel, initial, read } = await manager(page, [['Direito/Civil', 0], ['História', 1]])
  await panel.getByRole('checkbox', { name: 'Selecionar Direito', exact: true }).check()
  await panel.getByRole('checkbox', { name: 'Selecionar História' }).check()
  await panel.getByRole('button', { name: 'Renomear em lote…' }).click()
  const edit = page.getByRole('dialog', { name: 'Renomear em lote' })
  const format = edit.getByRole('combobox', { name: 'Formato do nome' })
  const rename = edit.getByRole('button', { name: 'Renomear', exact: true })
  await expect(format).toHaveValue('original')
  await edit.getByLabel('Prefixo').fill('Estudo de ')
  await edit.getByLabel('Sufixo').fill(' 2026')
  await expect(edit.getByText('Estudo de Direito 2026/Civil', { exact: true })).toBeVisible()
  await format.selectOption('upper')
  await expect(edit.getByText('ESTUDO DE DIREITO 2026/Civil', { exact: true })).toBeVisible()
  await rename.click()
  await expect(edit.getByText('ESTUDO DE HISTÓRIA 2026', { exact: true })).toBeVisible()
  expect(await read()).toEqual(initial)
  await edit.getByRole('button', { name: 'Voltar', exact: true }).click()
  await expect(format).toHaveValue('upper')
  await edit.getByLabel('Sufixo').fill(' hoje')
  await rename.click()
  await expect(edit.getByText('ESTUDO DE DIREITO HOJE/Civil', { exact: true })).toBeVisible()
  expect(await read()).toEqual(initial)
  await edit.getByRole('button', { name: 'Confirmar renomeação' }).click()
  await expect(edit).toBeHidden()
  await page.reload()
  expect((await read()).tags).toEqual(initial.tags.map(tag =>
    tag.parentId ? tag : { ...tag, name: 'ESTUDO DE ' + tag.name.toUpperCase() + ' HOJE' }))
})

test('bloqueia nomes conflitantes no lote e preserva todas as tags ao cancelar a confirmação', async ({ page }) => {
  const { panel, initial, read } = await manager(page, [['Direito Civil', 0], ['Direito-Civil', 1]])
  await panel.getByRole('checkbox', { name: 'Selecionar resultados' }).check()
  await panel.getByRole('button', { name: 'Renomear em lote…' }).click()
  const edit = page.getByRole('dialog', { name: 'Renomear em lote' })
  const format = edit.getByRole('combobox', { name: 'Formato do nome' })
  const rename = edit.getByRole('button', { name: 'Renomear', exact: true })
  await format.selectOption('snake')
  await expect(edit.getByRole('alert')).toContainText('direito_civil')
  await expect(rename).toBeDisabled()
  await format.selectOption('lower')
  await rename.click()
  await expect(edit.getByRole('button', { name: 'Confirmar renomeação' })).toBeEnabled()
  await edit.getByRole('button', { name: 'Cancelar' }).click()
  await expect(edit).toBeHidden()
  expect(await read()).toEqual(initial)
})

test('a limpeza de órfãs exige confirmação e preserva as subtags vinculadas', async ({ page }) => {
  const { panel, initial, read } = await manager(page, [['Estudos/Civil', 0], ['Antiga']])
  await panel.getByRole('button', { name: 'Órfãs', exact: true }).click()
  await expect(panel.getByRole('button', { name: /^Ver notas de / })).toHaveCount(2)
  await panel.getByRole('searchbox').fill('antiga')
  const clean = panel.getByRole('button', { name: 'Excluir todas as órfãs…' })
  const confirm = page.getByRole('dialog', { name: 'Excluir tags?' })
  await clean.click()
  await expect(confirm).toContainText('fora da busca')
  await expect(confirm).toContainText('Estudos/Civil')
  await confirm.getByRole('button', { name: 'Cancelar' }).click()
  expect(await read()).toEqual(initial)
  await clean.click()
  await confirm.getByRole('button', { name: 'Excluir tags' }).click()
  await expect(clean).toBeDisabled()
  expect((await read()).tags).toEqual([{ ...initial.tags[1], parentId: null }])
})
