import { once } from 'node:events'
import type { Page } from '@playwright/test'
import { expect, launch, test } from './studyFixture'
import { treeRow } from './tree'

const body = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const marker = (page: Page, number: number) => body(page).getByRole('button', { name: 'Ir à nota de rodapé ' + number, exact: true })
const footer = (page: Page) => page.getByRole('region', { name: 'Notas de rodapé' })
const form = (page: Page) => page.getByRole('dialog', { name: 'Inserir nota de rodapé', exact: true })

async function loadText(page: Page, markdown: string) {
  await page.evaluate(async text => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, text, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  await expect(body(page)).toBeVisible()
}

async function openInsert(page: Page) {
  await page.getByRole('button', { name: 'Editar', exact: true }).click()
  await page.getByRole('button', { name: 'Inserir nota de rodapé…', exact: true }).click()
}

async function insert(page: Page, text: string) {
  await form(page).getByRole('textbox', { name: 'Texto da nota de rodapé' }).fill(text)
  await form(page).getByRole('button', { name: 'Inserir', exact: true }).click()
  await expect(form(page)).toBeHidden()
}

test('o rodapé usa o mesmo glifo e atalho em Editar e no menu da linha', async ({ page }) => {
  await loadText(page, 'Uma referência.')
  const item = page.getByRole('button', { name: 'Inserir nota de rodapé…', exact: true })
  await page.getByRole('button', { name: 'Editar', exact: true }).click()
  await expect(item.locator('svg[aria-hidden="true"]')).toBeVisible()
  await expect(item.locator('kbd')).toHaveText('Ctrl+Shift+N')
  await page.keyboard.press('Escape')
  await body(page).getByText('Uma referência.').click({ button: 'right' })
  await expect(item.locator('svg[aria-hidden="true"]')).toBeVisible()
  await expect(item.locator('kbd')).toHaveText('Ctrl+Shift+N')
  await item.click()
  await insert(page, 'Referência pelo menu.')
  await expect(marker(page, 1)).toHaveAttribute('title', 'Referência pelo menu.')
})

test('uma definição citada duas vezes edita os dois números e volta à ocorrência escolhida', async ({ page }) => {
  await loadText(page, 'Primeiro[^fonte].\n\nSegundo[^fonte].\n\n[^fonte]: Fonte comum.')
  const refs = marker(page, 1)
  await expect(refs).toHaveCount(2)
  await expect(footer(page).getByRole('listitem')).toHaveCount(1)
  await refs.last().click({ button: 'right' })
  await page.getByRole('button', { name: 'Editar nota de rodapé…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Editar nota de rodapé' })
  await dialog.getByRole('textbox', { name: 'Texto da nota de rodapé' }).fill('Edição revisada.')
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(refs.first()).toHaveAttribute('title', 'Edição revisada.')
  await expect(refs.last()).toHaveAttribute('title', 'Edição revisada.')
  await refs.last().click()
  await footer(page).getByRole('button', { name: 'Voltar à referência 1' }).click()
  await page.keyboard.type('!')
  expect(await refs.last().evaluate(el => el.nextSibling?.textContent)).toBe('!.')
})

test('Ctrl+Shift+N insere a referência depois da seleção, renumera, percorre os dois sentidos e preserva as notas ao reabrir', async ({ app, page, dataDir }) => {
  await loadText(page, 'Início.\n\n**Trecho** final.')
  await body(page).getByText('Trecho', { exact: true }).dblclick()
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Trecho')
  await page.keyboard.press('Control+Shift+n')
  const input = form(page).getByRole('textbox', { name: 'Texto da nota de rodapé' })
  await expect(input).toBeFocused()
  const compact = (await input.boundingBox())!.height
  await form(page).getByRole('button', { name: 'Expandir caixa de texto' }).click()
  expect((await input.boundingBox())!.height).toBeGreaterThan(compact)
  await form(page).getByRole('button', { name: 'Recolher caixa de texto' }).click()
  expect((await input.boundingBox())!.height).toBe(compact)
  await insert(page, 'Comentário do trecho.')
  await expect(marker(page, 1)).toHaveAttribute('title', 'Comentário do trecho.')
  expect(await marker(page, 1).evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el.closest('p')!)
    range.setEndBefore(el)
    return range.toString()
  })).toBe('Trecho')
  await expect(body(page).locator('strong')).toHaveText('Trecho')

  await body(page).getByText('Início.', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Control+Shift+n')
  await insert(page, 'Comentário inicial.')
  await expect(marker(page, 1)).toHaveAttribute('title', 'Comentário inicial.')
  const second = marker(page, 2)
  await expect(second).toHaveAttribute('title', 'Comentário do trecho.')
  await second.click()
  const back = footer(page).getByRole('button', { name: 'Voltar à referência 2' })
  await expect(back).toBeFocused()
  await back.click()
  await expect(body(page)).toBeFocused()
  await page.keyboard.type('!')
  expect(await second.evaluate(el => el.nextSibling?.textContent?.startsWith('!'))).toBe(true)

  const exited = once(app.process(), 'exit')
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await Promise.all([closed, exited])
  const reopened = await launch(dataDir)
  try {
    const next = await reopened.firstWindow()
    await expect(footer(next).getByRole('listitem')).toHaveText(['1.Comentário inicial.', '2.Comentário do trecho.'])
    await expect(marker(next, 2)).toHaveAttribute('title', 'Comentário do trecho.')
    await expect(body(next)).toContainText('Trecho! final.')
  } finally { await reopened.close() }
})

test('copiar pelo menu do rodapé guarda os destinos rápidos e permite criar só na nota escolhida', async ({ page }) => {
  await loadText(page, 'Fonte principal.')
  await body(page).getByText('Fonte principal.').click()
  await page.keyboard.press('End')
  await openInsert(page)
  await insert(page, 'Primeira observação.')

  await footer(page).getByText('Primeira observação.', { exact: true }).click({ button: 'right' })
  await page.getByRole('button', { name: 'Copiar nota de rodapé para…' }).click()
  const copy = page.getByRole('dialog', { name: 'Copiar nota de rodapé' })
  const destination = 'Projetos › ArcoVerde'
  const filter = copy.getByRole('searchbox', { name: 'Pesquisar notas de destino' })
  await filter.fill('Projetos / ArcoVerde')
  await expect(copy.getByTitle(destination, { exact: true })).toHaveText(destination)
  await filter.fill(destination)
  await copy.getByRole('checkbox', { name: destination, exact: true }).check()
  await copy.getByRole('checkbox', { name: 'Usar estes destinos nas próximas inserções' }).check()
  await copy.getByRole('button', { name: 'Copiar', exact: true }).click()
  await expect(copy).toBeHidden()
  await page.reload()
  await expect(marker(page, 1)).toBeVisible()

  await body(page).getByText('Fonte principal.').click()
  await page.keyboard.press('Home')
  await openInsert(page)
  await form(page).locator('summary').click()
  await expect(form(page).getByRole('checkbox', { name: destination })).toBeChecked()
  await form(page).getByRole('checkbox', { name: 'Incluir na nota atual' }).uncheck()
  await insert(page, 'Somente no destino.')
  await expect(footer(page).getByRole('listitem')).toHaveText(['1.Primeira observação.'])

  await treeRow(page, 'ArcoVerde').click()
  await expect(footer(page).getByRole('listitem')).toHaveText(['1.Primeira observação.', '2.Somente no destino.'])
  await expect(marker(page, 1)).toHaveAttribute('title', 'Primeira observação.')
  await expect(marker(page, 2)).toHaveAttribute('title', 'Somente no destino.')
})
