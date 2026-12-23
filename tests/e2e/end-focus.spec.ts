import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })

for (const picture of [false, true]) test('Ctrl+End após recarregar insere no fim da nota ' +
  (picture ? 'com imagem e parágrafo final' : 'de texto, inclusive ao voltar de outra aba'), async ({ app, page, dataDir }) => {
  const { id, src, markdown } = await page.evaluate(async picture => {
    const api = window.desktop
    let src = ''
    if (picture) {
      const canvas = document.createElement('canvas')
      canvas.width = 96
      canvas.height = 48
      canvas.getContext('2d')!.fillRect(0, 0, 48, 48)
      const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!)))
      src = (await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()) })).src
    }
    const middle = picture ? '![Amostra](' + src + ')' : 'Reflexão e refração'
    const markdown = ['Resumo de óptica', middle, picture ? 'Conclusão' : 'Capítulo 1'].join('\n\n')
    const { id } = await api.create('page', null, 'Luz', markdown)
    const other = await api.create('page', null, 'Outra', 'Outra nota')
    await api.setPreferences({ lastPageId: id, openPageIds: [id, other.id] })
    return { id, src, markdown }
  }, picture)
  const saved = async () => (await readFile(join(dataDir, 'pages', id + '.md'), 'utf8')).trim()
  const asset = join(dataDir, 'assets', basename(src))
  const bytes = picture ? await readFile(asset) : undefined
  const area = editor(page)
  const suffix = picture ? '.' : '2'
  const last = picture ? 'Conclusão' : 'Capítulo 1'
  await page.reload()
  await expect(area).toContainText(last)
  // No selection checks or waits between the shortcut and the first input.
  await area.press('Control+End')
  if (picture) await page.keyboard.insertText('.')
  else await page.keyboard.press('2')
  await expect(area.locator('p').last()).toHaveText(last + suffix)
  await page.keyboard.press('Control+z')
  await expect(area.locator('p').last()).toHaveText(last)
  await page.keyboard.press('Control+y')
  await expect(area.locator('p').last()).toHaveText(last + suffix)
  if (!picture) {
    await page.keyboard.press('Control+Home')
    await page.getByRole('tab', { name: 'Outra', exact: true }).click()
    await expect(area).toHaveText('Outra nota')
    await page.getByRole('tab', { name: 'Luz', exact: true }).click()
    await expect(area).toBeFocused()
    await page.keyboard.press('Control+End')
    await page.keyboard.insertText('.')
  }
  await page.keyboard.press('Control+s')
  const ending = picture ? '.' : '2.'
  await expect.poll(saved).toBe(markdown + ending)
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const note = editor(await reopened.firstWindow())
    await expect(note.locator('p').first()).toHaveText('Resumo de óptica')
    await expect(note.locator('p').last()).toHaveText(last + ending)
    if (picture) {
      await expect(note.getByAltText('Amostra')).toHaveJSProperty('naturalWidth', 96)
      expect(await readFile(asset)).toEqual(bytes)
    }
  } finally { await closeTestApp(reopened) }
  expect(await saved()).toBe(markdown + ending)
})

test('Ctrl+End confirma o fim antes de o editor recuperar o foco ao soltar End', async ({ page }) => {
  const area = editor(page)
  await page.evaluate(async () => {
    const api = window.desktop
    const { id } = await api.create('page', null, 'Teste', 'Resumo\n\nConclusão')
    await api.setPreferences({ lastPageId: id, openPageIds: [id] })
  })
  await page.reload()
  await expect(area).toContainText('Conclusão')
  // Reproduce a focus sync before the browser's asynchronous selectionchange.
  const atKeyUp = await area.evaluateHandle(el => {
    const { view } = (el as HTMLElement & { editor: import('@tiptap/core').Editor }).editor
    const state = { atEnd: false }
    el.addEventListener('keyup', event => {
      if ((event as KeyboardEvent).key !== 'End') return
      state.atEnd = view.state.selection.head === view.state.doc.content.size - 1
      view.focus()
    }, true)
    return state
  })
  await area.press('Control+End')
  await page.keyboard.insertText('.')
  expect((await atKeyUp.jsonValue()).atEnd).toBe(true)
  await expect(area.locator('p')).toHaveText(['Resumo', 'Conclusão.'])
})

test('Ctrl+End vindo do texto grava na última célula da tabela final e preserva o cabeçalho', async ({ page, app, dataDir }) => {
  const id = await page.evaluate(async () => {
    const api = window.desktop
    const { id } = await api.create('page', null, 'Grade', 'Resumo\n\n| A | B |\n| --- | --- |\n| X | Y |')
    await api.setPreferences({ lastPageId: id, openPageIds: [id] })
    return id
  })
  const area = editor(page)
  await page.reload()
  await expect(area.locator('td')).toHaveText(['X', 'Y'])
  await area.press('Control+End')
  await page.keyboard.press('k')
  await expect(area.locator('td')).toHaveText(['X', 'Yk'])
  await page.keyboard.press('Control+z')
  await expect(area.locator('td')).toHaveText(['X', 'Y'])
  await page.keyboard.press('Control+y')
  await page.keyboard.press('Control+s')
  await expect.poll(() => readFile(join(dataDir, 'pages', id + '.md'), 'utf8')).toContain('| X | Yk |')
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const note = editor(await reopened.firstWindow())
    await expect(note.locator(':scope > p')).toHaveText(['Resumo'])
    await expect(note.locator('th, td')).toHaveText(['A', 'B', 'X', 'Yk'])
  } finally { await closeTestApp(reopened) }
})

test('Ctrl+End direto e a partir da tabela respeita o último título visível e suas subseções recolhidas', async ({ page, app, dataDir }) => {
  const markdown = 'Resumo\n\n| A | B |\n| --- | --- |\n| X | Y |\n\n# Final\n\n## Detalhes\n\nTexto oculto'
  await page.evaluate(async markdown => {
    const api = window.desktop
    const { id } = await api.create('page', null, 'Seções', markdown)
    await api.setPreferences({ lastPageId: id, openPageIds: [id] })
  }, markdown)
  await page.reload()
  const area = editor(page)
  for (const name of ['Detalhes', 'Final']) {
    await area.getByRole('button', { name: 'Recolher seção: ' + name }).click()
  }
  await area.getByText('Resumo').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('!')
  await expect(area.locator('h1')).toHaveText('Final!')
  await expect(area.locator('h2')).toBeHidden()
  await page.keyboard.press('Control+z')
  await expect(area.locator('h1')).toHaveText('Final')
  await area.locator('td').first().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Control+End')
  await page.keyboard.press('2')
  await expect(area.locator('h1')).toHaveText('Final2')
  await expect(area.locator('h2')).toBeHidden()
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const note = editor(await reopened.firstWindow())
    await note.getByRole('button', { name: 'Expandir seção: Final2' }).click()
    await expect(note.getByText('Texto oculto')).toBeHidden()
    await note.getByRole('button', { name: 'Expandir seção: Detalhes' }).click()
    await expect(note.getByText('Texto oculto')).toBeVisible()
    await expect(note.locator('th, td')).toHaveText(['A', 'B', 'X', 'Y'])
  } finally { await closeTestApp(reopened) }
})
