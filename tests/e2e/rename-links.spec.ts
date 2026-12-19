import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'
import { treeRow } from './tree'

const prompt = (page: Page) => page.getByRole('dialog', { name: 'Atualizar nomes dos links?', exact: true })
const reviewDialog = (page: Page) => page.getByRole('dialog', { name: 'Revisar links', exact: true })
const confirmDialog = (page: Page) => page.getByRole('dialog', { name: 'Confirmar atualização dos nomes' })
const read = (page: Page, id: string) => page.evaluate(async id => (await window.desktop.readPage(id)).markdown.trim(), id)

async function renameTitle(page: Page, title: string) {
  const heading = page.locator('.paper .page-name')
  await heading.getByRole('button').dblclick()
  const input = heading.getByRole('textbox', { name: 'Nome da nota' })
  await input.fill(title)
  await input.press('Enter')
  await expect(heading).toHaveText(title)
}

async function createReference(page: Page, label: string) {
  return page.evaluate(async label => {
    const api = window.desktop
    const target = (await api.preferences()).lastPageId!
    const text = '[' + label + '](arvotsuki://note/' + target + ')'
    const note = await api.create('page', null, 'Comentário', text)
    return { id: note.id, text }
  }, label)
}

test('a seleção pelo título anterior protege aliases e ignora o mesmo texto com outro destino', async ({ page }) => {
  const data = await page.evaluate(async () => {
    const api = window.desktop
    const target = (await api.preferences()).lastPageId!
    const other = (await api.list()).find(item => item.name === 'ArcoVerde')!
    const href = 'arvotsuki://note/' + target
    const link = '[Artigo 5º](' + href + ')'
    const suffix = ' e [Meu alias](' + href + ') e [Artigo 5º](arvotsuki://note/' + other.id + ').'
    const a = await api.create('page', null, 'Ficha', link + suffix)
    const b = await api.create('page', other.parentId, 'Resumo', link)
    await api.setPreferences({ showLinkCounts: false })
    return { a: a.id, b: b.id, href, link, suffix }
  })
  await page.reload()
  await renameTitle(page, 'Garantias')
  await expect(prompt(page).getByRole('button', { name: 'Manter textos' })).toBeFocused()
  await prompt(page).getByRole('button', { name: 'Revisar links…' }).click()
  const review = reviewDialog(page)
  const rows = review.getByRole('list', { name: 'Ocorrências' })
  await expect(rows.getByRole('checkbox')).toHaveCount(3)
  await expect(rows.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await expect(review.getByRole('checkbox', { name: /Selecionar todos/ })).toHaveCount(0)
  await review.getByRole('checkbox', { name: 'Selecionar links com o título anterior (2)' }).check()
  await expect(rows.getByRole('checkbox', { checked: true })).toHaveCount(2)
  await expect(rows.getByRole('checkbox', { name: /Meu alias/ })).not.toBeChecked()
  await review.getByRole('button', { name: 'Conferir seleção' }).click()
  expect(await read(page, data.a)).toBe(data.link + data.suffix)
  await expect(confirmDialog(page).getByRole('button', { name: 'Atualizar nomes', exact: true })).toBeDisabled()
  await confirmDialog(page).getByRole('checkbox', { name: /Confirmo a substituição.*2 links/ }).check()
  await confirmDialog(page).getByRole('button', { name: 'Atualizar nomes', exact: true }).click()
  const updated = '[Garantias](' + data.href + ')'
  await expect.poll(() => read(page, data.a)).toBe(updated + data.suffix)
  await expect.poll(() => read(page, data.b)).toBe(updated)
})

test('F2 na árvore oferece revisão por ocorrência apenas para a nota renomeada, inclusive aliases', async ({ page }) => {
  const data = await page.evaluate(async () => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    const target = (await api.list()).find(item => item.name === 'ArcoVerde')!
    const href = 'arvotsuki://note/' + target.id
    const text = '[ArcoVerde](' + href + ') e [Apelido](' + href + ') e [Projeto](' + href +
      ') e [Outro destino](arvotsuki://note/' + source + ').'
    await api.savePage(source, text, (await api.readPage(source)).revision)
    return { source, text }
  })
  await page.reload()
  await treeRow(page, 'ArcoVerde').press('F2')
  const rename = page.getByRole('dialog', { name: 'Renomear', exact: true })
  await rename.getByLabel('Nome').fill('Projeto')
  await rename.getByRole('button', { name: 'Salvar' }).click()
  await prompt(page).getByRole('button', { name: 'Revisar links…' }).click()
  const review = reviewDialog(page)
  const rows = review.getByRole('list', { name: 'Ocorrências' })
  await expect(rows.getByRole('checkbox')).toHaveCount(2)
  await expect(rows.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await expect(rows.getByRole('checkbox', { name: /ArcoVerde/ })).toBeVisible()
  await rows.getByRole('checkbox', { name: /Apelido/ }).check()
  await review.getByRole('button', { name: 'Conferir seleção' }).click()
  const confirm = confirmDialog(page)
  const update = confirm.getByRole('button', { name: 'Atualizar nomes', exact: true })
  await expect(update).toBeDisabled()
  expect(await read(page, data.source)).toBe(data.text)
  const consent = confirm.getByRole('checkbox', { name: /Confirmo a substituição.*1 possível alias/ })
  await consent.check()
  await confirm.getByRole('button', { name: 'Voltar' }).click()
  await review.getByRole('button', { name: 'Conferir seleção' }).click()
  await expect(consent).not.toBeChecked()
  await expect(update).toBeDisabled()
  await consent.check()
  await update.click()
  await expect.poll(() => read(page, data.source)).toBe(data.text.replace('[Apelido]', '[Projeto]'))
})

test('a seleção em grupo não inclui aliases, mesmo nas outras páginas de resultados', async ({ page }) => {
  const data = await page.evaluate(async () => {
    const api = window.desktop
    const target = (await api.preferences()).lastPageId!
    const href = 'arvotsuki://note/' + target
    const aliases = Array.from({ length: 2000 }, (_, i) => '[Alias ' + i + '](' + href + ')').join('\n\n')
    const note = await api.create('page', null, 'Índice', aliases + '\n\n[Artigo 5º](' + href + ')')
    return { id: note.id, expected: aliases + '\n\n[Garantias](' + href + ')' }
  })
  await page.reload()
  await renameTitle(page, 'Garantias')
  await expect(prompt(page)).toContainText('2000 links')
  await prompt(page).getByRole('button', { name: 'Revisar links…' }).click()
  const review = reviewDialog(page)
  await review.getByRole('checkbox', { name: 'Selecionar links com o título anterior (1)' }).check()
  await review.getByRole('button', { name: 'Conferir seleção' }).click()
  const confirm = confirmDialog(page)
  await expect(confirm.getByRole('listitem')).toHaveCount(1)
  await expect(confirm.getByRole('listitem')).toContainText('Artigo 5º')
  await confirm.getByRole('button', { name: 'Atualizar nomes', exact: true }).click()
  await expect.poll(async () => (await read(page, data.id)) === data.expected).toBe(true)
})

test('um texto já atualizado não pede revisão e manter os textos não desfaz a renomeação', async ({ page }) => {
  const data = await createReference(page, 'Garantias')
  await page.reload()
  await renameTitle(page, 'Garantias')
  await expect(prompt(page)).toHaveCount(0)
  await renameTitle(page, 'Direitos')
  await prompt(page).getByRole('button', { name: 'Manter textos' }).click()
  await expect(prompt(page)).toHaveCount(0)
  await expect(treeRow(page, 'Direitos')).toBeVisible()
  expect(await read(page, data.id)).toBe(data.text)
})

test('a preferência de revisão começa ligada e desativá-la mantém os textos sem perguntar', async ({ page }) => {
  const data = await createReference(page, 'Artigo 5º')
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const prefs = page.getByRole('dialog', { name: 'Preferências' })
  await prefs.getByRole('searchbox').fill('renomear')
  const toggle = prefs.getByLabel('Revisar links após renomear')
  await expect(toggle).toBeChecked()
  await toggle.uncheck()
  await prefs.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(prefs).toBeHidden()
  await page.reload()
  expect(await page.evaluate(async () => (await window.desktop.preferences()).reviewLinksOnRename)).toBe(false)
  await renameTitle(page, 'Garantias')
  await expect(prompt(page)).toHaveCount(0)
  await treeRow(page, 'Comentário').click()
  await expect(page.getByRole('textbox', { name: 'Conteúdo da nota' }).getByRole('link', { name: 'Artigo 5º' })).toBeVisible()
  expect(await read(page, data.id)).toBe(data.text)
})
