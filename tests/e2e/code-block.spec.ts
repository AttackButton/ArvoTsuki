import type { Page } from '@playwright/test'
import { expect, test } from './studyFixture'

async function openNote(page: Page, markdown: string) {
  const id = await page.evaluate(async source => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, source, (await api.readPage(id)).revision)
    return id
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toBeEditable()
  const saved = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
  return { editor, blocks: editor.locator('.code-block'), saved }
}

test('três crases e Bash criam um bloco que copia o código completo com recuos e quebras', async ({ page, app }) => {
  const { editor, blocks, saved } = await openNote(page, 'Exemplo')
  await editor.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('```bash')
  await page.keyboard.press('Enter')
  const language = blocks.getByRole('combobox', { name: 'Linguagem do código' })
  await expect(language).toHaveValue('bash')
  await expect(language.locator('option:checked')).toHaveText('Bash')
  const prefix = 'if true; then'
  const rest = '\n\tprintf "%s\\n" "<texto> & **literal**"\n\nfi'
  await page.keyboard.type(prefix)
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), rest)
  await page.keyboard.press('Control+v')
  const source = prefix + rest
  await expect.poll(() => blocks.locator('pre code').textContent()).toBe(source)
  await page.keyboard.press('Shift+Home')
  const copy = blocks.getByRole('button', { name: 'Copiar código' })
  await copy.click()
  await expect(copy).toContainText('Copiado')
  await expect.poll(async () => (await app.evaluate(({ clipboard }) => clipboard.readText())).replaceAll('\r\n', '\n'))
    .toBe(source)
  await editor.press('Control+s')
  await expect.poll(saved).toBe('Exemplo\n\n```bash\n' + source + '\n```\n')
})

test('trocar a linguagem afeta só o bloco escolhido, aceita desfazer e refazer e persiste no Markdown', async ({ page }) => {
  const source = 'def resposta():\n    return "Olá"'
  const markdown = '```bash\necho 1\n```\n\nExemplo\n\n```bash\n' + source + '\n```\n'
  const { editor, blocks, saved } = await openNote(page, markdown)
  const languages = blocks.getByRole('combobox', { name: 'Linguagem do código' })
  await expect(languages).toHaveCount(2)
  await blocks.first().locator('pre code').click()
  await languages.last().selectOption('python')
  await expect(languages.first()).toHaveValue('bash')
  await expect(languages.last()).toHaveValue('python')
  await editor.press('Control+z')
  await expect(languages.last()).toHaveValue('bash')
  await editor.press('Control+y')
  await expect(languages.last()).toHaveValue('python')
  await editor.press('Control+s')
  await expect.poll(saved).toBe(markdown.replace('bash\ndef', 'python\ndef'))
  await page.reload()
  await expect(languages.first()).toHaveValue('bash')
  await expect(languages.last()).toHaveValue('python')
  const code = blocks.last().locator('pre code')
  await expect(code.locator('.hljs-keyword, .hljs-string').first()).toBeVisible()
  expect(await code.textContent()).toBe(source)
})

test('o atalho permite recuar o código, voltar ao texto e copiar em modo somente leitura', async ({ page, app }) => {
  const { editor, blocks, saved } = await openNote(page, 'Exemplo')
  await editor.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+Alt+c')
  const code = blocks.locator('pre code')
  await expect(blocks.locator('pre')).toBeVisible()
  await page.keyboard.press('Tab')
  await page.keyboard.type('abc')
  await expect.poll(() => code.textContent()).toBe('    abc')
  await page.keyboard.press('Shift+Tab')
  await expect.poll(() => code.textContent()).toBe('abc')
  await page.keyboard.press('Control+Enter')
  await page.keyboard.type('fim')
  await expect(editor.locator('p').last()).toHaveText('fim')
  await page.getByRole('button', { name: 'Modo somente leitura', exact: true }).click()
  await expect(blocks.locator('select')).toBeHidden()
  await blocks.getByRole('button', { name: 'Copiar código' }).click()
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe('abc')
  expect(await saved()).toBe('Exemplo\n\n```\nabc\n```\n\nfim\n')
})
