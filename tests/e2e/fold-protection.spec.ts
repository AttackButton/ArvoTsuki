import type { Editor } from '@tiptap/core'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const section = ['Plano', 'Introdução', 'Metas', 'Detalhes internos']
const note = ['Antes', ...section, 'Outro', 'Depois']
const clipboardText = 'Substituição'

async function open(page: Page) {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const markdown = 'Antes\n\n## Plano\n\nIntrodução\n\n### Metas\n\nDetalhes internos\n\n## Outro\n\nDepois'
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  })
  await page.reload()
  const body = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(body).toBeEditable()
  return body
}

function range(body: Locator) {
  return body.evaluate(host => {
    const { doc, selection: { anchor, head, from, to } } = (host as HTMLElement & { editor: Editor }).editor.state
    return { anchor, head, text: doc.textBetween(from, to, '\n') }
  })
}

const content = (body: Locator) => body.evaluate(host => (host as HTMLElement & { editor: Editor }).editor.getJSON())
const detail = (body: Locator) => body.getByText('Detalhes internos', { exact: true })
const clipboard = (app: ElectronApplication) => app.evaluate(({ clipboard }) => clipboard.readText()).then(text =>
  text.trim().split(/(?:\r?\n)+/))

async function selectClosed(body: Locator, wholeSection: boolean) {
  await body.locator('h2').first().click()
  await body.press('Home')
  await body.getByRole('button', { name: 'Recolher seção: Plano' }).click()
  await body.press('Control+t')
  if (wholeSection) await body.press('Control+t')
  await expect.poll(async () => (await range(body)).text).toBe(wholeSection ? section.join('\n') : 'Plano')
  await expect(detail(body)).toBeHidden()
}

test('Ctrl+T e Ctrl+A incluem linhas ocultas na seleção e na cópia sem expandir a seção', async ({ page, app }) => {
  const body = await open(page)
  await selectClosed(body, false)
  for (const [key, lines] of [['', ['Plano']], ['Control+t', section], ['Control+a', note]] as const) {
    if (key) await page.keyboard.press(key)
    const selected = await range(body)
    expect(selected.text).toBe(lines.join('\n'))
    await page.keyboard.press('Control+c')
    await expect.poll(() => clipboard(app)).toEqual(key === 'Control+a' ? note : section)
    expect(await range(body)).toEqual(selected)
    await expect(detail(body)).toBeHidden()
  }
})

test('colar uma seção fechada preserva os recolhimentos da cópia e da original', async ({ page }) => {
  const body = await open(page)
  await body.getByRole('button', { name: 'Recolher seção: Metas' }).click()
  await selectClosed(body, true)
  await page.keyboard.press('Control+c')
  await body.getByText('Depois', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+v')
  await expect(body.locator('p,h2,h3')).toHaveText([...note, ...section])
  await expect(body.locator('h2')).toHaveText(['Plano', 'Outro', 'Plano'])
  await expect(body.locator('h3')).toHaveText(['Metas', 'Metas'])
  await expect(detail(body).first()).toBeHidden()
  await expect(detail(body).last()).toBeHidden()
  await body.getByRole('button', { name: 'Expandir seção: Plano' }).last().click()
  await expect(body.locator('h3').last()).toBeVisible()
  await expect(detail(body).last()).toBeHidden()
  await expect(body.locator('h3').first()).toBeHidden()
})

for (const reverse of [false, true]) {
  test('Shift+' + (reverse ? '↑' : '↓') + ' copia e recorta só a seção até a última linha oculta', async ({ page, app }) => {
    const body = await open(page)
    await body.getByRole('button', { name: 'Recolher seção: Metas' }).click()
    await body.getByRole('button', { name: 'Recolher seção: Plano' }).click()
    await body.locator('h2').nth(Number(reverse)).click()
    await page.keyboard.press('Home')
    await page.keyboard.press(reverse ? 'Shift+ArrowUp' : 'Shift+ArrowDown')
    await page.keyboard.press('Control+c')
    await expect.poll(() => clipboard(app)).toEqual(section)
    await expect(detail(body)).toBeHidden()
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), clipboardText)
    const selected = await range(body)
    expect(selected.head < selected.anchor).toBe(reverse)
    await page.keyboard.press('Control+x')
    await expect(body.locator('p,h2,h3')).toHaveText(['Antes', 'Outro', 'Depois'])
    await expect.poll(() => clipboard(app)).toEqual(section)
    await page.keyboard.press('Control+z')
    await expect(body.locator('p,h2,h3')).toHaveText(note)
    await expect(detail(body)).toBeHidden()
    await expect(body.locator('h3')).toBeHidden()
    expect(await range(body)).toEqual(selected)
    await page.keyboard.press('Control+y')
    await expect(body.locator('p,h2,h3')).toHaveText(['Antes', 'Outro', 'Depois'])
    await body.getByText('Depois', { exact: true }).click()
    for (const key of ['End', 'Enter', 'Tab', 'Tab', 'Control+v']) await page.keyboard.press(key)
    await expect(body.locator('p,h2,h3')).toHaveText(['Antes', 'Outro', 'Depois', ...section])
    for (const text of section) await expect(body.getByText(text, { exact: true })).toHaveAttribute('data-indent', '2')
    await expect(body.locator('h3')).toBeHidden()
  })
}

