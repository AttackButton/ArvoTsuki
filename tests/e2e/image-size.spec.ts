import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './electronFixture'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
const attached = (page: Page) => editor(page).locator('img[src^="folio-asset:"]')
type Size = [number, number]

async function pageWithImages(page: Page, sizes: Size[], pageWidth = 780, dimensions: string[] = []) {
  await page.setViewportSize({ width: 1440, height: 900 })
  const files = await page.evaluate(async ({ sizes, pageWidth, dimensions }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    const files = []
    for (const [width, height] of sizes) {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      canvas.getContext('2d')!.fillRect(0, 0, width, height)
      const blob = await new Promise<Blob>(resolve => canvas.toBlob(result => resolve(result!)))
      const { src } = await api.importImage({ kind: 'bytes', bytes: new Uint8Array(await blob.arrayBuffer()) })
      files.push(src)
    }
    const md = files.map((src, index) => dimensions[index] ?
      '<img src="' + src + '" alt="Figura ' + (index + 1) + '" ' + dimensions[index] + '>' :
      '![Figura ' + (index + 1) + '](' + src + ')').join('\n\n') + '\n'
    await api.savePage(id, md, (await api.readPage(id)).revision)
    await api.setPreferences({ pageWidth })
    return files.map(src => src.split('/').at(-1)!)
  }, { sizes, pageWidth, dimensions })
  await page.reload()
  const images = attached(page)
  await expect(images).toHaveCount(sizes.length)
  await expect.poll(() => images.evaluateAll(elements => elements.map(el => (el as HTMLImageElement).naturalWidth)))
    .toEqual(sizes.map(size => size[0]))
  return files
}

function dimensions(page: Page): Promise<Size[]> {
  return attached(page).evaluateAll(elements => elements.map(el => {
    const { width, height } = el.getBoundingClientRect()
    return [width, height] as Size
  }))
}

async function expectDimensions(page: Page, expected: Size[]) {
  await expect(async () => {
    const actual = await dimensions(page)
    expect(actual.length).toBe(expected.length)
    for (const [i, [width, height]] of actual.entries()) {
      expect(Math.abs(width - expected[i][0])).toBeLessThan(1.5)
      expect(Math.abs(height - expected[i][1])).toBeLessThan(1.5)
    }
  }).toPass({ timeout: 3000 })
}

async function drag(page: Page, handle: Locator, dx: number, dy: number) {
  await handle.scrollIntoViewIfNeeded()
  const rect = (await handle.boundingBox())!
  const x = rect.x + rect.width / 2
  const y = rect.y + rect.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 6 })
  await page.mouse.up()
}

async function bulk(page: Page, command: string) {
  await page.getByRole('button', { name: 'Mais formatação', exact: true }).click()
  await page.getByRole('button', { name: 'Tamanho das imagens', exact: true }).click()
  await page.getByRole('button', { name: command, exact: true }).click()
}

test('a alça de movimento acompanha o ajuste ao vivo, a largura máxima e o desfazer dentro da nota', async ({ page }) => {
  await pageWithImages(page, [[360, 180]], 620)
  const image = attached(page).first()
  const handle = page.getByRole('button', { name: 'Mover linha', exact: true })
  const slider = page.getByRole('slider', { name: 'Largura da imagem', exact: true })
  await image.click()
  const grip = (await slider.boundingBox())!
  const follow = async (expected: number) => {
    await expect(handle).toBeVisible()
    await expect(async () => {
      const corner = (await image.boundingBox())!
      const icon = (await handle.boundingBox())!
      expect(corner.width).toBeCloseTo(expected, 0)
      expect(icon.x).toBeCloseTo(corner.x + corner.width + 5, 0)
      expect(icon.y).toBeCloseTo(corner.y, 0)
    }).toPass({ timeout: 3000 })
  }
  await slider.hover()
  await page.mouse.down()
  await page.mouse.move(grip.x + grip.width / 2 - 100, grip.y + grip.height / 2, { steps: 6 })
  await follow(260)
  await page.mouse.up()
  await follow(260)
  await slider.press('End')
  await expect(handle).toBeVisible()
  const note = (await editor(page).boundingBox())!
  const icon = (await handle.boundingBox())!
  expect((await image.boundingBox())!.width).toBeCloseTo(note.width, 0)
  expect(icon.x + icon.width).toBeLessThanOrEqual(note.x + note.width)
  expect(icon.x + icon.width).toBeGreaterThan(note.x + note.width - 10)
  await editor(page).press('Control+z')
  await follow(260)
  await editor(page).press('Control+z')
  await follow(360)
})

