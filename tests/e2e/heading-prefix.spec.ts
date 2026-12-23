import type { Locator, Page } from '@playwright/test'
import { closeTestApp, expect, launch, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const prefix = 'data-heading-prefix'

async function seed(page: Page, markdown: string) {
  const id = await page.evaluate(async text => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, text, (await api.readPage(id)).revision)
    return id
  }, markdown)
  await page.reload()
  await expect(editor(page)).toBeEditable()
  return id
}

async function edit(page: Page, heading: Locator) {
  await heading.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await expect(heading).toHaveAttribute(prefix, '##')
  expect(await heading.evaluate(el => getComputedStyle(el, '::before').content)).toBe('"##"')
}

function caret(line: Locator) {
  return line.evaluate(el => {
    const selection = getSelection()
    if (!selection?.isCollapsed || !selection.anchorNode || !el.contains(selection.anchorNode)) return null
    const range = document.createRange()
    range.setStart(el, 0)
    range.setEnd(selection.anchorNode, selection.anchorOffset)
    return range.toString().length
  })
}

async function chooseBlock(page: Page, name: string) {
  await page.getByRole('button', { name: 'Estilo do parágrafo' }).click()
  await page.getByRole('group', { name: 'Opções de formatação' }).getByRole('button', { name, exact: true }).click()
}

test('Backspace retira o bullet, revela os # junto do texto e apaga um sinal por toque', async ({ page }) => {
  await seed(page, '- #### Plano\n  - Filha\n\nMargem')
  const body = editor(page)
  const heading = body.locator('h4')
  const parent = body.locator(':scope > ul > li')
  const daughter = body.getByText('Filha', { exact: true })
  const left = (el: Locator) => el.evaluate(node => node.getBoundingClientRect().left)
  const childLeft = await left(daughter)
  await heading.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await expect(parent).toHaveCount(0)
  await expect(heading).not.toHaveAttribute(prefix)
  await expect(heading).toHaveText('Plano')
  expect(await left(daughter)).toBeCloseTo(childLeft, 0)
  await page.keyboard.press('Control+z')
  await expect(parent).toHaveAttribute('data-list-marker', '•')
  await page.keyboard.press('Control+y')
  for (const hashes of ['####', '###', '##', '#']) {
    await page.keyboard.press('Backspace')
    await expect(parent).toHaveCount(0)
    await expect(heading).toHaveAttribute(prefix, hashes)
    expect(await heading.evaluate(el => {
      const style = getComputedStyle(el, '::before')
      return [style.content, style.marginInlineEnd, style.paddingInlineEnd, el.textContent]
    })).toEqual(['"' + hashes + '"', '0px', '0px', 'Plano'])
    expect(await caret(heading)).toBe(0)
  }
  await page.keyboard.press('Backspace')
  await expect(body.locator('[data-notarium="unmarked-item"] > p')).toHaveText('Plano')
  expect(await left(daughter)).toBeCloseTo(childLeft, 0)
})

test('H1 e o comando de bullet alteram o título e o marcador de forma independente', async ({ page }) => {
  await seed(page, '- ## Plano\n  - Filha\n\nMargem')
  const body = editor(page)
  const bullet = page.getByRole('button', { name: /^Lista com bullets/ })
  const marked = body.locator(':scope > ul > li')
  const child = body.getByText('Filha', { exact: true })
  await body.locator('h2').click()
  await chooseBlock(page, 'Título 1')
  await expect(marked.locator(':scope > h1')).toHaveText('Plano')
  await expect(marked).toHaveAttribute('data-list-marker', '•')
  await bullet.click()
  await expect(marked).toHaveCount(0)
  await expect(body.locator('h1')).toHaveText('Plano')
  await expect(child).toBeVisible()
  await bullet.click()
  await expect(marked.locator(':scope > h1')).toHaveText('Plano')
  await chooseBlock(page, 'Parágrafo')
  await expect(marked.locator(':scope > p')).toHaveText('Plano')
  await expect(marked).toHaveAttribute('data-list-marker', '•')
  await expect(marked.locator('ul > li > p')).toHaveText('Filha')
})

test('Backspace edita o nível de uma seção recolhida e Espaço confirma em um só passo', async ({ page }) => {
  const id = await seed(page, 'Acima\n\n## Plano\n\nCorpo\n\n# Fim')
  const body = editor(page)
  const h2 = body.locator('h2')
  const h5 = body.locator('h5')
  const detail = body.getByText('Corpo', { exact: true })
  await body.getByRole('button', { name: 'Recolher seção: Plano', exact: true }).click()
  await expect(detail).toBeHidden()
  await edit(page, h2)
  expect(await h2.textContent()).toBe('Plano')
  await page.keyboard.type('#####')
  await expect(h2).toHaveAttribute(prefix, '######')
  await page.keyboard.press('Backspace')
  await expect(h2).toHaveAttribute(prefix, '#####')
  await page.keyboard.press('Space')
  await expect(body.locator('[data-heading-prefix]')).toHaveCount(0)
  expect(await h5.textContent()).toBe('Plano')
  expect(await caret(h5)).toBe(0)
  await expect(detail).toBeHidden()
  await page.keyboard.press('Control+z')
  await expect(h2).toHaveText('Plano')
  await page.keyboard.press('Control+y')
  await expect(h5).toHaveText('Plano')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown.trim(), id))
    .toBe('Acima\n\n##### Plano\n\nCorpo\n\n# Fim')
  await page.reload()
  await expect(h5).toHaveText('Plano')
  await expect(body.getByRole('button', { name: 'Expandir seção: Plano', exact: true })).toBeVisible()
  await expect(detail).toBeHidden()
})

