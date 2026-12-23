import type { Locator, Page } from '@playwright/test'
import type { Preferences } from '../../src/shared/api'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const lines = (page: Page) => editor(page).locator('h2, p')
const all = { preventHeadingLeadingSpaces: true, preventBulletLeadingSpaces: true, preventNumberLeadingSpaces: true }

async function seed(page: Page, markdown: string, preferences?: Partial<Preferences>) {
  const id = await page.evaluate(async ({ markdown, preferences }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
    if (preferences) await api.setPreferences(preferences)
    return id
  }, { markdown, preferences })
  await page.reload()
  await expect(editor(page)).toBeEditable()
  return id
}

// Preserve the count and position of spaces. Chromium may insert NBSP at a boundary.
function text(rows: Locator) {
  return rows.evaluateAll(nodes => nodes.map(node => node.textContent!.replaceAll('\u00a0', ' ')))
}

async function start(page: Page, line: Locator) {
  await line.click()
  await page.keyboard.press('Home')
}

test('ativar as opções preserva o texto antigo e editar só limpa o item alterado, inclusive ao desfazer e reabrir',
  async ({ page, app, dataDir }) => {
    const id = await seed(page, [
      '<h2>  Plano</h2>',
      '<ol start="7"><li><p>  Meta  inicial</p></li><li><p>  Meta  final</p></li></ol>',
      '<ul><li><p>  Material</p></li></ul>',
    ].join('\n\n'))
    const original = ['  Plano', '  Meta  inicial', '  Meta  final', '  Material']
    const changed = ['  Plano', 'Meta  inicial!', '  Meta  final', '  Material']
    const source = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
    const before = await source()
    await expect.poll(() => text(lines(page))).toEqual(original)
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Preferências' })
    await dialog.getByRole('searchbox', { name: 'Pesquisar configurações' }).fill('impedir espaços')
    const group = dialog.getByRole('group', { name: 'Impedir espaços no início do texto', exact: true })
    for (const name of ['Títulos', 'Itens com bullets', 'Itens com numeração']) {
      const box = group.getByRole('checkbox', { name, exact: true })
      await expect(box).not.toBeChecked()
      await box.check()
    }
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(dialog).toBeHidden()
    await lines(page).last().click()
    await page.keyboard.press('Control+s')
    await expect(page.locator('.save-state')).toHaveClass(/saved/)
    expect(await source()).toBe(before)
    expect(await text(lines(page))).toEqual(original)

    await lines(page).nth(1).click()
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await expect.poll(() => text(lines(page))).toEqual(changed)
    await page.keyboard.press('Control+z')
    await expect.poll(() => text(lines(page))).toEqual(original)
    await page.keyboard.press('Control+y')
    await expect.poll(() => text(lines(page))).toEqual(changed)
    await closeTestApp(app)
    const reopened = await launch(dataDir)
    try {
      const next = await reopened.firstWindow()
      await expect.poll(() => text(lines(next))).toEqual(changed)
      await expect(editor(next).locator('ol > li').last()).toHaveAttribute('data-list-marker', '8.')
      expect(await next.evaluate(() => window.desktop.preferences())).toMatchObject(all)
    } finally { await closeTestApp(reopened) }
  })

for (const [label, prefs, expected] of [
  ['padrão', undefined, [' Plano', ' Parte', ' Item', ' Seção', ' Prazo', ' Fim']],
  ['só títulos', { preventHeadingLeadingSpaces: true }, ['Plano', 'Parte', ' Item', 'Seção', ' Prazo', ' Fim']],
  ['só bullets', { preventBulletLeadingSpaces: true }, [' Plano', 'Parte', 'Item', ' Seção', ' Prazo', ' Fim']],
  ['só numeração', { preventNumberLeadingSpaces: true }, [' Plano', ' Parte', ' Item', 'Seção', 'Prazo', ' Fim']],
] as const) {
  test('o espaço inicial em títulos simples e com marcador respeita a combinação de opções — ' + label, async ({ page }) => {
    await seed(page, [
      '## Plano',
      '<ul><li><h2>Parte</h2></li><li><p>Item</p></li></ul>',
      '<ol><li><h2>Seção</h2></li><li><p>Prazo</p></li></ol>',
      'Fim',
    ].join('\n\n'), prefs)
    await expect(editor(page).locator('li > h2')).toHaveCount(2)
    for (let i = 0; i < expected.length; i++) {
      await start(page, lines(page).nth(i))
      await page.keyboard.press('Space')
    }
    await expect.poll(() => text(lines(page))).toEqual(expected)
    await page.keyboard.press('Control+s')
    await expect(page.locator('.save-state')).toHaveClass(/saved/)
    await page.reload()
    await expect.poll(() => text(lines(page))).toEqual(expected)
  })
}

test('converter e colar consomem só os espaços iniciais e preservam a escrita e o recuo', async ({ page, app }) => {
  await seed(page, '<p data-indent="1">  Aula  de hoje</p>\n\n<p>  Ler  texto</p>\n\nResumo', all)
  const body = editor(page)
  await lines(page).first().click()
  await page.getByRole('button', { name: 'Estilo do parágrafo' }).click()
  await page.getByRole('group', { name: 'Opções de formatação' })
    .getByRole('button', { name: 'Título 2', exact: true }).click()
  const heading = body.locator('h2')
  await expect(heading).toHaveAttribute('data-indent', '1')
  expect(await text(heading)).toEqual(['Aula  de hoje'])
  await page.keyboard.press('Control+z')
  await expect.poll(() => text(body.locator('p').first())).toEqual(['  Aula  de hoje'])
  await page.keyboard.press('Control+y')
  await expect(heading).toHaveAttribute('data-indent', '1')

  await lines(page).nth(1).click()
  await page.keyboard.press('Control+.')
  await expect.poll(() => text(body.locator('ul > li > p'))).toEqual(['Ler  texto'])
  await start(page, lines(page).last())
  await page.keyboard.type('a.   ')
  const numbered = body.locator('ol > li')
  await expect(numbered).toHaveAttribute('data-list-marker', 'a.')
  await expect.poll(() => text(numbered)).toEqual(['Resumo'])
  await app.evaluate(({ clipboard }) => clipboard.writeText('   Novo  '))
  await page.keyboard.press('Control+v')
  await expect.poll(() => text(numbered)).toEqual(['Novo  Resumo'])
  await page.keyboard.press('Control+z')
  await expect.poll(() => text(numbered)).toEqual(['Resumo'])
})

for (const enabled of [false, true]) {
  test('Ctrl+C e Ctrl+V preservam os espaços internos com a proteção de números ' + (enabled ? 'ativa' : 'inativa'),
    async ({ page, app }) => {
      await seed(page, '<p>  Estudar  hoje</p>\n\n1. !', { preventNumberLeadingSpaces: enabled })
      const row = editor(page).locator('ol > li > p')
      await start(page, lines(page).first())
      await page.keyboard.press('Shift+End')
      await page.keyboard.press('Control+c')
      await expect.poll(async () => (await app.evaluate(({ clipboard }) => clipboard.readText())).replaceAll('\u00a0', ' '))
        .toBe('  Estudar  hoje')
      await start(page, row)
      await page.keyboard.press('Control+v')
      const expected = [enabled ? 'Estudar  hoje!' : '  Estudar  hoje!']
      await expect.poll(() => text(row)).toEqual(expected)
      await page.keyboard.press('Control+s')
      await expect(page.locator('.save-state')).toHaveClass(/saved/)
      await page.reload()
      await expect.poll(() => text(row)).toEqual(expected)
    })
}
