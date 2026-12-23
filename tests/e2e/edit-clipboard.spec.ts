import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openNote(page: Page, markdown: string) {
  await page.evaluate(async source => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, source, (await api.readPage(id)).revision)
  }, markdown)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const edit = page.getByRole('button', { name: 'Editar', exact: true })
  const menu = page.getByRole('group', { name: 'Editar', exact: true })
  const action = (name: string) => menu.getByRole('button', { name, exact: true })
  return { editor, edit, action }
}

test('Editar copia a linha do cursor após fechar o menu de contexto e cola no meio do texto', async ({ page, app }) => {
  const { editor, edit, action } = await openNote(page, 'Outra linha\n\n7. Linha atual\n\nABCD')
  await editor.getByText('Outra linha', { exact: true }).click({ button: 'right' })
  const context = page.getByRole('group', { name: 'Opções da nota', exact: true })
  await expect(context).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(context).toHaveCount(0)
  await app.evaluate(({ clipboard }) => clipboard.clear())
  await editor.getByText('Linha atual', { exact: true }).click()
  await edit.click()
  await expect(action('Recortar')).toBeDisabled()
  await expect(action('Colar')).toBeDisabled()
  for (const [label, keys] of [['Copiar', 'Ctrl+C'], ['Colar', 'Ctrl+V'], ['Recortar', 'Ctrl+X'], ['Selecionar tudo', 'Ctrl+A']]) {
    await expect(action(label).locator('svg')).toBeVisible()
    await expect(action(label).locator('kbd')).toHaveText(keys)
  }
  await action('Copiar').click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('7. Linha atual')
  await app.evaluate(({ clipboard }) => clipboard.clear())
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('7. Linha atual')
  await app.evaluate(({ clipboard }) => clipboard.writeText('xy'))
  await editor.getByText('ABCD', { exact: true }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await edit.click()
  await action('Colar').click()
  await expect(editor.locator('p')).toHaveText(['Outra linha', 'Linha atual', 'ABxyCD'])
})

test('Editar recorta só a seleção, desfaz o recorte e copia a nota inteira com Selecionar tudo', async ({ page, app }) => {
  const { editor, edit, action } = await openNote(page, 'Quem **planta** colhe.\n\nFim da nota.')
  const word = editor.locator('strong')
  await word.click()
  await word.evaluate(async strong => {
    const text = strong.firstChild!
    getSelection()!.setBaseAndExtent(text, 0, text, text.textContent!.length)
    await new Promise(requestAnimationFrame)
  })
  await edit.click()
  await action('Recortar').click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('planta')
  await expect(editor.locator('p')).toHaveText(['Quem colhe.', 'Fim da nota.'])
  await expect(word).toHaveCount(0)
  await edit.click()
  await action('Desfazer Ctrl+Z').click()
  await expect(word).toHaveText('planta')
  await editor.getByText('Fim da nota.', { exact: true }).click()
  await edit.click()
  await action('Selecionar tudo').click()
  await edit.click()
  await action('Copiar').click()
  await expect.poll(async () => (await app.evaluate(({ clipboard }) => clipboard.readText())).trim().split(/\r?\n+/))
    .toEqual(['Quem planta colhe.', 'Fim da nota.'])
})

test('Editar soma o recuo e ajusta o número após Enter em um subitem', async ({ page, app }) => {
  const { editor, edit, action } = await openNote(page, '6. Origem\n\nSeparador\n\n1. Pai\n   - Destino\n\nFim')
  const source = editor.getByText('Origem', { exact: true })
  await source.click()
  await edit.click()
  await action('Copiar').click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('6. Origem')
  await editor.getByText('Destino', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  const preview = editor.locator('[data-pending-marker]')
  await expect(preview).toBeVisible()
  const previewX = await preview.evaluate(p => p.getBoundingClientRect().left + parseFloat(getComputedStyle(p).paddingInlineStart))
  await edit.click()
  await action('Colar').click()
  await expect(editor.locator('p')).toHaveText(['Origem', 'Separador', 'Pai', 'Destino', 'Origem', 'Fim'])
  await expect(source.first().locator('..')).toHaveAttribute('data-list-marker', '6.')
  await expect(source.last().locator('..')).toHaveAttribute('data-list-marker', 'f.')
  const [originalX, pastedX] = await source.evaluateAll(lines => lines.map(p => {
    const range = document.createRange()
    range.selectNodeContents(p)
    return range.getBoundingClientRect().left
  }))
  expect(Math.abs(originalX - previewX)).toBeGreaterThan(1)
  expect(Math.abs(pastedX - previewX)).toBeLessThan(1)
})
