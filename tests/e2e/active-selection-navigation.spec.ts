import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { openTreeNoteInNewTab, treeRow } from './tree'

const article = 'Artigo 5º'
const project = 'ArcoVerde'
const file = '141ed2dd-7ad2-49fd-a3b2-90c61094276e.png'
const photo = (name: string) => '<img src="../assets/' + file + '" alt="' + name + '" width="64">'

async function prepare(page: Page, blocks: string[]) {
  const id = await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    return id
  }, blocks.join('\n\n'))
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toBeEditable()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const image = (name: string) => editor.getByAltText(name, { exact: true })
  return { id, editor, image, indicator: page.locator('.selection-indicator') }
}

test('voltar pela árvore conserva imagens intercaladas, último clique e leitura longe da seleção', async ({ page, dataDir }) => {
  await copyFile('build/icon.png', join(dataDir, 'assets', file))
  const lines = Array.from({ length: 100 }, (_, i) => 'Trecho ' + i)
  const { image, editor, indicator } = await prepare(page, [
    'Antes', photo('Primeira'), photo('Fora'), ...lines, photo('Última'), 'Depois',
  ])
  await image('Última').click()
  await image('Primeira').click({ modifiers: ['Control'] })
  await expect(indicator).toHaveText('2 imagens selecionadas')
  const passage = editor.getByText('Trecho 50', { exact: true })
  await passage.evaluate(el => el.scrollIntoView({ block: 'center' }))
  const y = (await passage.boundingBox())!.y

  await treeRow(page, project).click()
  await expect(page.getByRole('tab')).toHaveText([project])
  await expect(indicator).toBeHidden()
  await treeRow(page, article).click()
  await expect(page.getByRole('tab')).toHaveText([article])
  await expect(treeRow(page, article)).toBeFocused()
  await expect(indicator).toHaveText('2 imagens selecionadas')
  await expect(image('Primeira')).toHaveClass(/media-range-selected/)
  await expect(image('Última')).toHaveClass(/media-range-selected/)
  await expect(image('Fora')).not.toHaveClass(/media-range-selected/)
  await expect.poll(async () => Math.abs((await passage.boundingBox())!.y - y)).toBeLessThanOrEqual(1)
  await indicator.getByRole('button', { name: '2 imagens selecionadas' }).click()
  await expect(image('Primeira')).toBeInViewport({ ratio: 0.5 })
  await expect(editor.locator('.media-range-selected')).toHaveCount(2)
})

test('Voltar e Avançar restauram uma imagem isolada e uma seleção de texto invertida em notas diferentes', async ({ page, dataDir }) => {
  await copyFile('build/icon.png', join(dataDir, 'assets', file))
  const { image, editor, indicator } = await prepare(page, ['Antes', photo('Figura'), 'Depois'])
  await image('Figura').click()
  await expect(image('Figura')).toHaveClass(/ProseMirror-selectednode/)
  await treeRow(page, project).click()
  const prose = editor.getByText('Ideias para o meu espaço de anotações.', { exact: true })
  await prose.click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  const selected = () => page.evaluate(() => getSelection()?.toString())
  await expect.poll(selected).toBe('Ideias para o meu espaço de anotações.')
  await page.getByRole('button', { name: 'Voltar', exact: true }).click()
  await expect(image('Figura')).toHaveClass(/ProseMirror-selectednode/)
  await expect(image('Figura')).toHaveCSS('outline-style', 'solid')
  await expect(indicator).toBeHidden()
  await page.getByRole('button', { name: 'Avançar', exact: true }).click()
  await expect.poll(selected).toBe('Ideias para o meu espaço de anotações.')
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(selected).toBe('deias para o meu espaço de anotações.')
})

test('trechos separados permanecem selecionados ao trocar, fechar e reabrir a aba na mesma sessão', async ({ page }) => {
  const { editor, indicator } = await prepare(page, ['Alfa', 'Beta', 'Gama'])
  const position = { x: 12, y: 10 }
  await editor.locator('p').first().dblclick({ position })
  await editor.locator('p').last().click({ position, modifiers: ['Control'] })
  const ranges = editor.locator('.text-range-picked')
  await expect(ranges).toHaveText(['Alfa', 'Gama'])
  await openTreeNoteInNewTab(page, project)
  await expect(indicator).toBeHidden()
  await page.getByRole('tab', { name: article }).click()
  await expect(ranges).toHaveText(['Alfa', 'Gama'])
  await page.keyboard.press('Control+w')
  await expect(page.getByRole('tab')).toHaveText([project])
  await page.keyboard.press('Control+Shift+t')
  await expect(ranges).toHaveText(['Alfa', 'Gama'])
  await expect(indicator).toHaveText('2 linhas selecionadas')
  await page.keyboard.press('Control+b')
  await expect(editor.locator('strong')).toHaveText(['Alfa', 'Gama'])
})

