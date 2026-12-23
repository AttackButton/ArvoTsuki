import type { Page } from '@playwright/test'
import type { Preferences } from '../../src/shared/api'
import { expect, test } from './studyFixture'

async function prepare(page: Page, preferences: Partial<Preferences> = {}) {
  await page.evaluate(async prefs => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Texto.', (await api.readPage(id)).revision)
    await api.setPreferences({ showLinkCounts: false, ...prefs })
  }, preferences)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.press('Control+End')
  await editor.press('Enter')
  return {
    editor, line: editor.locator('p').last(),
    tags: page.getByRole('listbox', { name: 'Sugestões de tags' }),
    links: page.getByRole('group', { name: 'Sugestões de links' }),
    math: page.getByRole('group', { name: 'Sugestão de fórmula' }),
    toTag: page.getByRole('button', { name: /Mudar para tag/ }),
    toLink: page.getByRole('button', { name: /Mudar para link/ }),
  }
}

async function library(page: Page) {
  return page.evaluate(async () => ({
    items: (await window.desktop.list()).map(item => item.id),
    pending: (await window.desktop.preferences()).pendingNoteLinks,
    tags: await window.desktop.tags(),
  }))
}

test('a expressão passa pelos três modos e a prévia só vira fórmula ao confirmar', async ({ page }) => {
  const { editor, line, tags, links, math } = await prepare(page)
  const before = await library(page)
  await page.keyboard.type('Veja [[x^2')
  await expect(links).toBeVisible()
  await editor.press('Control+Space')
  await expect(tags).toBeVisible()
  await expect(line).toHaveText('Veja #"x^2"')
  await editor.press('Control+Space')
  await expect(line).toHaveText('Veja $x^2')
  await expect(math.locator('.katex')).toBeVisible()
  await expect(tags).toBeHidden()
  await expect(links).toBeHidden()
  await expect(line.locator('.math-inline')).toHaveCount(0)
  await editor.press('Control+Space')
  await expect(line).toHaveText('Veja [[x^2')
  await expect(links).toBeVisible()
  await page.getByRole('button', { name: 'Mudar para fórmula' }).click()
  await expect(math).toBeVisible()
  await expect(editor).toBeFocused()
  await editor.press('Enter')
  await expect(math).toBeHidden()
  await expect(line.locator('.math-inline .katex')).toBeVisible()
  expect(await library(page)).toEqual(before)
  await editor.press('Control+z')
  await expect(line).toHaveText('Veja $x^2')
  await editor.press('Control+Shift+z')
  await expect(line.locator('.math-inline .katex')).toBeVisible()
  await editor.press('Control+s')
  await page.reload()
  await expect(line.locator('.math-inline .katex')).toBeVisible()
})

test('Ctrl+Espaço alterna o caminho com espaços, mantém o cursor e só cria a tag ao confirmar', async ({ page }) => {
  const { editor, line, tags, links } = await prepare(page)
  const before = await library(page)
  await page.keyboard.type('Consulte #"teste teste/Direito Civil"')
  await expect(tags).toBeVisible()
  await page.keyboard.press('Control+Space')
  await expect(line).toHaveText('Consulte $teste teste/Direito Civil')
  await page.keyboard.press('Control+Space')
  await expect(line).toHaveText('Consulte [[teste teste/Direito Civil')
  await expect(tags).toBeHidden()
  await expect(links).toBeVisible()
  await expect(editor).toBeFocused()
  await page.keyboard.type(' II')
  await page.keyboard.press('Control+Space')
  await expect(line).toHaveText('Consulte #"teste teste/Direito Civil II"')
  await expect(links).toBeHidden()
  await expect(tags).toBeVisible()
  expect(await library(page)).toEqual(before)
  await page.keyboard.press('Tab')
  await expect(line.locator('.inline-tag')).toHaveText('#teste teste/Direito Civil II')
  await page.keyboard.type('agora')
  await expect(line).toHaveText('Consulte #teste teste/Direito Civil II agora')
  await editor.press('Control+s')
  await page.reload()
  await expect(line.locator('.inline-tag')).toHaveText('#teste teste/Direito Civil II')
  await expect(editor.getByRole('link')).toHaveCount(0)
})

