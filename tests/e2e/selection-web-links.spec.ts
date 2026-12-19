import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openNote(page: Page, paragraphs: string[]) {
  const href = await page.evaluate(async paragraphs => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const href = 'arvotsuki://note/' + id
    await api.savePage(id, paragraphs.join('\n\n').replace('{nota}', href), (await api.readPage(id)).revision)
    return href
  }, paragraphs)
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toBeEditable()
  return { editor, href }
}

test('o menu converte só os links da web selecionados entre parágrafos e uma imagem', async ({ page, dataDir }) => {
  const file = '84ef4072-66f8-455b-9302-4b6d1b7aaf2d.png'
  await copyFile('build/icon.png', join(dataDir, 'assets', file))
  const { editor, href } = await openNote(page, [
    '<p><em>Veja</em> https://www.example.org/guia.</p>',
    '<img src="../assets/' + file + '" alt="Figura" width="64">',
    '<p><a href="https://example.org/manual"><strong>Manual</strong></a> e <a href="{nota}">Origem</a> aqui.</p>',
    '[Fora da seleção](https://example.org/fora)',
  ])
  const literal = editor.getByRole('link', { name: 'https://www.example.org/guia', exact: true })
  const named = editor.getByRole('link', { name: 'Manual', exact: true })
  const menu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  const convert = menu.getByRole('button', { name: 'Converter links da web em texto comum', exact: true })
  const converted = async () => {
    await expect(editor.locator('em')).toHaveText('Veja')
    await expect(editor.locator('p').first()).toHaveText('Veja https://www.example.org/guia.')
    await expect(editor.locator('strong')).toHaveText('Manual')
    await expect(literal).toHaveCount(0)
    await expect(named).toHaveCount(0)
    await expect(editor.getByAltText('Figura')).toHaveAttribute('width', '64')
    await expect(editor.getByRole('link', { name: 'Origem' })).toHaveAttribute('href', href)
    await expect(editor.getByRole('link', { name: 'Fora da seleção' })).toHaveAttribute('href', 'https://example.org/fora')
  }
  await expect(literal).toHaveAttribute('href', 'https://www.example.org/guia')
  await expect(named).toBeVisible()
  await editor.locator('em').click()
  await editor.evaluate(async root => {
    const start = root.querySelector('em')!.firstChild!
    const end = root.querySelector('strong')!.closest('p')!.lastChild!
    getSelection()!.setBaseAndExtent(start, 0, end, end.textContent!.length)
    await new Promise(requestAnimationFrame)
  })
  await named.click({ button: 'right' })
  await convert.click()
  await converted()
  await editor.press('Control+z')
  await expect(literal).toBeVisible()
  await expect(named).toHaveAttribute('href', 'https://example.org/manual')
  await editor.press('Control+y')
  await converted()
  await editor.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await converted()

  const originalLine = editor.locator('strong')
  await originalLine.click()
  await editor.press('Home')
  await editor.press('Shift+End')
  await originalLine.click({ button: 'right' })
  await expect(menu).toBeVisible()
  await expect(convert).toHaveCount(0)
})

test('desativar links automáticos vale para texto literal, digitado e colado e mantém vínculos explícitos', async ({ page, app }) => {
  const { editor, href } = await openNote(page, [
    '<p>Veja http://www.example.org/antigo.</p>',
    '[Origem]({nota}) e [Manual](https://example.org/manual)',
    'Endereços',
  ])
  const literal = editor.getByRole('link', { name: 'http://www.example.org/antigo', exact: true })
  await expect(literal).toBeVisible()
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByRole('searchbox').fill('links')
  const auto = dialog.getByRole('checkbox', { name: 'Converter endereços da web em links automaticamente' })
  await expect(auto).toBeChecked()
  await auto.uncheck()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(literal).toHaveCount(0)

  await editor.getByText('Endereços', { exact: true }).click()
  await editor.press('End')
  await editor.pressSequentially(' http://example.org/novo ')
  await app.evaluate(({ clipboard }) => clipboard.writeText('https://example.org/colado'))
  await editor.press('Control+v')
  const plain = async () => {
    await expect(editor.locator('p').last()).toHaveText('Endereços http://example.org/novo https://example.org/colado')
    await expect(editor.getByRole('link', { name: 'Origem' })).toHaveAttribute('href', href)
    await expect(editor.getByRole('link', { name: 'Manual' })).toHaveAttribute('href', 'https://example.org/manual')
    await expect(editor.locator('a[href]')).toHaveCount(2)
  }
  await plain()
  await editor.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await plain()

  // The explicit command still works when automatic detection is turned off.
  const last = editor.locator('p').last()
  await last.click()
  await editor.press('Home')
  await editor.press('Shift+End')
  await last.click({ button: 'right' })
  const menu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  await menu.getByRole('button', { name: 'Converter endereços em links da web' }).click()
  await expect(last.locator('a')).toHaveCount(2)
  await expect(editor.locator('p').first().locator('a')).toHaveCount(0)
  await editor.press('Control+z')
  await plain()
  await editor.press('Control+y')
  await expect(last.locator('a')).toHaveCount(2)
  await editor.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(last.locator('a')).toHaveCount(2)
})

test('www digitado fica em texto, a colagem usa HTTPS e o menu converte só endereços completos', async ({ page, app }) => {
  const { editor } = await openNote(page, ['Visite'])
  const line = editor.locator('p').first()
  const menu = page.getByRole('group', { name: 'Opções da nota', exact: true })
  const convert = menu.getByRole('button', { name: 'Converter endereços em links da web', exact: true })
  const typed = 'www.example.org/guia'
  const pasted = 'www.example.org/colado'
  const link = (name: string) => editor.getByRole('link', { name, exact: true })
  await line.click()
  await editor.press('End')
  await editor.pressSequentially(' ' + typed + ', http://example.org e https://example.org/mapa. ')
  await expect(link(typed)).toHaveCount(0)
  await expect(link('http://example.org')).toHaveAttribute('href', 'http://example.org')
  await expect(link('https://example.org/mapa')).toBeVisible()
  await app.evaluate(({ clipboard }, value) => clipboard.writeText(value), pasted)
  await editor.press('Control+v')
  await expect(link(pasted)).toHaveAttribute('href', 'https://' + pasted)
  await editor.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(link(pasted)).toBeVisible()
  await expect(link(typed)).toHaveCount(0)
  // Select the full paragraph even if link counters make it wrap.
  await editor.press('Control+a')
  await link('http://example.org').click({ button: 'right' })
  await expect(convert).toBeVisible()
  await convert.click()
  await expect(link(typed)).toHaveAttribute('href', 'https://' + typed)
  await expect(line.locator('a')).toHaveCount(4)
  await editor.press('Shift+F10')
  await expect(menu).toBeVisible()
  await expect(convert).toHaveCount(0)
  await menu.getByRole('button', { name: 'Converter links da web em texto comum' }).click()
  await expect(line.locator('a')).toHaveCount(0)
  await editor.press('Shift+F10')
  await expect(convert).toBeVisible()
  await convert.click()
  await expect(line.locator('a')).toHaveCount(4)
  await expect(line).toHaveText('Visite ' + typed + ', http://example.org e https://example.org/mapa. ' + pasted)
})