for (const via of ['abas', 'árvore com duas abas', 'árvore com uma aba']) {
  test('copiar de outra nota e colar no cursor anterior usando ' + via, async ({ page, app }) => {
    const { editor } = await prepare(page, ['Antes', 'Título ()', 'Depois'])
    const active = page.getByRole('tab', { selected: true })
    const visit = async (name: string) => {
      if (via === 'abas') await page.getByRole('tab', { name, exact: true }).click()
      else await treeRow(page, name).click()
      await expect(active).toHaveText(name)
    }
    if (via !== 'árvore com uma aba') {
      await openTreeNoteInNewTab(page, project)
      await visit(article)
    }
    await editor.getByText('Título ()', { exact: true }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowLeft')
    await visit(project)
    await editor.getByText('Ideias para o meu espaço de anotações.').dblclick({ position: { x: 12, y: 10 } })
    await page.keyboard.press('Control+c')
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Ideias')

    await visit(article)
    await page.keyboard.press('Control+v')
    await expect(editor.locator('p')).toHaveText(['Antes', 'Título (Ideias)', 'Depois'])
    await page.keyboard.press('Control+z')
    await expect(editor.locator('p')).toHaveText(['Antes', 'Título ()', 'Depois'])
    await page.keyboard.press('Control+y')
    await visit(project)
    await visit(article)
    await expect(editor.locator('p')).toHaveText(['Antes', 'Título (Ideias)', 'Depois'])
    await page.keyboard.type(' novas')
    await expect(editor.locator('p').nth(1)).toHaveText('Título (Ideias novas)')
  })
}

test('o cursor no início é lembrado somente se a nota recebeu foco para edição', async ({ page }) => {
  const { editor } = await prepare(page, ['Alfa', 'Beta'])
  const visit = async (name: string) => {
    await treeRow(page, name).click()
    await expect(page.getByRole('tab')).toHaveText([name])
  }
  await visit(project)
  await visit(article)
  await expect(treeRow(page, article)).toBeFocused()
  await editor.locator('p').first().click()
  await page.keyboard.press('Home')
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorOffset)).toBe(0)
  await visit(project)
  await expect(treeRow(page, project)).toBeFocused()
  await treeRow(page, article).press('Enter')
  await expect(page.getByRole('tab')).toHaveText([article])
  await expect(treeRow(page, article)).toBeFocused()
  await visit(project)
  await visit(article)
  await expect(editor).toBeFocused()
  await page.keyboard.type('Antes de ')
  await expect(editor.locator('p').first()).toHaveText('Antes de Alfa')
})

test('Home no início da nota fica gravado mesmo quando a árvore recebe o foco imediatamente', async ({ page }) => {
  const { editor } = await prepare(page, ['Fases da Lua', 'Beta'])
  const line = editor.locator('p').first()
  await line.click()
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorOffset)).toBe('Fases da Lua'.length)
  // Move focus as soon as the native caret reaches the start, before the
  // editor can process the deferred selectionchange after losing focus.
  await treeRow(page, project).evaluate(row => {
    const leave = () => {
      const sel = getSelection()
      if (!sel?.isCollapsed || sel.anchorOffset !== 0) return
      document.removeEventListener('selectionchange', leave, true)
      if (row instanceof HTMLElement) row.focus()
    }
    document.addEventListener('selectionchange', leave, true)
  })
  await page.keyboard.press('Home')
  await expect(treeRow(page, project)).toBeFocused()
  await treeRow(page, project).click()
  await expect(page.getByRole('tab')).toHaveText([project])
  await treeRow(page, article).click()
  await expect(editor).toBeFocused()
  await page.keyboard.insertText('Aula 1 — ')
  await expect(line).toHaveText('Aula 1 — Fases da Lua')
})

test('a árvore descarta o ponto de edição quando muda a revisão da nota fechada', async ({ page }) => {
  const { editor, id } = await prepare(page, ['Alfa', 'Beta'])
  await editor.locator('p').last().click()
  await page.keyboard.press('End')
  await treeRow(page, project).click()
  await expect(page.getByRole('tab')).toHaveText([project])
  await page.evaluate(async id => {
    const api = window.desktop
    const { revision, markdown } = await api.readPage(id)
    await api.savePage(id, markdown.replace('Beta', 'Gama'), revision)
  }, id)
  await treeRow(page, article).click()
  await expect(editor.locator('p').last()).toHaveText('Gama')
  await expect(treeRow(page, article)).toBeFocused()
})