test('Esc cancela no início do título e fechar o aplicativo com o prefixo aberto preserva a nota', async ({ page, app, dataDir }) => {
  const id = await seed(page, 'Acima\n\n## Revisar')
  const before = await page.evaluate(id => window.desktop.readPage(id), id)
  const h2 = editor(page).locator('h2')
  await edit(page, h2)
  await page.keyboard.press('Backspace')
  await expect(h2).toHaveAttribute(prefix, '#')
  await page.keyboard.press('Escape')
  await expect(h2).not.toHaveAttribute(prefix)
  expect(await h2.textContent()).toBe('Revisar')
  expect(await caret(h2)).toBe(0)
  await page.keyboard.press('Backspace')
  await page.keyboard.type('#')
  await expect(h2).toHaveAttribute(prefix, '###')
  await closeTestApp(app)
  const reopened = await launch(dataDir)
  try {
    const next = await reopened.firstWindow()
    await expect(editor(next).locator('h2')).toHaveText('Revisar')
    await expect(editor(next).locator('[data-heading-prefix]')).toHaveCount(0)
    const after = await next.evaluate(id => window.desktop.readPage(id), id)
    expect(after.markdown).toBe(before.markdown)
    expect(after.revision).toBe(before.revision)
  } finally { await closeTestApp(reopened) }
})

test('o comando Parágrafo preserva o número, o recuo, a formatação e os filhos', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({ showListFoldControls: true }))
  await seed(page, '<ol start="8"><li><h2 data-indent="1"><strong>Planejar</strong> hoje</h2>' +
    '<ul><li><p>Detalhe</p></li></ul></li><li><p>Entrega</p></li></ol>')
  const items = editor(page).locator(':scope > ol > li')
  const first = items.first()
  const title = first.locator(':scope > h2')
  const paragraph = first.locator(':scope > p')
  const child = first.locator(':scope > ul > li > p')
  await title.locator('.heading-fold-toggle').click()
  await expect(child).toBeHidden()
  await title.click()
  await page.keyboard.press('Home')
  await chooseBlock(page, 'Parágrafo')
  await expect(paragraph).toHaveAttribute('data-indent', '1')
  expect(await caret(paragraph)).toBe(0)
  await expect(first.locator(':scope > .list-fold-toggle')).toHaveAttribute('aria-expanded', 'false')
  await expect(child).toBeHidden()
  await page.keyboard.press('Control+z')
  await expect(title).toHaveAttribute('data-indent', '1')
  await expect(title.locator('.heading-fold-toggle')).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Control+y')
  await expect(paragraph).toHaveText('Planejar hoje')
  await expect(child).toBeHidden()
  await page.keyboard.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(first).toHaveAttribute('data-list-marker', '8.')
  await expect(items.last()).toHaveAttribute('data-list-marker', '9.')
  await expect(paragraph).toHaveAttribute('data-indent', '1')
  await expect(paragraph.locator('strong')).toHaveText('Planejar')
  await expect(child).toHaveText('Detalhe')
  await expect(child).toBeHidden()
  await first.locator(':scope > .list-fold-toggle').click()
  await expect(child).toBeVisible()
})

test('editar o nível com proteção de espaços conserva o vínculo e separa a digitação do histórico', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({
    preventHeadingLeadingSpaces: true, preventBulletLeadingSpaces: true, preventNumberLeadingSpaces: true,
  }))
  const anchor = '8db31287-031c-4b9a-88fd-4919027fa1ce'
  await seed(page, '<ul><li><h2 data-heading-id="' + anchor + '">Plano</h2></li></ul>')
  const body = editor(page)
  const h2 = body.locator('h2')
  await h2.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await expect(body.locator('ul')).toHaveCount(0)
  await edit(page, h2)
  await page.keyboard.press('Shift+Digit3')
  await expect(h2).toHaveAttribute(prefix, '###')
  await page.keyboard.press('Control+z')
  await expect(h2).not.toHaveAttribute(prefix)
  await page.keyboard.press('Backspace')
  await page.keyboard.insertText('#')
  await page.keyboard.press('Space')
  const h3 = body.locator('h3')
  await expect(h3).toHaveAttribute('data-heading-id', anchor)
  await page.keyboard.type('Novo ')
  await expect(h3).toHaveText('Novo Plano')
  await page.keyboard.press('Control+z')
  await expect(h3).toHaveText('Plano')
  await page.keyboard.press('Control+z')
  await expect(h2).toHaveAttribute('data-heading-id', anchor)
  await expect(h2).toHaveText('Plano')
  await page.keyboard.press('Control+z')
  await expect(body.locator('ul > li')).toHaveAttribute('data-list-marker', '•')
})
