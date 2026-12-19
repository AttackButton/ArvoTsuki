import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

async function open(page: Page, dataDir: string) {
  const file = '84ef4072-66f8-455b-9302-4b6d1b7aaf2d.png'
  await copyFile('build/icon.png', join(dataDir, 'assets', file))
  const photo = (name: string) => '<img src="../assets/' + file + '" alt="' + name + '" width="96">'
  const lines = Array.from({ length: 100 }, (_, i) => 'Passagem ' + i)
  await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, ['Antes', photo('Primeira'), 'Entre', photo('Segunda'), ...lines].join('\n\n'))
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  const first = editor.getByAltText('Primeira'), second = editor.getByAltText('Segunda')
  await expect(second).toHaveCSS('height', '96px')
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  return { editor, first, second }
}

// Measure the passage on the screen, since a cut above it must change scrollTop.
async function readElsewhere(editor: Locator) {
  const nearTop = editor.getByText('Passagem 50', { exact: true })
  const offset = await nearTop.evaluate(line => {
    const area = line.closest('.paper-scroll')!
    area.scrollTop += line.getBoundingClientRect().top - area.getBoundingClientRect().top + 6
    return line.getBoundingClientRect().top
  })
  return async () => {
    const y = await nearTop.evaluate(async line => {
      // Include Tiptap's deferred toolbar refocus and Chromium layout.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return line.getBoundingClientRect().top
    })
    expect(Math.abs(y - offset)).toBeLessThanOrEqual(1)
  }
}

test('recuar, recortar, desfazer e refazer objetos separados preserva a passagem em leitura', async ({ page, dataDir }) => {
  const { editor, first, second } = await open(page, dataDir)
  await first.click()
  await second.click({ modifiers: ['Control'] })
  const stayed = await readElsewhere(editor)
  await page.keyboard.press('Tab')
  await expect(editor.locator('p[data-indent="1"] img[data-page-image]')).toHaveCount(2)
  await stayed()
  await page.keyboard.press('Control+x')
  await expect(editor.locator('img[data-page-image]')).toHaveCount(0)
  await expect(editor.getByText('Entre', { exact: true })).toHaveCount(1)
  await stayed()
  await page.keyboard.press('Control+z')
  await expect(editor.locator('img.media-range-selected')).toHaveCount(2)
  await stayed()
  await page.keyboard.press('Control+y')
  await expect(editor.locator('img[data-page-image]')).toHaveCount(0)
  await stayed()
})

test('confirmar a remoção fora da tela não leva a leitura ao ponto de exclusão', async ({ page, dataDir }) => {
  const { editor, first, second } = await open(page, dataDir)
  await first.click()
  await second.click({ modifiers: ['Shift'] })
  const stayed = await readElsewhere(editor)
  await page.keyboard.press('Delete')
  const dialog = page.getByRole('dialog', { name: 'Remover 2 itens da nota?' })
  await dialog.getByRole('button', { name: 'Remover', exact: true }).click()
  await expect(editor.locator('img[data-page-image]')).toHaveCount(0)
  await stayed()
  await page.keyboard.press('Control+z')
  await expect(editor.locator('img[data-page-image]')).toHaveCount(2)
  await stayed()
})

test('redimensionar imagens acima da passagem visível preserva o texto em leitura', async ({ page, dataDir }) => {
  const { editor, first, second } = await open(page, dataDir)
  await first.click()
  await second.click({ modifiers: ['Control'] })
  await second.click({ button: 'right' })
  await page.getByRole('button', { name: 'Redimensionar', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Tamanho dos objetos…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Tamanho dos objetos', exact: true })
  await dialog.getByRole('spinbutton', { name: 'Largura' }).fill('180')
  const stayed = await readElsewhere(editor)
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(editor.locator('img[data-page-image][width="180"]')).toHaveCount(2)
  await stayed()
  await page.locator('footer').getByRole('button', { name: 'Desfazer', exact: true }).click()
  await expect(editor.locator('img[data-page-image][width="96"]')).toHaveCount(2)
  await stayed()
})

test('a seleção de texto pode ser formatada e movida fora da tela, e a digitação volta ao cursor', async ({ page, dataDir }) => {
  const { editor } = await open(page, dataDir)
  const line = editor.getByText('Passagem 1', { exact: true })
  await line.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  const stayed = await readElsewhere(editor)
  await page.keyboard.press('Control+b')
  await expect(editor.locator('strong')).toHaveText('Passagem 1')
  await stayed()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(editor.locator(':scope > p').nth(6)).toHaveText('Passagem 1')
  await stayed()
  await page.keyboard.type('x')
  await expect(editor.getByText('x', { exact: true })).toBeInViewport()
})

test('recuar uma seleção longa preserva o ponto de leitura quando as linhas acima passam a quebrar', async ({ page }) => {
  await page.evaluate(async () => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ pageWidth: 320 })
    const lines = Array.from({ length: 100 }, (_, i) => i === 50 ? 'Passagem 50' : 'Texto de exemplo '.repeat(6) + i)
    await api.savePage(id, lines.join('\n\n'), (await api.readPage(id)).revision)
  })
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await editor.press('Control+a')
  const originalHeight = (await editor.locator('p').first().boundingBox())!.height
  const stayed = await readElsewhere(editor)
  for (let step = 1; step <= 4; step++) {
    await page.keyboard.press('Tab')
    await expect(editor.locator('p').nth(50)).toHaveAttribute('data-indent', String(step))
    await stayed()
  }
  expect((await editor.locator('p').first().boundingBox())!.height).toBeGreaterThan(originalHeight)
})
