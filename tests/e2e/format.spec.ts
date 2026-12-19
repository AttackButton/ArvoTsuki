import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

test('a barra de formatação mostra os atalhos personalizados e omite combinações removidas', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({
    shortcuts: {
      bold: 'Ctrl+j', italic: '', highlight: 'F8', heading2: 'F6', alignRight: 'F7',
      orderedList: '', orderedListAlt: '', redo: '', redoAlt: 'F9', strike: '', strikeAlt: 'F10',
    },
  }))
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.getByRole('heading', { name: 'Direitos fundamentais' }).click()
  const toolbar = page.getByRole('toolbar', { name: 'Formatação' })
  const button = (name: string) => toolbar.getByRole('button', { name, exact: true })
  for (const label of ['Negrito (Ctrl+J)', 'Itálico', 'Lista numerada', 'Refazer (F9)', 'Tachado (F10)'])
    await expect(button(label)).toHaveAttribute('title', label)
  await expect(button('Aplicar marca-texto')).toHaveAttribute('title', 'Aplicar marca-texto (F8)')
  await button('Estilo do parágrafo').click()
  await expect(page.getByRole('button', { name: 'Título 2', exact: true })).toHaveAttribute('title', 'Título 2 (F6)')
  await page.keyboard.press('Escape')
  await button('Alinhamento').click()
  await expect(page.getByRole('button', { name: 'Alinhar à direita' })).toHaveAttribute('title', 'Alinhar à direita (F7)')
  await page.keyboard.press('Escape')
  await editor.press('Control+End')
  await editor.press('Enter')
  await editor.press('Control+i')
  await editor.press('Control+j')
  await page.keyboard.type('Exemplo')
  await expect(editor.locator('strong').filter({ hasText: 'Exemplo' })).toHaveCount(1)
  await expect(editor.locator('em').filter({ hasText: 'Exemplo' })).toHaveCount(0)
})

test('formata a seleção, grava a paleta e reabre o Markdown em outro tema', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const heading = editor.getByRole('heading', { name: 'Direitos fundamentais' })
  await heading.click()
  // Select the entire heading independently of visual line wrapping.
  await heading.evaluate((element) => {
    const text = element.firstChild!
    window.getSelection()!.setBaseAndExtent(text, 0, text, text.textContent!.length)
  })
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString()))
    .toBe('Direitos fundamentais')
  await page.getByLabel('Família tipográfica').selectOption('Georgia')
  await page.getByLabel('Tamanho da fonte').selectOption('18pt')
  await page.getByRole('button', { name: 'Sublinhado (Ctrl+U)' }).click()
  await page.getByRole('button', { name: 'Cores do marca-texto' }).click()
  await page.getByRole('button', { name: 'Turquesa', exact: true }).click()
  const marked = heading.locator('mark')
  await expect(marked).toHaveText('Direitos fundamentais')
  await expect(marked).toHaveAttribute('data-color', '#80d9d3')
  await expect(heading.locator('u')).toHaveText('Direitos fundamentais')
  await expect(heading.locator('span').filter({ hasText: 'Direitos fundamentais' })).toHaveCSS('font-family', 'Georgia')
  await page.keyboard.press('Control+s')
  await page.getByRole('button', { name: 'Usar tema claro' }).click()
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const prefs = await window.desktop.preferences()
        const { markdown } = await window.desktop.readPage(prefs.lastPageId!)
        return [prefs.theme, prefs.lastHighlight, markdown.includes('font-size:18pt')]
      }),
    )
    .toEqual(['light', '#80d9d3', true])
  await page.reload()
  await expect(heading.locator('u')).toHaveText('Direitos fundamentais')
  await expect(marked).toHaveAttribute('data-color', '#80d9d3')
  await expect(page.getByRole('button', { name: 'Usar tema escuro' })).toBeVisible()

  await heading.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Aplicar marca-texto' }).click()
  await page.keyboard.type('Trecho futuro')
  await expect(editor.locator('p mark').filter({ hasText: 'Trecho futuro' })).toHaveAttribute(
    'data-color',
    '#80d9d3',
  )
})

async function openHighlightNote(page: Page) {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Trecho! restante', (await api.readPage(id)).revision)
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toHaveText('Trecho! restante')
  return editor
}

test('o atalho do marca-texto libera a seleção, desfaz em um passo e deixa a próxima letra sem realce', async ({ page }) => {
  const editor = await openHighlightNote(page)
  const mark = editor.locator('mark')
  const selection = () => page.evaluate(() => getSelection()?.toString())
  await editor.press('Control+Home')
  for (const _ of 'Trecho') await editor.press('ArrowRight')
  await editor.press('Shift+Home')
  await expect.poll(selection).toBe('Trecho')
  await editor.press('Control+Shift+h')
  await expect(mark).toHaveText('Trecho')
  await expect.poll(selection).toBe('')
  await editor.press('Control+z')
  await expect(mark).toHaveCount(0)
  await expect.poll(selection).toBe('Trecho')
  await expect.poll(() => page.evaluate(() => getSelection()?.focusOffset)).toBe(0)
  await editor.press('Control+y')
  await expect(mark).toHaveText('Trecho')
  await expect.poll(selection).toBe('')
  await page.keyboard.type('s')
  await expect(editor).toHaveText('Trechos! restante')
  await expect(mark).toHaveText('Trecho')
})

