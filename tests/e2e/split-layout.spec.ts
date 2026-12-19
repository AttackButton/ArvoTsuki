import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

const pane = (page: Page, id: number) => page.locator('article[data-pane="' + id + '"]')
const button = (host: Page | Locator, name: string) => host.getByRole('button', { name, exact: true })
const command = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true })
const size = async (target: Locator) => (await target.boundingBox())!

async function start(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('tab', { selected: true }).click({ button: 'right' })
  await command(page, 'Dividir aba').click()
  await command(page, 'Dividir à direita').click()
  await expect(pane(page, 1)).toBeVisible()
}

async function split(page: Page, source: number, name: string, created: number) {
  await button(pane(page, source), 'Dividir painel').click()
  await button(page, name).click()
  await expect(pane(page, created)).toBeVisible()
}

test('o menu acompanha o lado da divisão, troca de eixo e mantém o mesmo editor', async ({ page }) => {
  await start(page)
  const main = pane(page, 0), side = pane(page, 1)
  const editor = side.getByRole('textbox', { name: 'Conteúdo da nota' })
  const original = await editor.elementHandle()
  const action = async (name: string) => {
    await side.locator('.split-title').click({ button: 'right' })
    await expect(page.getByRole('button', { name: /^Mover divisão/ })).toHaveCount(1)
    await button(page, name).click()
    await expect(editor).toBeFocused()
  }
  await page.getByRole('separator', { name: 'Redimensionar divisão' }).press('Shift+ArrowRight')
  const width = (await size(side)).width
  await action('Mover divisão para a esquerda')
  expect((await size(side)).x).toBeLessThan((await size(main)).x)
  expect((await size(side)).width).toBe(width)
  await action('Mover divisão para a direita')
  expect((await size(side)).x).toBeGreaterThan((await size(main)).x)
  await action('Empilhar painéis')
  expect((await size(side)).y).toBeGreaterThan((await size(main)).y)
  await action('Mover divisão para cima')
  expect((await size(side)).y).toBeLessThan((await size(main)).y)
  await action('Mover divisão para baixo')
  expect((await size(side)).y).toBeGreaterThan((await size(main)).y)
  await action('Colocar painéis lado a lado')
  expect((await size(side)).width).toBe(width)
  expect(await editor.evaluate((node, old) => node === old, original)).toBe(true)
  await expect(page.locator('article[data-pane]')).toHaveCount(2)
})

test('o título gira o par local e a divisória central gira os dois grupos inteiros', async ({ page }) => {
  await start(page)
  await split(page, 1, 'Dividir abaixo', 2)
  const left = await size(pane(page, 0))
  await pane(page, 2).locator('.split-title').click({ button: 'right' })
  await button(page, 'Colocar painéis lado a lado').click()
  expect(await size(pane(page, 0))).toEqual(left)
  expect((await size(pane(page, 2))).x).toBeGreaterThan((await size(pane(page, 1))).x)
  await split(page, 0, 'Dividir à direita', 3)
  const divider = page.getByRole('separator', { name: 'Redimensionar divisão' }).first()
  await divider.click({ button: 'right' })
  await button(page, 'Empilhar painéis').press('Enter')
  await expect(divider).toHaveAttribute('aria-orientation', 'horizontal')
  const [a, b, c, d] = await Promise.all([0, 3, 1, 2].map(id => size(pane(page, id))))
  expect(a.y).toBe(b.y)
  expect(c.y).toBe(d.y)
  expect(c.y).toBeGreaterThan(a.y)
  expect(c.x).toBe(a.x)
  expect(d.x).toBe(b.x)
  await divider.click({ button: 'right' })
  await button(page, 'Colocar painéis lado a lado').click()
  await expect(divider).toHaveAttribute('aria-orientation', 'vertical')
})

test('uma divisão aceita outra em eixo diferente, com ajuste independente por teclado e arraste', async ({ page }) => {
  await start(page)
  await split(page, 1, 'Dividir abaixo', 2)
  const main = pane(page, 0), top = pane(page, 1), bottom = pane(page, 2)
  const initial = await size(main)
  const right = await size(top)
  expect(right.x).toBeGreaterThan(initial.x + initial.width)
  expect(right.y).toBe(initial.y)
  expect((await size(bottom)).x).toBe(right.x)
  expect((await size(bottom)).y).toBeGreaterThan(right.y + right.height)

  const bars = page.getByRole('separator', { name: 'Redimensionar divisão', exact: true })
  await expect(bars).toHaveCount(2)
  const vertical = bars.and(page.locator('[aria-orientation="vertical"]'))
  const horizontal = bars.and(page.locator('[aria-orientation="horizontal"]'))
  await horizontal.press('ArrowUp')
  await expect.poll(async () => (await size(top)).height).toBe(right.height - 12)
  expect(await size(main)).toEqual(initial)

  const handle = await size(vertical)
  const x = handle.x + handle.width / 2
  const y = handle.y + 70
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 75, y, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await size(main)).width).toBe(initial.width + 75)
  expect((await size(top)).height).toBe(right.height - 12)
  await vertical.dblclick()
  await expect.poll(() => size(main)).toEqual(initial)

  await button(top, 'Fechar divisão').click()
  await expect(top).toHaveCount(0)
  await expect(bars).toHaveCount(1)
  await expect.poll(() => size(bottom)).toEqual({ ...right, height: initial.height })
  await expect(page.getByRole('tablist', { name: 'Abas de notas' }).getByRole('tab')).toHaveCount(1)
})

test('o limite inclui o painel principal e fechar uma divisão libera espaço para outra', async ({ page }) => {
  await start(page)
  await split(page, 1, 'Dividir acima', 2)
  await split(page, 2, 'Dividir à esquerda', 3)
  await split(page, 1, 'Dividir à esquerda', 4)
  await split(page, 3, 'Dividir abaixo', 5)
  const all = page.locator('article[data-pane]')
  await expect(all).toHaveCount(6)
  expect((await size(pane(page, 2))).y).toBeLessThan((await size(pane(page, 1))).y)
  expect((await size(pane(page, 3))).x).toBeLessThan((await size(pane(page, 2))).x)
  for (const id of [1, 2, 3, 4, 5]) await expect(button(pane(page, id), 'Dividir painel')).toBeDisabled()
  await page.getByRole('tab', { selected: true }).click({ button: 'right' })
  await expect(command(page, 'Dividir aba')).toBeDisabled()
  await page.keyboard.press('Escape')

  await page.setViewportSize({ width: 720, height: 470 })
  const viewport = page.locator('.split-workspace')
  await expect.poll(() => viewport.evaluate(el => el.scrollWidth > el.clientWidth && el.scrollHeight > el.clientHeight)).toBe(true)
  await button(pane(page, 5), 'Fechar divisão').click()
  await expect(all).toHaveCount(5)
  await expect(button(pane(page, 3), 'Dividir painel')).toBeEnabled()
})
