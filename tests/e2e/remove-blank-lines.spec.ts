import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const editorOf = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

async function openCleanup(page: Page) {
  await page.getByRole('button', { name: 'Editar', exact: true }).click()
  await page.getByRole('group', { name: 'Editar' }).getByRole('button', { name: 'Apagar linhas em branco' }).click()
  const dialog = page.getByRole('dialog', { name: 'Apagar linhas em branco' })
  await expect(dialog.getByLabel('Aplicar em')).toHaveValue('page')
  return dialog
}

async function apply(dialog: Locator) {
  await dialog.getByRole('button', { name: 'Apagar', exact: true }).click()
  await expect(dialog).toBeHidden()
}

async function columns(editor: Locator) {
  return editor.evaluate(async root => {
    await document.fonts.ready
    const origin = root.getBoundingClientRect().left
    return [...root.querySelectorAll('p')].filter(p => p.textContent).map(p => {
      const range = document.createRange()
      range.selectNodeContents(p)
      return range.getBoundingClientRect().left - origin
    })
  })
}

test('apagar linhas em branco preserva os recuos, as linhas vizinhas e os itens vazios com marcador', async ({ page }) => {
  await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, [
    '<p data-indent="2">Acima</p>', '<p data-indent="3"></p>', '<p></p>', '<p data-indent="1">Abaixo</p>',
    '<ol start="7"><li data-task-checked="true"><p></p></li><li><p>Revisar</p></li></ol>',
    '<p data-indent="4"></p>', '<ul><li data-item-indent="1"><p>Estudar</p></li><li><p></p></li></ul>',
  ].join('\n\n'))
  await page.reload()
  const editor = editorOf(page)
  const initial = ['Acima', '', '', 'Abaixo', '', 'Revisar', '', 'Estudar', '']
  await expect(editor.locator('p')).toHaveText(initial)
  const before = await columns(editor)
  const markers = editor.locator('li[data-list-marker]')
  const labels = () => markers.evaluateAll(rows => rows.map(row => row.getAttribute('data-list-marker')))
  const originalLabels = await labels()
  expect(originalLabels).toHaveLength(4)
  const cleaned = async () => {
    await expect(editor.locator('p')).toHaveText(['Acima', 'Abaixo', '', 'Revisar', 'Estudar', ''])
    await expect(editor.getByRole('checkbox')).toBeChecked()
    expect(await labels()).toEqual(originalLabels)
    const after = await columns(editor)
    for (const [i, x] of before.entries()) expect(Math.abs(after[i] - x)).toBeLessThan(1)
  }
  const dialog = await openCleanup(page)
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(editor.locator('p')).toHaveText(initial)
  await apply(await openCleanup(page))
  await expect(page.locator('.format-result')).toContainText('3 linhas')
  await cleaned()
  await editor.press('Control+z')
  await expect(editor.locator('p')).toHaveText(initial)
  await editor.press('Control+y')
  await cleaned()
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await cleaned()
})

test('a continuação conserva a coluna de um marcador largo já retirado da linha em branco', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const source = '<div data-notarium="unmarked-item" data-marker-gutter="5 0.3">' +
      '<p></p><p>Texto</p><ul><li><p>Subitem</p></li></ul></div>\n\nFim\n'
    await api.savePage(id, source, (await api.readPage(id)).revision)
  })
  await page.reload()
  const editor = editorOf(page)
  await expect(editor.locator('p')).toHaveText(['', 'Texto', 'Subitem', 'Fim'])
  const before = await columns(editor)
  await apply(await openCleanup(page))
  await expect(editor.locator('p')).toHaveText(['Texto', 'Subitem', 'Fim'])
  expect(await columns(editor)).toEqual(before)
  await page.reload()
  await expect(editor.locator('p')).toHaveText(['Texto', 'Subitem', 'Fim'])
  expect(await columns(editor)).toEqual(before)
})

async function seedLibrary(page: Page) {
  const ids = await page.evaluate(async () => {
    const api = window.desktop
    const top = await api.create('notebook', null, 'Pesquisa')
    const inner = await api.create('notebook', top.id, 'Fontes')
    const other = await api.create('notebook', null, 'Agenda')
    const outside = await api.create('notebook', null, 'Arquivo')
    const note = (id: string, name: string) => api.create('page', id, name, name + '\n\n<p data-indent="2"></p>\n\nFim\n')
    const current = await note(top.id, 'Resumo')
    const sibling = await note(top.id, 'Índice')
    const nested = await note(inner.id, 'Livro')
    const separate = await note(other.id, 'Reunião')
    const untouched = await note(outside.id, 'Rascunho')
    await api.setPreferences({ expanded: [top.id, inner.id, other.id], lastPageId: current.id, openPageIds: [current.id] })
    return [current.id, sibling.id, nested.id, separate.id, untouched.id]
  })
  await page.reload()
  const editor = editorOf(page)
  await expect(editor.locator('p')).toHaveText(['Resumo', '', 'Fim'])
  const read = () => page.evaluate(async ids => Promise.all(ids.map(async id =>
    (await window.desktop.readPage(id)).markdown)), ids)
  const original = await read()
  return async (changed: number[]) => {
    await expect.poll(read).toEqual(original.map((md, i) => changed.includes(i)
      ? md.replace('<p data-indent="2"></p>\n\n', '') : md))
    await expect(editor.locator('p')).toHaveText(changed.includes(0) ? ['Resumo', 'Fim'] : ['Resumo', '', 'Fim'])
  }
}

for (const { scope, label, changed } of [
  { scope: 'folder', label: 'o caderno pai sem os subcadernos', changed: [0, 1] },
  { scope: 'selected', label: 'as notas selecionadas sem os cadernos marcados', changed: [1, 2] },
  { scope: 'custom', label: 'dois cadernos com subcadernos e uma nota já incluída', changed: [0, 1, 2, 3] },
]) {
  test('apagar linhas em branco e desfazer respeitam ' + label, async ({ page }) => {
    const check = await seedLibrary(page)
    const toggle = (name: string) => page.getByRole('treeitem', { name, exact: true }).click({ modifiers: ['Control', 'Shift'] })
    if (scope === 'selected') {
      await toggle('Resumo')
      await toggle('Índice')
      await toggle('Livro')
      await toggle('Agenda')
    } else if (scope === 'custom') {
      await toggle('Pesquisa')
      await toggle('Agenda')
    }
    const dialog = await openCleanup(page)
    await dialog.getByLabel('Aplicar em').selectOption(scope)
    if (scope === 'custom') {
      await expect(dialog.getByRole('checkbox', { name: '/Pesquisa', exact: true })).toBeChecked()
      await expect(dialog.getByRole('checkbox', { name: '/Agenda', exact: true })).toBeChecked()
      await expect(dialog.getByRole('checkbox', { name: '/Pesquisa/Fontes/Livro' })).toBeDisabled()
    }
    await expect(dialog.getByRole('status')).toContainText(changed.length + ' notas')
    await apply(dialog)
    await expect(page.locator('.format-result')).toContainText(changed.length + ' linhas')
    await check(changed)
    await page.getByRole('button', { name: 'Desfazer alteração em lote' }).click()
    await check([])
  })
}
