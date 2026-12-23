import type { Editor } from '@tiptap/core'
import type { Locator } from '@playwright/test'
import { expect, test } from './electronFixture'

type Host = HTMLElement & { editor: Editor }

async function caret(body: Locator, text: string, offset: number) {
  await body.evaluate((host, { text, offset }) => {
    const { editor } = host as Host
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent === text) at = pos + 1 + offset
    })
    if (at < 0) throw Error(text)
    editor.commands.setTextSelection(at)
    editor.view.focus()
  }, { text, offset })
}

function range(body: Locator) {
  return body.evaluate(host => {
    const { state, view } = (host as Host).editor
    const { anchor, head, $head } = state.selection
    return { anchor, head, line: $head.parent.textContent, x: view.coordsAtPos(head).left }
  })
}

const first = 'Primeira linha com texto suficiente para manter a coluna.'
const last = 'Última linha antes do título seguinte.'
const html = '<p>Introdução</p><h2>Assunto</h2><p>' + first + '</p><p>' + last + '</p><h2>Próximo</h2>'

for (const [key, start, target] of [['ArrowDown', 'Assunto', first], ['ArrowUp', 'Próximo', last]]) {
  test('Shift+' + key + ' atravessa a seção fechada sem revelar o corpo e permite voltar à coluna inicial', async ({ page }) => {
    const body = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await body.evaluate((host, html) => (host as Host).editor.commands.setContent(html), html)
    await caret(body, start, 3)
    const before = await range(body)
    await page.keyboard.press('Shift+' + key)
    await expect.poll(async () => (await range(body)).line).toBe(target)
    const open = await range(body)
    expect(open.anchor).toBe(before.anchor)
    expect(Math.abs(open.x - before.x)).toBeLessThan(9)

    await caret(body, start, 3)
    await body.getByRole('button', { name: 'Recolher seção: Assunto' }).click()
    await expect(body.getByText(target)).toBeHidden()
    await page.keyboard.press('Shift+' + key)
    const down = key === 'ArrowDown'
    await expect.poll(async () => (await range(body)).line).toBe(down ? 'Próximo' : 'Assunto')
    const closed = await range(body)
    expect(closed.anchor).toBe(down ? before.anchor - 3 : before.anchor)
    expect(closed.head > closed.anchor).toBe(down)
    await expect(body.getByText(target)).toBeHidden()
    await page.keyboard.press(down ? 'Shift+ArrowUp' : 'Shift+ArrowDown')
    await expect.poll(() => range(body)).toEqual(before)
    await expect(body.getByText(target)).toBeHidden()
  })
}

test('Shift+↓ percorre as duas linhas do título antes de pular o corpo e o subtítulo ocultos', async ({ page }) => {
  const body = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await body.evaluate(host => (host as Host).editor.commands.setContent(
    '<p>Início</p><h2>Tema<br>Continuação</h2><h3>Detalhes</h3><p>Texto interno</p><h2>Fim</h2>'))
  await caret(body, 'Início', 2)
  await body.getByRole('button', { name: 'Recolher seção: Detalhes' }).click()
  await body.getByRole('button', { name: 'Recolher seção: TemaContinuação' }).click()
  const { anchor } = await range(body)
  for (const line of ['TemaContinuação', 'TemaContinuação', 'Fim']) {
    const previous = await range(body)
    await page.keyboard.press('Shift+ArrowDown')
    await expect.poll(async () => (await range(body)).head).toBeGreaterThan(previous.head)
    expect(await range(body)).toMatchObject({ anchor, line })
    await expect(body.locator('.heading-fold-hidden')).toHaveCount(2)
  }
})

test('Shift+↓ dentro do título ajustado à largura mantém o corpo fechado até no fim da nota', async ({ page }) => {
  const body = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const title = 'Uma linha comprida com várias palavras. '.repeat(12).trim()
  await body.evaluate((host, title) => (host as Host).editor.commands.setContent(
    '<h2>' + title + '</h2><p>Corpo da seção</p>'), title)
  await caret(body, title, 2)
  await body.locator('.heading-fold-toggle').click()
  const before = await range(body)
  await page.keyboard.press('Shift+ArrowDown')
  await expect.poll(async () => (await range(body)).head).toBeGreaterThan(before.head)
  expect(await range(body)).toMatchObject({ anchor: before.anchor, line: title })
  await expect(body.getByText('Corpo da seção')).toBeHidden()
  await caret(body, title, title.length)
  await page.keyboard.press('Shift+ArrowDown')
  await expect.poll(() => range(body)).toMatchObject({ line: title, anchor: 1, head: 1 + title.length })
  await expect(body.getByText('Corpo da seção')).toBeHidden()
  await page.keyboard.press('Shift+ArrowUp')
  await expect.poll(() => range(body)).toMatchObject({ line: title, anchor: 1 + title.length, head: 1 + title.length })
})

test('Shift+← e → selecionam caracteres dentro do título e saltam o conteúdo fechado apenas na borda', async ({ page }) => {
  const body = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await body.evaluate(host => (host as Host).editor.commands.setContent('<h2>Tema</h2><p>Oculto</p><p></p>'))
  await caret(body, 'Tema', 2)
  await body.locator('.heading-fold-toggle').click()
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(() => range(body)).toMatchObject({ anchor: 3, head: 4 })
  await caret(body, 'Tema', 4)
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(() => range(body)).toMatchObject({ anchor: 1, line: '' })
  const { head: after } = await range(body)
  await page.keyboard.press('Shift+ArrowLeft')
  await expect.poll(() => range(body)).toMatchObject({ anchor: 5, head: 5 })
  await caret(body, '', 0)
  await page.keyboard.press('Shift+ArrowLeft')
  await expect.poll(() => range(body)).toMatchObject({ anchor: after, head: 1 })
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(() => range(body)).toMatchObject({ anchor: after, head: after })
  await expect(body.getByText('Oculto')).toBeHidden()
})
