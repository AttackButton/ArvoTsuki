import { mediaPath } from '../synthetic/paths'
import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function openPreferences(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
}

async function mixedNote(page: Page) {
  const png = (await readFile('build/icon.png')).toString('base64')
  const mp4 = (await readFile(mediaPath('playback/video.mp4'))).toString('base64')
  await page.evaluate(async ({ png, mp4 }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const bytes = (data: string) => Uint8Array.from(atob(data), c => c.charCodeAt(0))
    const image = await api.importImage({ kind: 'bytes', name: 'Figura.png', bytes: bytes(png) })
    const video = await api.importMedia(new File([bytes(mp4)], 'Aula.mp4'))
    const markdown = [
      'Antes',
      '<img src="' + image.src + '" alt="Figura" width="64">',
      '<figure data-notarium="media"><a href="' + video.src + '">Aula</a></figure>',
      '<table><tr><td><strong>Conteúdo</strong></td><td></td></tr></table>',
      'Depois',
    ].join('\n\n')
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, { png, mp4 })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const dialog = page.getByRole('dialog')
  const image = editor.getByAltText('Figura')
  const original = async () => {
    await expect(editor.getByText('Antes', { exact: true })).toBeVisible()
    await expect(image).toHaveAttribute('width', '64')
    await expect(editor.locator('figure.media-file strong')).toHaveText('Aula')
    await expect(editor.locator('table td strong')).toHaveText('Conteúdo')
    await expect(editor.getByText('Depois', { exact: true })).toBeVisible()
  }
  const empty = async () => {
    await expect(dialog).toHaveCount(0)
    await expect(editor.locator('img, figure, table')).toHaveCount(0)
    await expect(editor).toHaveText('')
  }
  const selectAll = async () => {
    await editor.getByText('Antes', { exact: true }).click()
    await page.keyboard.press('Control+a')
  }
  await original()
  return { editor, dialog, image, original, empty, selectAll }
}

test('Delete e Backspace confirmam a seleção mista uma só vez e Esc conserva a seleção', async ({ page }) => {
  const { editor, dialog, original, empty, selectAll } = await mixedNote(page)
  await selectAll()
  await page.keyboard.press('Delete')
  await expect(dialog).toHaveAccessibleName('Remover 3 itens da nota?')
  await expect(dialog.getByRole('checkbox')).toHaveCount(0)
  for (const item of ['1 imagem', '1 vídeo', '1 tabela']) await expect(dialog).toContainText(item)
  await expect(dialog.getByRole('button', { name: 'Cancelar', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await original()
  await expect(editor).toBeFocused()
  await page.keyboard.press('Backspace')
  await expect(dialog).toHaveAccessibleName('Remover 3 itens da nota?')
  await dialog.getByRole('button', { name: 'Remover', exact: true }).click()
  await empty()
  await editor.press('Control+z')
  await original()
})

test('a imagem selecionada pede confirmação, mas Ctrl+X recorta a nota inteira diretamente', async ({ page, app }) => {
  const { editor, dialog, image, original, empty, selectAll } = await mixedNote(page)
  await image.click()
  await page.keyboard.press('Delete')
  await expect(dialog).toHaveAccessibleName('Remover 1 item da nota?')
  await expect(dialog).toContainText('1 imagem')
  await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click()
  await original()
  await selectAll()
  await app.evaluate(({ clipboard }) => clipboard.clear())
  await page.keyboard.press('Control+x')
  await empty()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain('Antes')
  await editor.press('Control+z')
  await original()
})

test('dispensar o aviso só vale ao confirmar e pode ser revertido nas preferências', async ({ page }) => {
  const { editor, dialog, image, original } = await mixedNote(page)
  const skip = dialog.getByRole('checkbox', { name: 'Não perguntar novamente ao remover um único item' })
  const removeImage = async () => {
    await image.click()
    await page.keyboard.press('Delete')
  }
  await removeImage()
  await expect(dialog.getByRole('button', { name: 'Cancelar', exact: true })).toBeFocused()
  await expect(skip).not.toBeChecked()
  await skip.check()
  await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click()
  await original()
  await removeImage()
  await expect(skip).not.toBeChecked()
  await skip.check()
  await dialog.getByRole('button', { name: 'Remover', exact: true }).click()
  await expect(image).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.desktop.preferences())).toMatchObject({
    confirmSingleMediaDeletion: false, confirmMediaDeletion: true, confirmTableDeletion: true,
  })
  await editor.press('Control+z')
  await original()
  await editor.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await original()
  await removeImage()
  await expect(image).toHaveCount(0)
  await expect(dialog).toHaveCount(0)
  await page.locator('footer').getByRole('button', { name: 'Desfazer', exact: true }).click()
  await original()
  await openPreferences(page)
  const single = dialog.getByRole('switch', { name: 'Confirmar também a remoção de um único item' })
  await expect(single).not.toBeChecked()
  await single.check()
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await removeImage()
  await expect(skip).toBeVisible()
  await page.keyboard.press('Escape')
  await original()
})

test('dispensar o aviso de um item mantém a confirmação para imagem com texto ou duas imagens', async ({ page }) => {
  const png = (await readFile('build/icon.png')).toString('base64')
  const image = await page.evaluate(async data => {
    const api = window.desktop
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
    const { src } = await api.importImage({ kind: 'bytes', name: 'Figura.png', bytes })
    await api.setPreferences({ confirmSingleMediaDeletion: false })
    return '<img src="' + src + '" alt="Figura" width="64">'
  }, png)
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const dialog = page.getByRole('dialog')
  for (const [first, title, summary] of [
    ['Legenda', 'Remover 1 item da nota?', 'O texto selecionado também será removido.'],
    [image, 'Remover 2 itens da nota?', '2 imagens'],
  ]) {
    await page.evaluate(async markdown => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      await api.savePage(id, markdown, (await api.readPage(id)).revision)
    }, first + '\n\n' + image)
    await page.reload()
    await expect(editor.getByAltText('Figura').last()).toBeVisible()
    await editor.press('Control+a')
    await page.keyboard.press('Delete')
    await expect(dialog).toHaveAccessibleName(title)
    await expect(dialog).toContainText(summary)
    await expect(dialog.getByRole('checkbox')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(editor).toBeFocused()
  }
})

test('cada preferência protege a seleção mista e o botão Desfazer só vale para a remoção imediata', async ({ page }) => {
  const { editor, dialog, image, original, empty, selectAll } = await mixedNote(page)
  const media = dialog.getByRole('switch', { name: /Confirmar remoção de mídias/ })
  const tables = dialog.getByRole('switch', { name: /Confirmar exclusão de tabelas/ })
  const save = async () => {
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  }
  await openPreferences(page)
  await expect(media).toBeChecked()
  await expect(tables).toBeChecked()
  await media.uncheck()
  await save()
  await image.click()
  await page.keyboard.press('Delete')
  await expect(dialog).toHaveCount(0)
  await expect(image).toHaveCount(0)
  await editor.press('Control+z')
  await original()
  await selectAll()
  await page.keyboard.press('Delete')
  await expect(dialog).toHaveAccessibleName('Remover 3 itens da nota?')
  await page.keyboard.press('Escape')
  await openPreferences(page)
  await media.check()
  await tables.uncheck()
  await save()
  await selectAll()
  await page.keyboard.press('Backspace')
  await expect(dialog).toHaveAccessibleName('Remover 3 itens da nota?')
  await page.keyboard.press('Escape')
  await openPreferences(page)
  await media.uncheck()
  await expect(tables).not.toBeChecked()
  await save()
  await page.reload()
  await selectAll()
  await page.keyboard.press('Delete')
  await empty()
  const undo = page.locator('footer').getByRole('button', { name: 'Desfazer', exact: true })
  await undo.click()
  await original()
  await expect(undo).toBeHidden()
  await selectAll()
  await page.keyboard.press('Backspace')
  await empty()
  await expect(undo).toBeVisible()
  await editor.focus()
  await page.keyboard.insertText('Outra edição')
  await expect(editor).toHaveText('Outra edição')
  await expect(undo).toBeHidden()
  await editor.press('Control+z')
  await empty()
  await editor.press('Control+z')
  await original()
})

test('Delete e Backspace com o cursor junto à imagem aguardam a confirmação', async ({ page }) => {
  const { editor, image, original, dialog } = await mixedNote(page)
  for (const key of ['Delete', 'Backspace']) {
    await editor.focus()
    await image.evaluate((img, after) => {
      const index = Array.from(img.parentNode!.childNodes).indexOf(img)
      window.getSelection()!.collapse(img.parentNode, index + Number(after))
    }, key === 'Backspace')
    await expect(image).not.toHaveClass(/ProseMirror-selectednode/)
    await page.keyboard.press(key)
    await expect(dialog).toHaveAccessibleName('Remover 1 item da nota?')
    await expect(dialog).toContainText('1 imagem')
    await page.keyboard.press('Escape')
    await expect(editor).toBeFocused()
    await original()
  }
})

test('Backspace pede confirmação na tabela selecionada e dispensa a pergunta na tabela vazia', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, 'Antes\n\n<table><tr><td>Dados</td></tr></table>\n\nDepois\n\n<table><tr><td></td></tr></table>',
      (await api.readPage(id)).revision)
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const tables = editor.locator('table')
  const dialog = page.getByRole('dialog')
  for (const index of [0, 1]) {
    await tables.nth(index).locator('td').click({ button: 'right' })
    await page.locator('.popup').getByRole('button', { name: 'Selecionar tabela', exact: true }).click()
    await page.keyboard.press('Backspace')
    if (!index) {
      await expect(dialog).toHaveAccessibleName('Excluir tabela?')
      await expect(dialog.getByRole('checkbox')).toHaveCount(0)
      await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(tables).toHaveCount(2)
    }
  }
  await expect(tables).toHaveCount(1)
  await expect(tables.first()).toContainText('Dados')
  await expect(dialog).toHaveCount(0)
  await page.locator('footer').getByRole('button', { name: 'Desfazer' }).click()
  await expect(tables).toHaveCount(2)
})
