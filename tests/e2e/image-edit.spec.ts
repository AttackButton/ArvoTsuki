import { animation as animatedImage } from '../synthetic/images'
import { readFile, readdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const images = (page: Page) => editor(page).locator('img[data-page-image]')
const field = (dialog: Locator, name: string) => dialog.getByRole('spinbutton', { name, exact: true })
const action = (dialog: Locator, name: string) => dialog.getByRole('button', { name, exact: true })
const file = async (dataDir: string, img: Locator) => join(dataDir, 'assets', basename((await img.getAttribute('src'))!))

async function sharedImage(page: Page) {
  await page.evaluate(async () => {
    const api = window.desktop
    const canvas = document.createElement('canvas')
    canvas.width = 800
    canvas.height = 480
    const ctx = canvas.getContext('2d')!
    for (const [color, x, y] of [['#f00', 0, 0], ['#0f0', 400, 0], ['#00f', 0, 240]] as const) {
      ctx.fillStyle = color
      ctx.fillRect(x, y, 400, 240)
    }
    const bytes = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0))
    const { src } = await api.importImage({ kind: 'bytes', bytes })
    const md = '<img src="' + src + '" alt="Mapa" width="120">\n\n<img src="' + src + '" alt="Referência" width="180">'
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, md, (await api.readPage(id)).revision)
  })
  await page.reload()
  await expect(images(page)).toHaveCount(2)
  return images(page)
}

// Read the physical file so a CSS-only crop or a scaled preview cannot pass.
async function bitmap(page: Page, path: string) {
  return page.evaluate(async data => {
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const { width, height } = image
    const ctx = new OffscreenCanvas(width, height).getContext('2d')!
    ctx.drawImage(image, 0, 0)
    image.close()
    const corner = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data)
    return { width, height, corners: [corner(1, 1), corner(width - 2, 1), corner(1, height - 2), corner(width - 2, height - 2)] }
  }, (await readFile(path)).toString('base64'))
}

async function edit(page: Page, target: Locator) {
  await target.click({ button: 'right' })
  await page.getByRole('button', { name: 'Recortar e editar imagem…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Editar imagem' })
  await expect(field(dialog, 'Largura')).toBeEnabled()
  return dialog
}

test('o recorte em pixels substitui só uma ocorrência e pode ser desfeito, refeito e reaberto', async ({ page, dataDir }) => {
  const items = await sharedImage(page)
  const first = items.first()
  const original = await file(dataDir, first)
  const bytes = await readFile(original)
  const src = (await first.getAttribute('src'))!
  const dialog = await edit(page, first)
  await expect(field(dialog, 'Largura')).toHaveValue('800')
  await expect(field(dialog, 'Altura')).toHaveValue('480')
  for (const [label, value] of [['Largura', '320'], ['Altura', '180'], ['Esquerda', '420'], ['Topo', '30']]) {
    await field(dialog, label).fill(value)
    await field(dialog, label).press('Tab')
  }
  await action(dialog, 'Aplicar').click()
  await expect(dialog).toHaveCount(0)
  await expect(items).toHaveCount(2)
  await expect(first).not.toHaveAttribute('src', src)
  const edited = (await first.getAttribute('src'))!
  const green = [0, 255, 0, 255]
  expect(await bitmap(page, await file(dataDir, first))).toEqual({ width: 320, height: 180, corners: Array(4).fill(green) })
  await editor(page).press('Control+z')
  await expect(first).toHaveAttribute('src', src)
  await editor(page).press('Control+y')
  await expect(first).toHaveAttribute('src', edited)
  await editor(page).press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect(first).toHaveAttribute('src', edited)
  await expect(first).toHaveAttribute('width', '120')
  await expect(first).toHaveAttribute('alt', 'Mapa')
  await expect(items.last()).toHaveAttribute('src', src)
  expect(await readFile(original)).toEqual(bytes)
})

test('arrastar recorta em coordenadas do original e inserir como cópia preserva a nota ao desfazer', async ({ page, dataDir }) => {
  const items = await sharedImage(page)
  const original = await file(dataDir, items.first())
  const dialog = await edit(page, items.first())
  const surface = dialog.locator('.image-crop-surface')
  await surface.scrollIntoViewIfNeeded()
  const box = (await surface.boundingBox())!
  await page.mouse.move(box.x + box.width * .1, box.y + box.height * .6)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * .4, box.y + box.height * .9, { steps: 6 })
  await page.mouse.up()
  const width = Number(await field(dialog, 'Largura').inputValue())
  const height = Number(await field(dialog, 'Altura').inputValue())
  expect(Math.abs(width - 240)).toBeLessThan(6)
  expect(Math.abs(height - 144)).toBeLessThan(6)
  await action(dialog, 'Inserir como cópia').click()
  await expect(items).toHaveCount(3)
  const blue = [0, 0, 255, 255]
  expect(await bitmap(page, await file(dataDir, items.nth(1)))).toEqual({ width, height, corners: Array(4).fill(blue) })
  expect(await file(dataDir, items.first())).toBe(original)
  expect(await file(dataDir, items.last())).toBe(original)
  await editor(page).press('Control+z')
  await expect(items).toHaveCount(2)
})

