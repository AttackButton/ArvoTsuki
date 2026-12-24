import { expect, test } from './studyFixture'
import { trashViaContextMenu, treeRow } from './tree'

test('o aviso e a Lixeira reúnem as citações externas ao caderno e abrem a ocorrência escolhida', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const items = await api.list()
    const dest = items.find(item => item.name === 'ArcoVerde')!
    const source = items.find(item => item.name === 'Artigo 5º')!
    const href = 'arvotsuki://note/' + dest.id
    const heading = href + '#heading-11a64067-2900-446a-92a7-c19bd28cc03d'
    const table = href + '#table-250ba2ac-f4a6-47ff-86f8-92e9ef1692b3'
    await api.savePage(source.id, 'Ver [a nota](' + href + '), [a seção](' + heading + ') e [a tabela](' + table + ').',
      (await api.readPage(source.id)).revision)
    await api.create('page', dest.parentId, 'Mesmo caderno', '[Citação interna](' + href + ')')
    await api.setPreferences({ showLinkCounts: false, confirmTrashNotebooks: true })
  })
  await page.reload()
  const warning = page.getByRole('dialog', { name: 'Enviar para a lixeira', exact: true })
  const toggle = 'Ver referências · 3 links em 1 nota'
  await trashViaContextMenu(page, 'Projetos')
  await warning.getByRole('button', { name: toggle }).click()
  await warning.getByRole('button', { name: /Artigo 5º · a seção$/ }).click()
  await expect(warning).toHaveCount(0)
  await expect(treeRow(page, 'Projetos')).toBeVisible()
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('a seção')

  await trashViaContextMenu(page, 'Projetos')
  await warning.getByRole('button', { name: 'Enviar para a lixeira', exact: true }).click()
  await expect(treeRow(page, 'Projetos')).toHaveCount(0)
  await page.getByRole('button', { name: 'Lixeira · 3 itens', exact: true }).click()
  const trash = page.getByRole('dialog', { name: 'Lixeira', exact: true })
  const group = trash.getByRole('listitem', { name: 'Projetos', exact: true })
  await expect(group.getByRole('button', { name: toggle })).toBeVisible()
  await group.getByRole('button', { name: 'Excluir permanentemente' }).click()
  const purge = page.getByRole('dialog', { name: 'Excluir permanentemente' })
  await expect(purge).toContainText('3 links em notas ativas')
  await purge.getByRole('button', { name: 'Cancelar' }).click()
  await group.getByRole('button', { name: toggle }).click()
  await group.getByRole('button', { name: /Artigo 5º · a tabela$/ }).click()
  await expect(trash).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('a tabela')
})