test('a alça de canto para no tamanho de miniatura, preservando os ícones e as medidas antigas', async ({ page }) => {
  await pageWithImages(page, [[320, 180], [180, 320], [16, 8]], 780, ['width="1"', 'data-width-percent="25"'])
  const portrait = attached(page).nth(1)
  const width = await portrait.evaluate(img => img.closest('p')!.getBoundingClientRect().width / 4)
  await expectDimensions(page, [[64, 36], [width, width * 16 / 9], [16, 8]])
  await portrait.click()
  const corner = page.getByRole('slider', { name: 'Tamanho da imagem', exact: true })
  await expect(corner).toHaveAttribute('aria-valuemin', '64')
  await drag(page, corner, 0, -Math.round(width * 16 / 9))
  const minimum: Size[] = [[64, 36], [36, 64], [16, 8]]
  await expectDimensions(page, minimum)
  await editor(page).press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('height="64"')
  await page.reload()
  await expect(attached(page).first()).toHaveAttribute('width', '1')
  await expect(portrait).not.toHaveAttribute('data-width-percent')
  await expectDimensions(page, minimum)
})

test('a largura ajustada por uma alça com zoom serve de referência, e o ajuste da página tem um único desfazer', async ({ page, dataDir }) => {
  const initial: Size[] = [[240, 120], [100, 200], [160, 160]]
  const files = await pageWithImages(page, initial)
  const readOriginals = () => Promise.all(files.map(file => readFile(join(dataDir, 'assets', file))))
  const originals = await readOriginals()
  await expectDimensions(page, initial)
  for (let i = 0; i < 5; i++) await editor(page).press('Control+=')
  await expect(page.getByRole('button', { name: /^Zoom da nota/ })).toHaveText('150%')
  const first = attached(page).first()
  await first.click()
  await drag(page, page.getByRole('slider', { name: 'Largura da imagem', exact: true }), -240, 0)
  await expectDimensions(page, [[120, 60], [150, 300], [240, 240]])
  await editor(page).press('Control+0')
  await expectDimensions(page, [[80, 40], [100, 200], [160, 160]])
  const uniform: Size[] = [[80, 40], [80, 160], [80, 80]]
  await bulk(page, 'Igualar à menor largura')
  await expectDimensions(page, uniform)
  await editor(page).press('Control+z')
  await expectDimensions(page, [[80, 40], [100, 200], [160, 160]])
  await editor(page).press('Control+y')
  await expectDimensions(page, uniform)
  await editor(page).press('Control+s')
  await expect.poll(() => page.evaluate(async () => {
    const api = window.desktop
    return (await api.readPage((await api.preferences()).lastPageId!)).markdown
  })).toContain('width="80"')
  await page.reload()
  await expect(attached(page)).toHaveCount(3)
  await expectDimensions(page, uniform)
  await bulk(page, 'Restaurar tamanho automático')
  await expectDimensions(page, initial)
  expect(await readOriginals()).toEqual(originals)
})

test('os limites da coluna preservam as proporções ao igualar larguras e alturas visíveis', async ({ page }) => {
  await pageWithImages(page, [[640, 160], [160, 160], [100, 150]], 360)
  const initial = await dimensions(page)
  const [width, height] = initial[0]
  expect(width).toBeLessThanOrEqual(360)
  expect(width / height).toBeCloseTo(4, 2)
  await bulk(page, 'Igualar à maior largura')
  await expectDimensions(page, [[width, height], [width, width], [width, width * 1.5]])
  await editor(page).press('Control+z')
  await expectDimensions(page, initial)
  await bulk(page, 'Igualar à menor altura')
  await expectDimensions(page, [[width, height], [height, height], [height / 1.5, height]])
  await bulk(page, 'Restaurar tamanho automático')
  await expectDimensions(page, initial)

  await attached(page).nth(1).click()
  await drag(page, page.getByRole('slider', { name: 'Altura da imagem', exact: true }), 0, 30)
  await expectDimensions(page, [[width, height], [190, 190], [100, 150]])
  await bulk(page, 'Igualar à maior altura')
  await expectDimensions(page, [[width, height], [190, 190], [190 / 1.5, 190]])
  const bounds = await attached(page).first().evaluate(el => ({
    right: el.getBoundingClientRect().right,
    columnEdge: el.closest('.tiptap')!.getBoundingClientRect().right,
  }))
  expect(bounds.right).toBeLessThanOrEqual(bounds.columnEdge + 1)
})

