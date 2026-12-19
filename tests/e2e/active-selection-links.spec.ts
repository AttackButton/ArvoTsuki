import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const anchor = '01234567-89ab-4def-8123-456789abcdef'

async function linkedNotes(page: Page, singleClick = false) {
  await page.evaluate(async ({ anchor, singleClick }) => {
    const api = window.desktop
    const source = (await api.preferences()).lastPageId!
    const target = await api.create('page', null, 'Referência',
      'Leitura\n\n<h2 data-heading-id="' + anchor + '">Detalhes</h2>\n\nConteúdo da seção')
    const url = 'arvotsuki://note/' + target.id
    const markdown = 'Revisar\n\nConsultar [a nota](' + url + ') ou [a seção](' + url + '#heading-' + anchor + ').'
    await api.savePage(source, markdown, (await api.readPage(source)).revision)
    await api.setPreferences({ lastPageId: source, openPageIds: [source], openLinksOnClick: singleClick })
  }, { anchor, singleClick })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const follow = (name: string) => editor.getByRole('link', { name, exact: true }).click({ modifiers: singleClick ? [] : ['Control'] })
  const back = page.getByRole('button', { name: 'Voltar à nota de origem', exact: true })
  const selected = () => page.evaluate(() => getSelection()?.toString())
  return { editor, follow, back, selected }
}

for (const singleClick of [false, true]) test('voltar de um link interno recupera a seleção e sua direção com ' +
  (singleClick ? 'clique simples' : 'Ctrl+clique'), async ({ page }) => {
  const { editor, follow, back, selected } = await linkedNotes(page, singleClick)
  await editor.getByText('Revisar', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  await expect.poll(selected).toBe('Revisar')
  await follow('a nota')
  await expect(editor).toContainText('Conteúdo da seção')
  await back.click()
  await expect(editor).toBeFocused()
  await expect.poll(selected).toBe('Revisar')
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(selected).toBe('evisar')
})

test('um link para a nota retoma sua seleção e um link para o título leva ao título', async ({ page }) => {
  const { editor, follow, back, selected } = await linkedNotes(page)
  await follow('a nota')
  await editor.getByText('Leitura', { exact: true }).dblclick({ position: { x: 12, y: 10 } })
  await expect.poll(selected).toBe('Leitura')
  await back.click()
  await follow('a nota')
  await expect.poll(selected).toBe('Leitura')
  await back.click()
  await follow('a seção')
  await expect.poll(() => page.evaluate(() =>
    getSelection()?.anchorNode?.parentElement?.closest('h2')?.dataset.headingId)).toBe(anchor)
  await expect.poll(selected).toBe('')
})