test('clicar na nota na árvore devolve o foco e a direção da seleção sem outro clique', async ({ page }) => {
  const { editor } = await prepare(page, ['Alfa', 'Beta'])
  const selected = () => page.evaluate(() => getSelection()?.toString())
  await editor.locator('p').first().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  await expect.poll(selected).toBe('Alfa')

  await treeRow(page, project).click()
  await expect(page.getByRole('tab')).toHaveText([project])
  await expect(treeRow(page, project)).toBeFocused()
  await treeRow(page, article).click()
  await expect(page.getByRole('tab')).toHaveText([article])
  await expect(editor).toBeFocused()
  await expect.poll(selected).toBe('Alfa')
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(selected).toBe('lfa')
  await page.keyboard.press('Control+b')
  await expect(editor.locator('strong')).toHaveText('lfa')
})

test('clicar na árvore retoma trechos separados de uma aba já aberta', async ({ page }) => {
  const { editor } = await prepare(page, ['Alfa', 'Beta', 'Gama'])
  await openTreeNoteInNewTab(page, project)
  await treeRow(page, article).click()
  await expect(page.getByRole('tab', { selected: true })).toHaveText(article)
  const position = { x: 12, y: 10 }
  await editor.locator('p').first().dblclick({ position })
  await editor.locator('p').last().click({ position, modifiers: ['Control'] })
  await expect(editor.locator('.text-range-picked')).toHaveText(['Alfa', 'Gama'])

  await treeRow(page, project).click()
  await expect(page.getByRole('tab', { selected: true })).toHaveText(project)
  await treeRow(page, article).click()
  await expect(page.getByRole('tab', { selected: true })).toHaveText(article)
  await expect(editor).toBeFocused()
  await page.keyboard.press('Control+b')
  await expect(editor.locator('strong')).toHaveText(['Alfa', 'Gama'])
})

test('abrir pelo teclado mantém o foco na árvore e a seleção visível até focar a nota', async ({ page }) => {
  const { editor } = await prepare(page, ['Alfa', 'Beta'])
  const highlighted = () => page.evaluate(() => [...CSS.highlights.get('note-selection') ?? []].join(''))
  await editor.locator('p').first().dblclick({ position: { x: 12, y: 10 } })
  await treeRow(page, project).click()
  await expect(page.getByRole('tab')).toHaveText([project])
  await expect.poll(highlighted).toBe('')
  await treeRow(page, article).press('Enter')
  await expect.poll(highlighted).toBe('Alfa')
  await expect(treeRow(page, article)).toBeFocused()
  await treeRow(page, article).click()
  await expect(editor).toBeFocused()
  await expect.poll(highlighted).toBe('')
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Alfa')
})

test('a restauração do texto respeita o foco movido para outra linha durante a abertura', async ({ page }) => {
  const { editor } = await prepare(page, ['Alfa', 'Beta'])
  await editor.locator('p').first().dblclick({ position: { x: 12, y: 10 } })
  await treeRow(page, project).click()
  await expect(page.getByRole('tab')).toHaveText([project])
  // Move before the asynchronous page read completes, even on fast machines.
  await treeRow(page, article).evaluate((row: HTMLElement) => {
    row.focus()
    row.click()
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  })
  await expect(page.getByRole('tab')).toHaveText([article])
  await expect(treeRow(page, 'Administrativo')).toBeFocused()
  await expect.poll(() => page.evaluate(() => [...CSS.highlights.get('note-selection') ?? []].join(''))).toBe('Alfa')
})

test('uma nova revisão de mesmo tamanho invalida a seleção ativa da aba', async ({ page, dataDir }) => {
  await copyFile('build/icon.png', join(dataDir, 'assets', file))
  const { id, image } = await prepare(page, ['Antes', photo('Antiga'), 'Depois'])
  await image('Antiga').click()
  await expect(image('Antiga')).toHaveClass(/ProseMirror-selectednode/)
  await openTreeNoteInNewTab(page, project)
  await page.evaluate(async id => {
    const api = window.desktop
    const { revision, markdown } = await api.readPage(id)
    await api.savePage(id, markdown.replace('Antiga', 'Mudada'), revision)
  }, id)
  await page.getByRole('tab', { name: article }).click()
  await expect(image('Mudada')).toBeVisible()
  await expect(image('Mudada')).not.toHaveClass(/ProseMirror-selectednode|media-range-selected/)
})