test('o painel indica unidades e proporção, aplica 25% da coluna e só restaura ao confirmar', async ({ page }) => {
  await pageWithImages(page, [[320, 160]], 780, ['width="120"'])
  const image = attached(page).first()
  const quarter = await image.evaluate(el => el.closest('p')!.getBoundingClientRect().width / 4)
  const dialog = page.getByRole('dialog', { name: 'Tamanho do objeto' })
  const width = dialog.getByRole('spinbutton', { name: 'Largura', exact: true })
  const height = dialog.getByRole('spinbutton', { name: 'Altura', exact: true })
  const units = dialog.locator('.object-unit')
  const restore = dialog.getByRole('button', { name: 'Restaurar tamanho automático' })
  const open = async () => {
    await image.click({ button: 'right' })
    await page.getByRole('button', { name: 'Redimensionar', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Tamanho do objeto…' }).click()
    await expect(dialog).toBeVisible()
  }
  await open()
  await expect(dialog).not.toContainText('Defina a largura ou a altura')
  await expect(dialog).not.toContainText('Usar como referência')
  await expect(width).toHaveValue('120')
  await expect(units).toHaveText(['px', 'px'])
  await width.fill('260')
  await expect(height).toHaveAttribute('placeholder', '130')
  await height.fill('90')
  await expect(width).toHaveAttribute('placeholder', '180')
  for (const value of [100, 75, 50, 25]) {
    const preset = dialog.getByRole('button', { name: value + '%', exact: true })
    await expect(preset).toHaveAttribute('title', /largura disponível/)
    await preset.click()
    await expect(preset).toHaveAttribute('aria-pressed', 'true')
    await expect(width).toHaveValue(String(value))
    await expect(height).toHaveValue('')
    await expect(units).toHaveText(['%', 'px'])
  }
  await dialog.getByRole('button', { name: 'Aplicar' }).click()
  await expect(image).toHaveAttribute('data-width-percent', '25')
  await expectDimensions(page, [[quarter, quarter / 2]])
  for (const action of ['Cancelar', 'Aplicar']) {
    await open()
    await expect(width).toHaveValue('25')
    await restore.click()
    await expect(width).toHaveValue('')
    await expect(height).toHaveValue('')
    await expect(image).toHaveAttribute('data-width-percent', '25')
    await dialog.getByRole('button', { name: action }).click()
    if (action === 'Cancelar') await expectDimensions(page, [[quarter, quarter / 2]])
  }
  await expect(image).not.toHaveAttribute('data-width-percent')
  await expectDimensions(page, [[320, 160]])
  await editor(page).press('Control+z')
  await expectDimensions(page, [[quarter, quarter / 2]])
})

test('Redimensionar abre ao passar o mouse e restaura em uma só edição as imagens selecionadas', async ({ page }) => {
  await pageWithImages(page, [[320, 160], [300, 150]], 780, ['width="120"', 'width="180"'])
  await expectDimensions(page, [[120, 60], [180, 90]])
  const first = attached(page).first()
  const resize = page.getByRole('button', { name: 'Redimensionar', exact: true })
  const menu = page.getByRole('menu', { name: 'Redimensionar' })
  await first.click({ button: 'right' })
  await resize.hover()
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Tamanho do objeto…', 'Reduzir largura à metade', 'Restaurar tamanho automático',
    'Ajustar este objeto à maior largura da nota', 'Ajustar este objeto à menor largura da nota',
    'Ajustar este objeto à maior altura da nota', 'Ajustar este objeto à menor altura da nota',
    'Aplicar esta largura aos demais objetos da nota', 'Aplicar esta altura aos demais objetos da nota',
  ])
  await expect(menu.getByRole('menuitem', { name: 'Ajustar este objeto à maior largura da nota' })).toHaveAccessibleDescription(/180 px/)
  await expect(menu.getByRole('menuitem', { name: 'Ajustar este objeto à maior altura da nota' })).toHaveAccessibleDescription(/90 px/)
  await menu.getByRole('menuitem', { name: 'Restaurar tamanho automático' }).click()
  await expectDimensions(page, [[320, 160], [180, 90]])
  await editor(page).press('Control+z')
  await expectDimensions(page, [[120, 60], [180, 90]])
  await editor(page).press('Control+a')
  await first.click({ button: 'right' })
  await resize.click()
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Tamanho dos objetos…', 'Restaurar tamanho automático',
    'Ajustar à maior largura desta seleção', 'Ajustar à menor largura desta seleção',
    'Ajustar à maior altura desta seleção', 'Ajustar à menor altura desta seleção',
  ])
  await expect(menu.locator('kbd')).toHaveCount(0)
  await menu.getByRole('menuitem', { name: /Restaurar tamanho automático/ }).click()
  await expectDimensions(page, [[320, 160], [300, 150]])
  await editor(page).press('Control+z')
  await expectDimensions(page, [[120, 60], [180, 90]])
})

test('meia largura respeita o tamanho visível, o zoom, a proporção e o mínimo de uma imagem', async ({ page }) => {
  await pageWithImages(page, [[320, 160], [16, 8]])
  const first = attached(page).first()
  await editor(page).press('Control+=')
  await expect(page.getByRole('button', { name: /^Zoom da nota/ })).toHaveText('110%')
  const half = page.getByRole('menuitem', { name: 'Reduzir largura à metade' })
  async function openMenu(image: Locator) {
    await image.click({ button: 'right' })
    await page.getByRole('button', { name: 'Redimensionar', exact: true }).click()
  }
  for (const target of [160, 80, 64]) {
    await openMenu(first)
    await half.click()
    await expect(first).toHaveAttribute('width', String(target))
    await expectDimensions(page, [[target * 1.1, target * .55], [17.6, 8.8]])
  }
  await openMenu(first)
  await expect(half).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await editor(page).press('Control+z')
  await expect(first).toHaveAttribute('width', '80')
  await openMenu(attached(page).last())
  await expect(half).toBeDisabled()
})
