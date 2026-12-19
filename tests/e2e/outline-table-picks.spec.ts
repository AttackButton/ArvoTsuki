import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const markdown = `Antes

Bloco inicial

- Primeiro
- Segundo

Intervalo

- Pai preservado
  - Título aninhado
    - Filho
      - Neto
  - Irmão preservado
- Parte final
  - Detalhe
- Outro assunto

Separador

- Material extra
  - Anexo

Fim`

async function openOutline(page: Page) {
  const id = await page.evaluate(async text => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, text, (await api.readPage(id)).revision)
    return id
  }, markdown)
  await page.reload()
  const note = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(note).toBeEditable()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const line = (text: string) => note.locator('p').filter({ hasText: text })

  async function marker(text: string, button: 'left' | 'right' = 'left') {
    const item = line(text).locator('xpath=ancestor::li[1]')
    await item.scrollIntoViewIfNeeded()
    const box = (await item.boundingBox())!
    await page.mouse.click(box.x - 12, box.y + 9, { button })
  }
  async function dragPart() {
    const title = line('Bloco inicial')
    await title.scrollIntoViewIfNeeded()
    const { left, right, y } = await title.evaluate(p => {
      const range = document.createRange()
      range.setStart(p.firstChild!, 2)
      range.setEnd(p.firstChild!, 9)
      const box = range.getBoundingClientRect()
      return { left: box.left, right: box.right, y: box.top + box.height / 2 }
    })
    await page.mouse.move(left, y)
    await page.mouse.down()
    await page.mouse.move(right, y, { steps: 10 })
    await page.mouse.up()
  }
  const action = page.getByRole('button', { name: 'Converter em tabela…', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Converter em tabela', exact: true })
  const preview = dialog.getByRole('table', { name: 'Prévia da tabela' })
  return { id, note, line, marker, dragPart, action, dialog, preview }
}

test('Ctrl com linha, marcador e arraste converte os ramos em ordem e preserva pais e irmãos', async ({ page }) => {
  const { id, note, line, marker, dragPart, action, dialog, preview } = await openOutline(page)
  const original = await note.locator('p').allTextContents()
  // The line under the caret is the first pick when the editor has focus.
  await line('Parte final').click()
  await page.keyboard.down('Control')
  await line('Parte final').click({ position: { x: 12, y: 9 } })
  await marker('Título aninhado')
  await dragPart()
  await page.keyboard.up('Control')
  await line('Bloco inicial').click({ button: 'right', position: { x: 3, y: 9 } })
  await action.click()
  await expect(preview.locator('tr')).toHaveCount(2)
  await expect(preview.locator('th')).toHaveText(['Bloco inicial', 'Título aninhado', 'Parte final'])
  await expect(preview.locator('td')).toHaveText([/Primeiro.*Segundo/, /Filho.*Neto/, /Detalhe/])
  await dialog.getByRole('button', { name: 'Converter', exact: true }).click()

  async function expectConverted() {
    await expect(note.locator('th')).toHaveText(['Bloco inicial', 'Título aninhado', 'Parte final'])
    await expect(note.locator('th li')).toHaveCount(0)
    await expect(note.locator('td')).toHaveText(['PrimeiroSegundo', 'FilhoNeto', 'Detalhe'])
    await expect(note.locator('td').nth(1).locator('ul ul li')).toHaveText('Neto')
    await expect(note.locator('p:not(table p)')).toHaveText([
      'Antes', 'Intervalo', 'Pai preservado', 'Irmão preservado', 'Outro assunto', 'Separador', 'Material extra', 'Anexo', 'Fim',
    ])
    await expect(note.locator(':scope > ul > li > ul > li > p')).toHaveText(['Irmão preservado', 'Anexo'])
  }
  await expectConverted()
  await page.keyboard.press('Control+z')
  await expect(note.locator('table')).toHaveCount(0)
  await expect(note.locator('p')).toHaveText(original)
  await page.keyboard.press('Control+y')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)).toContain('<table')
  await page.reload()
  await expectConverted()
})

test('o menu aberto no marcador mantém as linhas escolhidas e o trecho parcial', async ({ page }) => {
  const { line, marker, dragPart, action, dialog, preview } = await openOutline(page)
  await line('Material extra').click()
  await page.keyboard.down('Control')
  await line('Parte final').click({ position: { x: 12, y: 9 } })
  await marker('Título aninhado')
  await dragPart()
  await page.keyboard.up('Control')
  await marker('Título aninhado', 'right')
  await expect(page.getByRole('button', { name: 'Remover bullets selecionados' })).toBeVisible()
  await action.click()
  await expect(preview.locator('th')).toHaveText(['Bloco inicial', /Título aninhado/, /Parte final/, /Material extra/])
  await expect(preview.locator('td')).toHaveText([/Primeiro.*Segundo/, /Filho.*Neto/, /Detalhe/, /Anexo/])
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
})

test('Editar aceita quatro títulos começando pelo marcador e cria uma cópia sem remover a fonte', async ({ page }) => {
  const { note, line, marker, dragPart, action, dialog, preview } = await openOutline(page)
  const original = await note.locator('p').allTextContents()
  await marker('Material extra')
  await page.keyboard.down('Control')
  await dragPart()
  await line('Parte final').click({ position: { x: 12, y: 9 } })
  await marker('Título aninhado')
  await page.keyboard.up('Control')
  await page.getByRole('button', { name: 'Editar', exact: true }).click()
  await action.click()
  await dialog.getByLabel('Preservar marcadores dos títulos').check()
  await expect(preview.locator('th .paste-prefix')).toHaveCount(3)
  await expect(preview.locator('th')).toHaveText(['Bloco inicial', /Título aninhado/, /Parte final/, /Material extra/])
  await expect(preview.locator('td')).toHaveText([/Primeiro.*Segundo/, /Filho.*Neto/, /Detalhe/, /Anexo/])
  await dialog.getByRole('button', { name: 'Criar cópia' }).click()
  await expect(note.locator('th')).toHaveText(['Bloco inicial', 'Título aninhado', 'Parte final', 'Material extra'])
  await expect(note.locator('th li')).toHaveText(['Título aninhado', 'Parte final', 'Material extra'])
  await expect(note.locator('td')).toHaveText(['PrimeiroSegundo', 'FilhoNeto', 'Detalhe', 'Anexo'])
  await expect(note.locator('p:not(table p)')).toHaveText(original)
})