test('os botões alternam prefixos vazios e permitem concluir um link sem criar a tag', async ({ page }) => {
  const { editor, line, links, toTag, toLink } = await prepare(page)
  const before = await library(page)
  await page.keyboard.type('[[')
  await toTag.click()
  await expect(editor).toBeFocused()
  await expect(line).toHaveText('#')
  await expect(page.getByText('Digite #tag ou #"tag com espaços".')).toBeVisible()
  await expect(toLink).toBeVisible()
  await toLink.click()
  await expect(editor).toBeFocused()
  await expect(line).toHaveText('[[')
  await expect(links).toBeVisible()
  await page.keyboard.press('Control+Space')
  await page.keyboard.type('ArcoVerde')
  await expect(line).toHaveText('#ArcoVerde')
  await toLink.click()
  await expect(editor).toBeFocused()
  await expect(links.getByRole('button', { name: 'Nota · Projetos › ArcoVerde' })).toBeVisible()
  await expect(line).toHaveText('[[ArcoVerde')
  await expect(editor.getByRole('link')).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(line.getByRole('link', { name: 'ArcoVerde' })).toHaveAttribute('href', /^folio-local:\/\/note\//)
  expect(await library(page)).toEqual(before)
})

test('Esc mantém a conversão como texto e o histórico isola a troca no meio da linha', async ({ page }) => {
  const { line, tags, links } = await prepare(page)
  const before = await library(page)
  await page.keyboard.type('depois')
  await page.keyboard.press('Home')
  await page.keyboard.type('Antes [[Direito Civil')
  await page.keyboard.press('Control+Space')
  await expect(line).toHaveText('Antes #"Direito Civil"depois')
  await expect(tags).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+Space')
  await expect(tags).toBeHidden()
  await expect(links).toBeHidden()
  await expect(line).toHaveText('Antes #"Direito Civil"depois')
  await page.keyboard.press('Control+z')
  await expect(line).toHaveText('Antes [[Direito Civildepois')
  await page.keyboard.press('Control+Shift+z')
  await expect(line).toHaveText('Antes #"Direito Civil"depois')
  await page.keyboard.type(', ')
  await expect(line).toHaveText('Antes #"Direito Civil", depois')
  expect(await library(page)).toEqual(before)
})

test('alternar uma busca combinada mantém as aspas do filtro e ignora a repetição automática', async ({ page }) => {
  const { editor, line, tags, links } = await prepare(page)
  const source = '[[artigo #"Direito Civil"'
  const before = await library(page)
  await page.keyboard.type(source)
  await page.keyboard.down('Control')
  await page.keyboard.down('Space')
  await expect(tags).toBeVisible()
  await page.keyboard.down('Space')
  await page.keyboard.up('Space')
  await page.keyboard.up('Control')
  await expect(line).toHaveText('#“artigo #"Direito Civil"”')
  await editor.press('Control+Space')
  await expect(line).toHaveText('$artigo #"Direito Civil"')
  await editor.press('Control+Space')
  await expect(links).toBeVisible()
  await expect(line).toHaveText(source)
  await editor.press('Escape')
  expect(await library(page)).toEqual(before)
})

test('a volta imediata preserva a escolha de inserir só no cabeçalho', async ({ page }) => {
  const { editor, line, links } = await prepare(page)
  await page.keyboard.type('#“Minha tag”')
  const headerOnly = page.getByRole('checkbox', { name: 'Só no cabeçalho' })
  await headerOnly.check()
  await editor.press('Control+Space')
  await expect(line).toHaveText('$Minha tag')
  await editor.press('Control+Space')
  await expect(links).toBeVisible()
  await editor.press('Control+Space')
  await expect(line).toHaveText('#“Minha tag”')
  await expect(headerOnly).toBeChecked()
  await editor.press('Enter')
  await expect(line).toHaveText('')
  await expect(page.getByRole('group', { name: 'Tags da nota' })).toContainText('Minha tag')
})

test('a tecla personalizada vale apenas na sugestão explícita', async ({ page }) => {
  const { line, tags, links, toTag } = await prepare(page, { linkSuggestionsProse: true, shortcuts: { cycleSuggestion: 'F8' } })
  await page.keyboard.type('ArcoV')
  await expect(links).toBeVisible()
  await expect(toTag).toBeHidden()
  await page.keyboard.press('F8')
  await expect(line).toHaveText('ArcoV')
  await page.keyboard.press('Escape')
  await page.keyboard.type(' [[Notas')
  await expect(toTag).toBeVisible()
  await page.keyboard.press('Control+Space')
  await expect(line).toHaveText('ArcoV [[Notas')
  await page.keyboard.press('F8')
  await expect(tags).toBeVisible()
  await expect(line).toHaveText('ArcoV #Notas')
})

for (const [text, prefs, panel, button] of [
  ['[[Notas', { typedTags: 'off' }, 'links', 'toTag'],
  ['#Notas', { linkSuggestionsExplicit: false }, 'tags', 'toLink'],
] as const) {
  test(`o ciclo em ${text} respeita a desativação do outro modo`, async ({ page }) => {
    const ui = await prepare(page, prefs)
    await page.keyboard.type(text)
    await expect(ui[panel]).toBeVisible()
    await expect(ui[button]).toBeHidden()
    await page.keyboard.press('Control+Space')
    await expect(ui.math).toBeVisible()
    await expect(ui.line).toHaveText('$Notas')
    await page.keyboard.press('Control+Space')
    await expect(ui.line).toHaveText(text)
  })
}

test('com fórmulas desligadas, a alternância original continua entre tag e link', async ({ page }) => {
  const ui = await prepare(page, { enableMath: false })
  await page.keyboard.type('#Notas')
  await expect(ui.tags).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mudar para fórmula' })).toBeHidden()
  await page.keyboard.press('Control+Space')
  await expect(ui.line).toHaveText('[[Notas')
  await page.keyboard.press('Control+Space')
  await expect(ui.line).toHaveText('#Notas')
})

test('Tab mantém o recuo de lista e a navegação na tabela com a prévia de fórmula ativa', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, '- Pai\n- Filho\n\n| A | B |\n| --- | --- |\n| Início | Fim |', (await api.readPage(id)).revision)
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const preview = page.getByRole('group', { name: 'Sugestão de fórmula' })
  const cells = editor.locator('td')
  await editor.locator('li p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' $x^2')
  await expect(preview).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(editor.locator('li li')).toHaveText('Filho $x^2')
  await expect(preview).toBeHidden()
  await cells.first().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' $y')
  await expect(preview).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(preview).toBeHidden()
  await page.keyboard.type('Outra ')
  await expect(cells).toHaveText(['Início $y', 'Outra Fim'])
  await expect(editor.locator('.math-inline')).toHaveCount(0)
})

test('crases protegem o TeX literal e o rascunho de fórmula preserva texto de marcação', async ({ page }) => {
  const { editor, line, links, tags, math } = await prepare(page)
  await page.keyboard.type('`$x^2$` e `exemplo $y$`')
  await expect(line.locator('code')).toHaveText(['$x^2$', 'exemplo $y$'])
  await expect(line.locator('.math-inline')).toHaveCount(0)
  await page.keyboard.type(' $\\text{#Notas e ==teste==}')
  await expect(math).toBeVisible()
  await expect(tags).toBeHidden()
  await expect(links).toBeHidden()
  await expect(line.locator('mark')).toHaveCount(0)
  await editor.press('Escape')
  await page.keyboard.type('$')
  await expect(math).toBeHidden()
  await expect(line.locator('.math-inline')).toHaveCount(0)
  await editor.press('Control+s')
  await page.reload()
  await expect(line.locator('code')).toHaveText(['$x^2$', 'exemplo $y$'])
  await expect(line).toContainText('$\\text{#Notas e ==teste==}$')
  await expect(line.locator('.math-inline')).toHaveCount(0)
})