test('restaurar e cancelar descartam ajustes, girar à direita preserva a transparência', async ({ page, dataDir }) => {
  const items = await sharedImage(page)
  const before = await readdir(join(dataDir, 'assets'))
  const dialog = await edit(page, items.first())
  await field(dialog, 'Largura').fill('400')
  await action(dialog, 'Imagem inteira').click()
  await expect(field(dialog, 'Largura')).toHaveValue('800')
  const gray = dialog.getByRole('checkbox', { name: 'Tons de cinza' })
  await gray.check()
  await action(dialog, 'Espelhar na horizontal').click()
  await action(dialog, 'Restaurar').click()
  await expect(gray).not.toBeChecked()
  await field(dialog, 'Altura').fill('190')
  await action(dialog, 'Cancelar').click()
  await expect(dialog).toHaveCount(0)
  expect(await readdir(join(dataDir, 'assets'))).toEqual(before)
  await edit(page, items.first())
  await action(dialog, 'Girar 90° à direita').click()
  await action(dialog, 'Aplicar').click()
  await expect(dialog).toHaveCount(0)
  expect(await bitmap(page, await file(dataDir, items.first()))).toEqual({
    width: 480, height: 800,
    corners: [[0, 0, 255, 255], [255, 0, 0, 255], [0, 0, 0, 0], [0, 255, 0, 255]],
  })
})

test('a alça de recorte, as setas e os filtros alteram o PNG na posição correta', async ({ page, dataDir }) => {
  const items = await sharedImage(page)
  const dialog = await edit(page, items.first())
  const surface = dialog.locator('.image-crop-surface')
  const handle = surface.locator('[data-handle="se"]')
  const box = (await surface.boundingBox())!
  await handle.hover()
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * .25, box.y + box.height * .25, { steps: 4 })
  await page.mouse.up()
  await surface.press('Shift+ArrowRight')
  await surface.press('ArrowDown')
  await expect(field(dialog, 'Esquerda')).toHaveValue('10')
  await expect(field(dialog, 'Topo')).toHaveValue('1')
  const width = Number(await field(dialog, 'Largura').inputValue())
  const height = Number(await field(dialog, 'Altura').inputValue())
  expect(Math.abs(width - 200)).toBeLessThan(4)
  expect(Math.abs(height - 120)).toBeLessThan(4)
  await action(dialog, 'Espelhar na horizontal').click()
  await action(dialog, 'Girar 90° à esquerda').click()
  await expect(field(dialog, 'Topo')).toHaveValue('10')
  await expect(field(dialog, 'Esquerda')).toHaveValue('1')
  await dialog.getByRole('checkbox', { name: 'Tons de cinza' }).check()
  await dialog.getByRole('slider', { name: 'Brilho' }).fill('-50')
  await action(dialog, 'Aplicar').click()
  await expect(dialog).toHaveCount(0)
  const result = await bitmap(page, await file(dataDir, items.first()))
  expect([result.width, result.height]).toEqual([height, width])
  for (const [r, g, b, alpha] of result.corners) {
    expect(r).toBeGreaterThan(24)
    expect(r).toBeLessThan(30)
    expect([g, b, alpha]).toEqual([r, r, 255])
  }
})

test('a edição do SVG e da animação WebP só insere cópias estáticas', async ({ page }) => {
  await page.evaluate(async animation => {
    const api = window.desktop
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40"/></svg>'
    const a = await api.importImage({ kind: 'bytes', name: 'Vetor.svg', bytes: new TextEncoder().encode(svg) })
    const b = await api.importImage({ kind: 'bytes', name: 'Pisca.webp', bytes: Uint8Array.from(atob(animation), c => c.charCodeAt(0)) })
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, '![Vetor](' + a.src + ')\n\n![Pisca](' + b.src + ')', (await api.readPage(id)).revision)
  }, animatedImage('webp').toString('base64'))
  await page.reload()
  for (const target of [editor(page).locator('img[src$=".svg"]'), editor(page).locator('.animation-card')]) {
    const dialog = await edit(page, target)
    await action(dialog, 'Girar 90° à direita').click()
    await expect(action(dialog, 'Aplicar').and(dialog.locator('button:enabled'))).toHaveCount(0)
    await action(dialog, 'Inserir como cópia').click()
    await expect(dialog).toHaveCount(0)
    await expect(target).toBeVisible()
  }
  await expect(editor(page).locator('img[src$=".png"]')).toHaveCount(2)
})
