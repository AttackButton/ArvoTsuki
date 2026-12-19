import { expect, launch, test } from './electronFixture'
import { displayName } from '../../src/shared/branding'
import { noteLink } from '../../src/shared/note-link'
import { firstPage, examples } from '../../electron/example'

const samples = [
  ['pt-BR', 'Ferramentas', 'Guia rápido', 'Idioma da interface', 'Configurar depois', 'Salvar', 'Ação e café', 'pt-BR'],
  ['en', 'Tools', 'Quick guide', 'Interface language', 'Set up later', 'Save', 'Open the notebook', 'en-US'],
  ['es', 'Herramientas', 'Guía rápida', 'Idioma de la interfaz', 'Configurar más tarde', 'Guardar', '¿Qué aprendí hoy?', 'es-ES'],
  ['hi', 'उपकरण', 'त्वरित गाइड', 'इंटरफ़ेस की भाषा', 'बाद में सेट अप करें', 'सहेजें', 'मेरी नई किताब', 'hi-IN'],
  ['zh-Hans', '工具', '快速指南', '界面语言', '稍后设置', '保存', '我喜欢读书', 'zh-CN'],
  ['ja', 'ツール', 'クイックガイド', '表示言語', '後で設定', '保存', '今日は図書館でノートを書きました。', 'ja-JP'],
] as const

for (const [index, [locale, tools, guide, label, skip, save, text, region]] of samples.entries()) {
  test('primeira abertura e mudança de idioma com edição e links preservados · ' + locale, async ({ dataDir }) => {
    const [next, nextTools] = samples[(index + 1) % samples.length]
    const app = await launch(dataDir, [], locale)
    const sample = examples(locale)
    const list = sample.exampleItems.find(item => item.kind === 'page' && item.id !== firstPage)!
    const title = sample.exampleItems.find(item => item.id === firstPage)!.name
    let saved: string
    try {
      const page = await app.firstWindow()
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      await button(skip).click()
      await expect(page.locator('strong.brand')).toHaveText(displayName)
      await expect(page.locator('html')).toHaveAttribute('lang', locale)
      await expect(page.getByRole('tab', { name: title })).toBeVisible()
      const editor = page.locator('.tiptap').first()
      await expect(editor.getByRole('link', { name: list.name })).toBeVisible()
      const counter = page.locator('.statusbar').getByText(/^\d+ 語$/)
      const before = locale === 'ja' ? parseInt(await counter.innerText(), 10) : 0
      await editor.focus()
      await page.keyboard.press('Control+End')
      await page.keyboard.press('Enter')
      // Simulate a committed composition, including non-Latin combining marks.
      const cdp = await page.context().newCDPSession(page)
      if (locale === 'ja') {
        const kana = 'きょうはとしょかんでのーとをかきました。'
        await cdp.send('Input.imeSetComposition', { text: kana, selectionStart: kana.length, selectionEnd: kana.length })
      }
      await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
      await cdp.send('Input.insertText', { text })
      await cdp.detach()
      await expect(editor).toContainText(text)
      if (locale === 'ja') {
        await expect(editor).not.toContainText('きょうはとしょかん')
        await expect.poll(async () => parseInt(await counter.innerText(), 10)).toBeGreaterThan(before + 1)
      }
      await page.keyboard.press('Control+s')
      await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, firstPage)).toContain(text)
      saved = await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, firstPage)
      expect(saved).toContain(noteLink(list.id))
      await button(tools).click()
      await button(guide).click()
      await expect(page.getByRole('dialog', { name: guide })).toContainText(displayName)
      await page.getByRole('dialog', { name: guide }).getByRole('button', { name: label }).click()
      const field = page.getByRole('combobox', { name: label })
      await expect(field).toHaveValue(locale)
      await field.selectOption(next)
      await button(save).click()
      await expect.poll(() => page.evaluate(async () => (await window.desktop.preferences()).language)).toBe(next)
      await expect(editor).toContainText(text)
      await expect(page.locator('html')).toHaveAttribute('lang', locale)
    } finally { await app.close() }
    const reopened = await launch(dataDir, [], locale)
    try {
      const page = await reopened.firstWindow()
      await expect(page.locator('html')).toHaveAttribute('lang', next)
      await expect(page.getByRole('button', { name: nextTools, exact: true })).toBeVisible()
      await expect(page.getByRole('tab', { name: title })).toBeVisible()
      await expect(page.locator('.tiptap').first()).toContainText(text)
      await expect(page.locator('.page-created-at')).toHaveAttribute('lang', region)
      expect(await page.evaluate(async id => (await window.desktop.readPage(id)).markdown, firstPage)).toBe(saved)
    } finally { await reopened.close() }
  })
}
