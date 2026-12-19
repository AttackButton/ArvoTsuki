import type { Page } from '@playwright/test'
import { test, expect } from './electronFixture'

const source = '| Nome | Cor |\n| --- | --- |\n| **Ana** | *Azul* |\n| Rui | Verde |'
const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const action = (page: Page, name: string) => page.locator('.popup').getByRole('button', { name, exact: true })

async function open(page: Page, markdown = source + '\n\nFim') {
  await page.evaluate(async text => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, text, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  const note = editor(page)
  await expect(note).toBeEditable()
  return note
}

async function copy(page: Page) {
  await editor(page).locator('td').first().click({ button: 'right' })
  await action(page, 'Copiar tabela inteira').click()
  await editor(page).locator(':scope > p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
}

async function paste(page: Page, mode: string) {
  await editor(page).locator(':scope > p').last().click({ button: 'right' })
  await action(page, 'Colar tabela').click()
  await expect(page.locator('.popup button').first()).toHaveAccessibleName('Colar como tabela')
  await action(page, mode).click()
}

test('a colagem padrão conserva a tabela, e cada conversão de texto pode ser desfeita em um passo', async ({ page }) => {
  const note = await open(page)
  await copy(page)
  const paragraphs = note.locator(':scope > p')
  const tables = note.locator('table')
  await paste(page, 'Colar como tabela')
  await expect(tables).toHaveCount(2)
  await expect(tables.last().locator('strong')).toHaveText('Ana')
  await page.keyboard.press('Control+z')
  await expect(tables).toHaveCount(1)

  for (const [mode, lines] of [
    ['Separar por tabulação', ['Nome\tCor', 'Ana\tAzul', 'Rui\tVerde']],
    ['Separar por travessão', ['Nome — Cor', 'Ana — Azul', 'Rui — Verde']],
    ['Uma célula por linha', ['Nome', 'Cor', '', 'Ana', 'Azul', '', 'Rui', 'Verde']],
    ['Usar cabeçalho como rótulo', ['Nome: Ana', 'Cor: Azul', '', 'Nome: Rui', 'Cor: Verde']],
  ] as const) {
    await paste(page, mode)
    await expect.poll(() => paragraphs.allTextContents()).toEqual(['Fim', ...lines])
    await expect(tables).toHaveCount(1)
    await page.keyboard.press('Control+z')
    await expect(paragraphs).toHaveText(['Fim', ''])
  }
  await paste(page, 'Lista hierárquica')
  await expect(note.locator(':scope > ul > li > p')).toHaveText(['Ana', 'Rui'])
  await expect(note.locator(':scope > ul > li > ul > li')).toHaveText(['Azul', 'Verde'])
  await page.keyboard.press('Control+z')
  await expect(note.locator('ul')).toHaveCount(0)
})

test('a prévia personalizada lembra só a configuração confirmada e Ctrl+V sempre cola a tabela', async ({ page }) => {
  const note = await open(page, source.replace('Rui', '') + '\n\nFim')
  await copy(page)
  const dialog = page.getByRole('dialog', { name: 'Personalizar colagem da tabela' })
  const columns = dialog.getByLabel('Separador de colunas')
  const custom = dialog.getByLabel('Separador personalizado de colunas')
  const preview = dialog.getByRole('region', { name: 'Prévia da colagem' })
  await paste(page, 'Personalizar…')
  await columns.selectOption('custom')
  await custom.fill(' / ')
  await dialog.getByLabel('Separador de linhas').selectOption('dash')
  await dialog.getByLabel('Percurso').selectOption('column')
  await dialog.getByLabel('Incluir cabeçalho').uncheck()
  await dialog.getByLabel('Ignorar células vazias').check()
  await dialog.getByLabel('Manter formatação do texto').check()
  await expect(preview).toHaveText('Ana — Azul / Verde')
  await dialog.getByRole('button', { name: 'Colar', exact: true }).click()
  const last = note.locator(':scope > p').last()
  await expect(last).toHaveText('Ana — Azul / Verde')
  await expect(last.locator('strong')).toHaveText('Ana')
  await expect(last.locator('em')).toHaveText('Azul')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+v')
  await expect(note.locator('table')).toHaveCount(2)
  await note.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain(' / Verde')
  await page.reload()
  await expect(note.locator('table')).toHaveCount(2)
  await expect(note.locator(':scope > p strong')).toHaveText('Ana')
  await paste(page, 'Personalizar…')
  await expect(custom).toHaveValue(' / ')
  await expect(preview).toHaveText('Ana — Azul / Verde')
  await columns.selectOption('tab')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await paste(page, 'Personalizar…')
  await expect(custom).toHaveValue(' / ')
  await page.keyboard.press('Escape')
  await expect(note.locator('table')).toHaveCount(2)
})

test('aceita Markdown e texto tabulado pelo menu de teclado sem alterar a área de transferência', async ({ app, page }) => {
  const note = await open(page, 'Antes')
  await note.press('Control+End')
  await note.press('Enter')
  for (const text of [source, 'Nome\tCor\nAna\tAzul\nRui\tVerde']) {
    await app.evaluate(({ clipboard }, value) => clipboard.writeText(value), text)
    await note.press('Shift+F10')
    await action(page, 'Colar tabela').press('ArrowRight')
    await action(page, 'Separar por travessão').click()
    await expect(note.locator('p')).toHaveText(['Antes', 'Nome — Cor', 'Ana — Azul', 'Rui — Verde'])
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(text)
    await page.keyboard.press('Control+z')
    await expect(note.locator('p')).toHaveText(['Antes', ''])
  }
})

test('uma coluna copiada pode ser colada como texto sem apagar as células da seleção', async ({ page }) => {
  const note = await open(page)
  const box = (await note.locator('th').first().boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + 1)
  await note.getByRole('button', { name: 'Selecionar coluna 1', exact: true }).click()
  await expect(note.locator('.selectedCell')).toHaveCount(3)
  await note.locator('td').first().click({ button: 'right' })
  await action(page, 'Copiar seleção como tabela').click()
  await note.locator('td').first().click({ button: 'right' })
  await action(page, 'Colar tabela').click()
  await expect(action(page, 'Colar como tabela')).toBeEnabled()
  await expect(action(page, 'Separar por tabulação')).toBeDisabled()
  await page.keyboard.press('Escape')
  await note.locator(':scope > p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await paste(page, 'Separar por tabulação')
  await expect(note.locator(':scope > p')).toHaveText(['Fim', 'Nome', 'Ana', 'Rui'])
  await expect(note.locator('td')).toHaveText(['Ana', 'Azul', 'Rui', 'Verde'])
})

test('Colar como tabela permite revisar texto de PDF alinhado por espaços', async ({ app, page }) => {
  const note = await open(page, 'Antes')
  await note.press('Control+End')
  await note.press('Enter')
  const text = 'Produto    Quantidade\nCaneta     12'
  await app.evaluate(({ clipboard }, value) => clipboard.writeText(value), text)
  await paste(page, 'Colar como tabela')
  const dialog = page.getByRole('dialog', { name: 'Colar como tabela' })
  await expect(dialog.getByLabel('Cole o texto da tabela')).toHaveValue(text)
  await dialog.getByRole('button', { name: 'Inserir' }).click()
  await expect(note.locator('td, th')).toHaveText(['Produto', 'Quantidade', 'Caneta', '12'])
})