for (const [kind, last, key] of [
  ['uma tabela', '| A | B |\n|---|---|\n| C | D |', 'Control+x'],
  ['uma citação', '> Observação', 'Backspace'],
  ['uma linha horizontal', '---', 'Delete'],
]) {
  test('remover a seção terminada em ' + kind + ' preserva as linhas vizinhas', async ({ page }) => {
    await page.evaluate(async last => {
      const api = window.desktop
      const id = (await api.preferences()).lastPageId!
      await api.savePage(id, ['Antes', '## Plano', 'Texto', last, '# Outro', 'Depois'].join('\n\n'),
        (await api.readPage(id)).revision)
    }, last)
    await page.reload()
    const body = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await body.locator('h2').click()
    const original = await content(body)
    await body.getByRole('button', { name: 'Recolher seção: Plano' }).click()
    await page.keyboard.press('Control+t')
    await page.keyboard.press(key)
    if (key !== 'Control+x') {
      await expect(body.getByText('Texto', { exact: true })).toBeVisible()
      expect(await content(body)).toEqual(original)
      await page.keyboard.press(key)
    }
    await expect(body.locator(':scope > *')).toHaveText(['Antes', 'Outro', 'Depois'])
    await expect(body.locator('h1')).toHaveText('Outro')
    await page.keyboard.press('Control+z')
    await expect.poll(() => content(body)).toEqual(original)
  })
}

test('Colar pelo menu Editar revela a seleção e Recortar transfere direto', async ({ page, app }) => {
  const body = await open(page)
  const original = await content(body)
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), clipboardText)
  for (const name of ['Colar', 'Recortar']) {
    await selectClosed(body, true)
    const selection = await range(body)
    await page.getByRole('button', { name: 'Editar', exact: true }).click()
    await page.getByRole('group', { name: 'Editar', exact: true }).getByRole('button', { name, exact: true }).click()
    if (name === 'Recortar') {
      await expect(body.locator('p,h2,h3')).toHaveText(['Antes', 'Outro', 'Depois'])
      await expect.poll(() => clipboard(app)).toEqual(section)
    } else {
      await expect(detail(body)).toBeVisible()
      expect(await range(body)).toEqual(selection)
      expect(await content(body)).toEqual(original)
      expect(await clipboard(app)).toEqual([clipboardText])
    }
  }
})