test('o marca-texto completa a seleção parcial, troca a cor e remove somente a cor reaplicada', async ({ page }) => {
  const editor = await openHighlightNote(page)
  const apply = page.getByRole('button', { name: 'Aplicar marca-texto' })
  const chooseColor = async (name: string) => {
    await page.getByRole('button', { name: 'Cores do marca-texto' }).click()
    await page.getByRole('button', { name, exact: true }).click()
  }
  const turquoise = editor.locator('mark[data-color="#80d9d3"]')
  const pink = editor.locator('mark[data-color="#f5a6cf"]')
  const selection = () => page.evaluate(() => getSelection()?.toString())
  const selectPrefix = async (text: string) => {
    await editor.press('Home')
    for (const _ of text) await editor.press('Shift+ArrowRight')
    await expect.poll(selection).toBe(text)
  }
  await selectPrefix('Trecho')
  await chooseColor('Turquesa')
  await expect(turquoise).toHaveText('Trecho')
  await expect.poll(selection).toBe('')

  await selectPrefix('Trecho!')
  await apply.click()
  await expect(turquoise).toHaveText('Trecho!')
  await expect.poll(selection).toBe('')
  await turquoise.dblclick()
  await expect.poll(selection).toBe('Trecho')
  await chooseColor('Rosa')
  await expect(pink).toHaveText('Trecho')
  await expect(turquoise).toHaveText('!')
  await expect.poll(selection).toBe('')
  await editor.press('Control+z')
  await expect(turquoise).toHaveText('Trecho!')
  await expect.poll(selection).toBe('Trecho')
  await editor.press('Control+y')
  await expect(pink).toHaveText('Trecho')
  await expect.poll(selection).toBe('')
  await editor.press('Shift+Home')
  await expect.poll(selection).toBe('Trecho')
  await chooseColor('Rosa')
  await expect(pink).toHaveCount(0)
  await expect(turquoise).toHaveText('!')
  await selectPrefix('Trecho')
  await apply.click()
  await expect(pink).toHaveText('Trecho')
  await editor.press('Shift+Home')
  await expect.poll(selection).toBe('Trecho')
  await apply.click()
  await expect(pink).toHaveCount(0)
  await selectPrefix('Trecho')
  await editor.press('Control+Shift+h')
  await expect(pink).toHaveText('Trecho')
  await editor.press('Shift+Home')
  await expect.poll(selection).toBe('Trecho')
  await editor.press('Control+Shift+h')
  await expect(pink).toHaveCount(0)

  await editor.press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('Trecho<mark style="background-color:#80d9d3">!</mark> restante')
  await page.reload()
  await expect(editor).toHaveText('Trecho! restante')
  await expect(editor.locator('mark')).toHaveText(['!'])
  await expect(turquoise).toHaveText('!')
})

test('cartão do YouTube preserva título, imagem e endereço ao reabrir offline', async ({ page }) => {
  // Skipping the remote image emulates offline use without depending on YouTube.
  await page.route('https://i.ytimg.com/**', (route) => route.abort('internetdisconnected'))
  await page.evaluate(() => window.desktop.setPreferences({ includeYoutubeSourceLink: true }))
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Cartão do YouTube' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Endereço').fill('https://youtu.be/dQw4w9WgXcQ')
  await dialog.getByLabel('Título (opcional)').fill('Aula gravada')
  await dialog.getByRole('button', { name: 'Inserir' }).click()
  const card = editor.locator('figure.youtube-card')
  const title = card.getByRole('link', { name: /Abrir no YouTube/ })
  const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
  await expect(title).toHaveText('Aula gravada')
  await expect(card.locator('img')).toHaveAttribute(
    'src',
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
  )
  await expect(card.locator('.youtube-poster')).toBeVisible()
  await expect(card.locator('img')).toBeHidden()
  await expect(card.getByRole('link', { name: url })).toHaveAttribute('href', url)
  await page.keyboard.press('Control+s')
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { lastPageId } = await window.desktop.preferences()
        return (await window.desktop.readPage(lastPageId!)).markdown
      }),
    )
    .toContain('[![Aula gravada](')
  await page.reload()
  await expect(title).toHaveText('Aula gravada')
  await expect(card.getByRole('link', { name: url })).toHaveText(url)
})