for (const key of ['Delete', 'Backspace', 'Control+v']) {
  test(key + ' revela antes de editar o título ou a seção e ignora a repetição da tecla', async ({ page, app }) => {
    const body = await open(page)
    const original = await content(body)
    for (const wholeSection of [false, true]) {
      await selectClosed(body, wholeSection)
      const selection = await range(body)
      await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), clipboardText)

      const control = key.startsWith('Control+')
      const pressed = control ? key.slice(-1) : key
      if (control) await page.keyboard.down('Control')
      await page.keyboard.down(pressed)
      await expect(detail(body)).toBeVisible()
      await page.keyboard.down(pressed)
      await page.keyboard.up(pressed)
      if (control) await page.keyboard.up('Control')
      const revealed = await range(body)
      expect(revealed.anchor).toBe(selection.anchor)
      expect(revealed.text).toBe(section.join('\n'))
      expect(await content(body)).toEqual(original)
      expect(await clipboard(app)).toEqual([clipboardText])

      await page.keyboard.press(key)
      const replacement = key === 'Control+v' ? clipboardText : ''
      await expect.poll(() => body.textContent()).toBe(['Antes', replacement, 'Outro', 'Depois'].join(''))
      if (!replacement) await expect(body.locator('p,h2,h3')).toHaveText(['Antes', 'Outro', 'Depois'])
      await expect.poll(() => clipboard(app)).toEqual([clipboardText])
      await page.keyboard.press('Control+z')
      await expect.poll(() => content(body)).toEqual(original)
    }
  })
}

for (const method of ['type', 'insertText'] as const) {
  test(method + ' insere o texto completo antes da seção fechada e Ctrl+Z desfaz só a digitação', async ({ page }) => {
    const body = await open(page)
    const original = await content(body)
    await selectClosed(body, true)
    const start = (await range(body)).anchor
    await page.keyboard[method]('Teste')
    await expect(detail(body)).toBeVisible()
    await expect(body.locator('h2').first()).toHaveText('TestePlano')
    await expect.poll(() => body.textContent()).toBe('AntesTeste' + note.slice(1).join(''))
    expect(await range(body)).toEqual({ anchor: start + 5, head: start + 5, text: '' })
    await page.keyboard.press('Control+z')
    await expect.poll(() => content(body)).toEqual(original)
  })
}

test('apagar parte do título continua editando sem abrir a seção', async ({ page }) => {
  const body = await open(page)
  await selectClosed(body, false)
  const start = (await range(body)).anchor
  await page.keyboard.press('Home')
  await expect.poll(() => range(body)).toEqual({ anchor: start, head: start, text: '' })
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(async () => (await range(body)).text).toBe('P')
  await page.keyboard.press('Delete')
  await expect(body.locator('h2').first()).toHaveText('lano')
  await expect(detail(body)).toBeHidden()
})

test('composição de texto mantém o título e o corpo, inclusive depois de reabrir', async ({ page }) => {
  const body = await open(page)
  await selectClosed(body, true)
  const input = await page.context().newCDPSession(page)
  try {
    await input.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 })
    await input.send('Input.imeSetComposition', { text: 'にほん', selectionStart: 3, selectionEnd: 3 })
    await input.send('Input.insertText', { text: '日本' })
  } finally {
    await input.detach()
  }
  await expect(body.locator('h2').first()).toHaveText('日本Plano')
  await expect(detail(body)).toBeVisible()
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(body).toBeEditable()
  await expect(body.locator('p,h2,h3')).toHaveText(['Antes', '日本Plano', ...note.slice(2)])
})

test('digitar sobre toda a nota com seções recolhidas insere antes e não remove nenhuma linha', async ({ page }) => {
  const body = await open(page)
  await body.getByRole('button', { name: 'Recolher seção: Outro' }).click()
  await selectClosed(body, false)
  await page.keyboard.press('Control+a')
  await page.keyboard.type('Novo ')
  await expect(body.locator('p,h2,h3')).toHaveText(['Novo Antes', ...note.slice(1)])
  await expect(body.locator('.heading-fold-hidden')).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(body.locator('p,h2,h3')).toHaveText(note)
})
