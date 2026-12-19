import { mediaPath } from '../synthetic/paths'
import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './studyFixture'

const handle = (page: Page) => page.locator('.note-move-handle:visible')
const guide = (page: Page) => page.locator('.note-move-guide:visible')
const preview = (page: Page) => page.locator('.note-move-preview:visible')
const grid = '<table><tr><td data-colwidth="120" style="background-color:#305a78">A</td>' +
  '<td data-colwidth="180">B</td></tr><tr><td data-colwidth="120">C</td><td data-colwidth="180">D</td></tr></table>'

async function open(page: Page, blocks: string[]) {
  await page.evaluate(async markdown => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.savePage(id, markdown, (await api.readPage(id)).revision)
  }, blocks.join('\n\n'))
  await page.reload()
  const editor = page.getByRole('textbox', { name: 'Conteúdo da nota' })
  await expect(editor).toBeEditable()
  return editor
}

async function begin(page: Page, target: Locator, position?: { x: number; y: number }) {
  await target.hover({ position })
  const button = handle(page)
  await expect(button).toHaveCount(1)
  await button.hover()
  const box = (await button.boundingBox())!
  await page.mouse.down()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function cross(page: Page, start: { x: number; y: number }, rows: number, dx = 0) {
  // Each neighboring paragraph occupies about 31 px at the default zoom.
  await page.mouse.move(start.x + dx, start.y + rows * 31, { steps: 8 })
  await expect(guide(page)).toBeVisible()
}

async function expectGuideAcross(page: Page, area: Locator) {
  const bounds = (await area.boundingBox())!
  const line = (await guide(page).boundingBox())!
  expect(line.x).toBeCloseTo(bounds.x, 0)
  expect(line.width).toBeCloseTo(bounds.width, 0)
  return line
}

async function expectFrame(page: Page, original: { width: number; height: number }) {
  const frame = preview(page)
  await expect(frame).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(frame).not.toHaveCSS('border-top-style', 'none')
  const box = (await frame.boundingBox())!
  expect(Math.abs(box.width - original.width)).toBeLessThan(3)
  expect(Math.abs(box.height - original.height)).toBeLessThan(3)
  return box
}

async function sampleImage(page: Page) {
  return page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 160
    canvas.getContext('2d')!.fillRect(0, 0, 320, 160)
    const bytes = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0))
    return (await window.desktop.importImage({ kind: 'bytes', bytes })).src
  })
}

test('arrastar a imagem em diagonal só aplica a ordem e o recuo ao soltar e desfaz ambos de uma vez', async ({ page }) => {
  const src = await sampleImage(page)
  const editor = await open(page, ['Antes', '<img src="' + src + '" alt="Mapa" width="180">', 'Meio', 'Destino', 'Fim'])
  const image = editor.getByRole('img', { name: 'Mapa' })
  await expect(image).toBeVisible()
  const before = (await image.boundingBox())!
  const start = await begin(page, image)
  const order = () => editor.locator(':scope > p').evaluateAll(rows =>
    rows.map(row => row.querySelector<HTMLImageElement>('img[data-page-image]')?.alt || row.textContent))
  const original = ['Antes', 'Mapa', 'Meio', 'Destino', 'Fim']
  const moved = ['Antes', 'Meio', 'Destino', 'Mapa', 'Fim']
  await cross(page, start, 2, 40)
  await expectFrame(page, before)
  await expectGuideAcross(page, editor)
  expect(await order()).toEqual(original)
  expect(await image.boundingBox()).toEqual(before)
  await page.mouse.up()
  await expect(guide(page)).toHaveCount(0)
  await expect(preview(page)).toHaveCount(0)
  await expect.poll(order).toEqual(moved)
  const after = (await image.boundingBox())!
  expect(after.x).toBeGreaterThan(before.x + 5)
  expect([after.width, after.height]).toEqual([before.width, before.height])
  await editor.press('Control+z')
  await expect.poll(order).toEqual(original)
  expect((await image.boundingBox())!.x).toBeCloseTo(before.x, 0)
  await editor.press('Control+y')
  await expect.poll(order).toEqual(moved)
  await editor.press('Control+s')
  await expect(page.locator('.save-state')).toHaveClass(/saved/)
  await page.reload()
  await expect.poll(order).toEqual(moved)
  expect((await image.boundingBox())!.x).toBeCloseTo(after.x, 0)
  await expect(image).toHaveAttribute('width', '180')
  await expect(image).toHaveAttribute('src', 'folio-asset://local/' + src.split('/').at(-1))
})

async function openImageRows(page: Page) {
  const src = await sampleImage(page)
  const rows = [110, 180, 130].map((width, i) =>
    '<p><img src="' + src + '" alt="Foto ' + i + '" width="' + width + '"></p>')
  const editor = await open(page, ['Antes', '<div data-notarium="unmarked-item">' + rows.join('') + '</div>', 'Depois'])
  const images = editor.locator('img[data-page-image]')
  await expect(images).toHaveCount(3)
  await expect(images.last()).toHaveJSProperty('naturalWidth', 320)
  const order = () => editor.locator('p').evaluateAll(lines =>
    lines.map(line => line.querySelector<HTMLImageElement>('img[data-page-image]')?.alt || line.textContent))
  const original = ['Antes', 'Foto 0', 'Foto 1', 'Foto 2', 'Depois']
  await expect.poll(order).toEqual(original)
  return { editor, images, order, original }
}

test('a primeira imagem de um item sobe e recua sozinha e a do meio também tem prévia individual', async ({ page }) => {
  const { editor, images, order, original } = await openImageRows(page)
  const first = (await images.first().boundingBox())!
  const middle = (await images.nth(1).boundingBox())!
  const last = (await images.last().boundingBox())!
  await cross(page, await begin(page, images.first()), -1, 40)
  await expect(page.locator('.note-move-badge')).toHaveText('linha · ↑ 1 · → 1')
  await expectFrame(page, first)
  await expectGuideAcross(page, editor)
  expect(await order()).toEqual(original)
  await page.mouse.up()
  await expect.poll(order).toEqual(['Foto 0', 'Antes', 'Foto 1', 'Foto 2', 'Depois'])
  expect((await images.first().boundingBox())!.x).toBeGreaterThan(first.x + 20)
  expect((await images.nth(1).boundingBox())!.x).toBeCloseTo(middle.x, 0)
  expect((await images.last().boundingBox())!.x).toBeCloseTo(last.x, 0)
  await editor.press('Control+z')
  await expect.poll(order).toEqual(original)
  expect((await images.first().boundingBox())!.x).toBeCloseTo(first.x, 0)
  const grip = await begin(page, images.nth(1))
  await page.mouse.move(grip.x, grip.y - first.height, { steps: 5 })
  await expectGuideAcross(page, editor)
  await expectFrame(page, middle)
  await page.keyboard.press('Escape')
  await page.mouse.up()
})

test('a primeira imagem desce uma linha sozinha e Shift+clique move apenas as imagens selecionadas', async ({ page }) => {
  const { editor, images, order, original } = await openImageRows(page)
  const first = (await images.first().boundingBox())!
  const middle = (await images.nth(1).boundingBox())!
  const grip = await begin(page, images.first())
  await page.mouse.move(grip.x, grip.y + middle.height, { steps: 5 })
  await expect(page.locator('.note-move-badge')).toHaveText('linha · ↓ 1')
  await expectFrame(page, first)
  await page.mouse.up()
  await expect.poll(order).toEqual(['Antes', 'Foto 1', 'Foto 0', 'Foto 2', 'Depois'])
  await editor.press('Control+z')
  await expect.poll(order).toEqual(original)

  await images.first().click()
  await images.nth(1).click({ modifiers: ['Shift'] })
  await expect(editor.locator('.media-range-selected')).toHaveCount(2)
  await cross(page, await begin(page, images.first()), -1)
  await expect(page.locator('.note-move-badge')).toHaveText('2 linhas · ↑ 1')
  await expectFrame(page, { width: middle.width, height: middle.y + middle.height - first.y })
  await expectGuideAcross(page, editor)
  await page.mouse.up()
  await expect.poll(order).toEqual(['Foto 0', 'Foto 1', 'Antes', 'Foto 2', 'Depois'])
  await expect(editor.locator('.media-range-selected')).toHaveCount(2)
  await editor.press('Control+z')
  await expect.poll(order).toEqual(original)
})

test('ao mover uma imagem dentro de uma célula a guia termina nas bordas dessa célula', async ({ page }) => {
  const src = await sampleImage(page)
  const editor = await open(page, ['Topo', grid.replace('>B<',
    '><p>Antes</p><p><img src="' + src + '" alt="Foto" width="80"></p><p>Depois</p><'), 'Fim'])
  const cell = editor.locator('td').nth(1)
  const image = cell.getByRole('img', { name: 'Foto' })
  await expect(image).toBeVisible()
  const before = (await image.boundingBox())!
  await cross(page, await begin(page, image), 1)
  await expectFrame(page, before)
  await expectGuideAcross(page, cell)
  await page.mouse.up()
  await expect(cell.locator('p').last().getByRole('img', { name: 'Foto' })).toBeVisible()
})

test('Esc cancela a prévia da tabela e a alça preserva largura, ordem e cor das células', async ({ page }) => {
  const editor = await open(page, ['Topo', 'Antes', 'Intermediária', grid, 'Depois'])
  const table = editor.locator('table')
  const cell = table.locator('td').first()
  const initial = (await table.boundingBox())!
  const start = await begin(page, cell)
  await cross(page, start, 1)
  await expect(preview(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(guide(page)).toHaveCount(0)
  await expect(preview(page)).toHaveCount(0)
  await page.mouse.up()
  expect(await table.boundingBox()).toEqual(initial)
  const next = await begin(page, cell)
  await cross(page, next, -2)
  await page.mouse.up()
  await expect(editor.locator(':scope > :nth-child(2)')).toHaveClass(/tableWrapper/)
  await expect(table.locator('td')).toHaveText(['A', 'B', 'C', 'D'])
  await expect(cell).toHaveCSS('background-color', 'rgb(48, 90, 120)')
  await expect(cell).toHaveAttribute('data-colwidth', '120')
  expect((await table.boundingBox())!.width).toBeCloseTo(initial.width, 0)
  const horizontal = await begin(page, cell)
  await page.mouse.move(horizontal.x + 40, horizontal.y, { steps: 6 })
  await expect(page.locator('.note-move-badge')).toContainText('→ 1')
  await expect(preview(page)).toBeVisible()
  await expect(guide(page)).toHaveCount(0)
  await page.mouse.up()
  await expect(table).toHaveAttribute('data-table-indent', '1')
  await expect(editor.locator(':scope > :nth-child(2)')).toHaveClass(/tableWrapper/)
  await editor.press('Control+z')
  await expect(table).not.toHaveAttribute('data-table-indent')
  await editor.press('Control+z')
  await expect(editor.locator(':scope > :nth-child(4)')).toHaveClass(/tableWrapper/)
})

test('a alça da tabela segue a borda enquanto a última coluna muda de largura e ao soltar', async ({ page }) => {
  const editor = await open(page, ['Antes', grid, 'Depois'])
  const table = editor.locator('table')
  const cell = table.locator('td').nth(1)
  const box = (await cell.boundingBox())!
  const x = box.x + box.width - 2
  const y = box.y + box.height / 2
  const aligned = async () => {
    await expect(handle(page)).toBeVisible()
    const icon = (await handle(page).boundingBox())!
    const current = (await table.boundingBox())!
    expect(Math.abs(icon.x + icon.width - current.x - current.width)).toBeLessThan(4)
    expect(Math.abs(icon.y + icon.height - current.y)).toBeLessThan(2)
  }
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 75, y, { steps: 5 })
  await expect.poll(async () => (await cell.boundingBox())!.width).toBeGreaterThan(box.width + 65)
  await aligned()
  await page.mouse.up()
  await aligned()
})

test('a guia fica separada da prévia ao subir várias linhas e inverte de lado no mesmo arraste', async ({ page }) => {
  const editor = await open(page, ['Topo', 'Primeira', 'Segunda', 'Terceira', grid, 'Abaixo', 'Fim'])
  const start = await begin(page, editor.locator('td').first())
  for (const rows of [-1, -2, -3, 1, -1]) {
    await cross(page, start, rows)
    await expect(page.locator('.note-move-badge')).toContainText((rows < 0 ? '↑ ' : '↓ ') + Math.abs(rows))
    const frame = (await preview(page).boundingBox())!
    const line = await expectGuideAcross(page, editor)
    const center = line.y + line.height / 2
    const gap = rows < 0 ? frame.y - center : center - frame.y - frame.height
    expect(gap).toBeGreaterThanOrEqual(15)
    expect(gap).toBeLessThanOrEqual(21)
    expect(line.width).toBeGreaterThan(frame.width)
  }
  const dots = await guide(page).evaluate(el => ['::before', '::after'].map((pseudo, index) => {
    const style = getComputedStyle(el, pseudo)
    return {
      radius: style.borderRadius, inset: parseFloat(index === 0 ? style.left : style.right),
      size: parseFloat(style.width), top: style.top, content: style.content,
      solid: style.width === style.height && style.backgroundColor === getComputedStyle(el).backgroundColor,
    }
  }))
  expect(dots[0].content).not.toBe('none')
  expect(dots[0].radius).toBe('50%')
  expect(Math.abs(dots[0].inset)).toBeLessThan(dots[0].size)
  expect(dots[0].solid).toBe(true)
  expect(dots[1]).toEqual(dots[0])
  await expect(guide(page)).toHaveCSS('opacity', '1')
  const opacity = await preview(page).evaluate(el => Number(getComputedStyle(el).opacity))
  expect(opacity).toBeGreaterThanOrEqual(.8)
  expect(opacity).toBeLessThanOrEqual(.85)
  await page.mouse.up()
  await expect(guide(page)).toHaveCount(0)
  await expect(editor.locator(':scope > :nth-child(4)')).toHaveClass(/tableWrapper/)
})

test('a tabela alta atravessa uma linha vazia por passo nos dois sentidos e o contorno acompanha a grade', async ({ page }) => {
  const blank = '<p></p>'
  const tall = grid.replace('<tr>', '<tr data-row-height="240">')
  const editor = await open(page, ['Topo', blank, tall, blank, blank, blank, 'Fim'])
  const wrapper = editor.locator('.tableWrapper')
  const table = wrapper.locator('table')
  const cell = table.locator('td').first()
  const initial = (await table.boundingBox())!
  expect(initial.height).toBeGreaterThan(250)
  expect((await wrapper.boundingBox())!.width).toBeGreaterThan(initial.width + 100)
  const badge = page.locator('.note-move-badge')

  await cross(page, await begin(page, cell), 1)
  await expect(badge).toContainText('↓ 1')
  const down = await expectFrame(page, initial)
  expect(down.y).toBeGreaterThan(initial.y + 20)
  expect(await table.boundingBox()).toEqual(initial)
  await page.mouse.up()
  await expect(preview(page)).toHaveCount(0)
  await expect(editor.locator(':scope > :nth-child(4)')).toHaveClass(/tableWrapper/)
  await expect(wrapper).toHaveCSS('outline-style', 'none')
  await expect(table).toHaveCSS('outline-style', 'solid')
  expect(Math.abs((await table.boundingBox())!.y - down.y)).toBeLessThan(3)

  await cross(page, await begin(page, cell), -1)
  await expect(badge).toContainText('↑ 1')
  await expect(table).toHaveCSS('outline-style', 'none')
  await page.mouse.up()
  await expect(editor.locator(':scope > :nth-child(3)')).toHaveClass(/tableWrapper/)
  expect(await table.boundingBox()).toEqual(initial)

  await cross(page, await begin(page, cell), 1, 40)
  await expect(badge).toContainText('↓ 1 · → 1')
  const diagonal = await expectFrame(page, initial)
  expect(diagonal.x).toBeGreaterThan(initial.x + 20)
  await page.mouse.up()
  await expect(table).toHaveAttribute('data-table-indent', '1')
  await expect(editor.locator(':scope > :nth-child(4)')).toHaveClass(/tableWrapper/)
  await expect(wrapper).toHaveCSS('outline-style', 'none')
  await expect(table).toHaveCSS('outline-style', 'solid')
  await editor.press('Control+z')
  expect(await table.boundingBox()).toEqual(initial)
})

test('a prévia usa a altura das linhas vizinhas com zoom e volta à origem sem deixar recuo', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({ pageZoom: 130 }))
  const editor = await open(page, ['Topo', 'Antes', grid, 'Abaixo', 'Depois', 'Fim'])
  const table = editor.locator('table')
  const origin = (await table.boundingBox())!
  const below = (await editor.getByText('Abaixo', { exact: true }).boundingBox())!
  const next = (await editor.getByText('Depois', { exact: true }).boundingBox())!
  const step = next.y - below.y
  const start = await begin(page, table.locator('td').first())
  const badge = page.locator('.note-move-badge')
  await page.mouse.move(start.x + 48, start.y + step)
  await expect(badge).toContainText('↓ 1 · → 1')
  const first = await expectFrame(page, origin)
  await expectGuideAcross(page, editor)
  await page.mouse.move(start.x + 48, start.y + 2 * step)
  await expect(badge).toContainText('↓ 2 · → 1')
  const frame = await expectFrame(page, origin)
  expect(Math.abs(frame.y - first.y - step)).toBeLessThan(2)
  const line = (await guide(page).boundingBox())!
  expect(Math.abs(line.y + line.height / 2 - next.y - next.height)).toBeLessThan(2)
  await page.mouse.move(start.x, start.y - step)
  await expect(badge).toContainText('↑ 1')
  await page.mouse.move(start.x, start.y)
  await expect(badge).toHaveText('tabela')
  await expect(guide(page)).toHaveCount(0)
  await page.mouse.up()
  await expect(preview(page)).toHaveCount(0)
  expect(await table.boundingBox()).toEqual(origin)
  await expect(table).not.toHaveAttribute('data-table-indent')
})

test('a alça já aparece no canto superior direito do texto ao selecionar linhas com recuos diferentes de baixo para cima', async ({ page }) => {
  const editor = await open(page, [
    'Topo', '<p data-indent="1">Início</p>', '<p data-indent="3">A linha mais longa fica no meio</p>',
    '<p data-indent="2">Última</p>', 'Destino',
  ])
  const lines = editor.locator(':scope > p')
  await lines.first().click()
  const bounds = await lines.evaluateAll(rows => {
    const range = document.createRange()
    const text = rows.slice(1, 4).map(row => {
      range.selectNodeContents(row)
      return range.getBoundingClientRect()
    })
    getSelection()!.setBaseAndExtent(rows[3].firstChild!, 3, rows[1].firstChild!, 1)
    return {
      top: rows[1].getBoundingClientRect().top,
      left: Math.min(...text.map(rect => rect.left)),
      right: Math.max(...text.map(rect => rect.right)),
    }
  })
  // Check the initial reveal, before hovering the handle or starting a drag.
  const button = page.getByRole('button', { name: 'Mover seleção', exact: true })
  await expect(button).toBeVisible()
  const icon = (await button.boundingBox())!
  expect(Math.abs(icon.y - bounds.top)).toBeLessThan(2)
  expect(icon.x - bounds.right).toBeGreaterThanOrEqual(0)
  expect(icon.x - bounds.right).toBeLessThan(10)
  await button.hover()
  await page.mouse.down()
  await cross(page, { x: icon.x + icon.width / 2, y: icon.y + icon.height / 2 }, 1)
  const frame = (await preview(page).boundingBox())!
  expect(frame.x).toBeCloseTo(bounds.left, 0)
  expect(frame.width).toBeCloseTo(bounds.right - bounds.left, 0)
  await expectGuideAcross(page, editor)
  await page.keyboard.press('Escape')
  await page.mouse.up()
})

test('uma seleção reversa que começa e termina no meio do texto desloca as linhas inteiras', async ({ page }) => {
  const editor = await open(page, ['Topo', 'Primeira', 'Segunda', 'Destino', 'Fim'])
  const lines = editor.locator(':scope > p')
  await lines.first().click()
  await lines.evaluateAll(async rows => {
    getSelection()!.setBaseAndExtent(rows[2].firstChild!, 4, rows[1].firstChild!, 2)
    await new Promise(requestAnimationFrame)
  })
  const selection = () => editor.evaluate(() => getSelection()?.toString().replace(/\s+/g, ' '))
  await expect.poll(selection).toBe('imeira Segu')
  const start = await begin(page, editor.getByText('Primeira', { exact: true }), { x: 38, y: 9 })
  await cross(page, start, 1)
  const textWidth = await lines.evaluateAll(rows => {
    const range = document.createRange()
    return Math.max(...rows.slice(1, 3).map(row => {
      range.selectNodeContents(row)
      return range.getBoundingClientRect().width
    }))
  })
  expect((await preview(page).boundingBox())!.width).toBeCloseTo(textWidth, 0)
  await expectGuideAcross(page, editor)
  await page.mouse.up()
  await expect(lines).toHaveText(['Topo', 'Destino', 'Primeira', 'Segunda', 'Fim'])
  await expect.poll(selection).toBe('imeira Segu')
  await editor.press('Control+z')
  await expect(lines).toHaveText(['Topo', 'Primeira', 'Segunda', 'Destino', 'Fim'])
})

test('mover o cartão em reprodução conserva o mesmo vídeo e o player ativo', async ({ page, dataDir }) => {
  const name = 'd16e7d35-0e57-4a28-92ea-698b6341fd50.mp4'
  await copyFile(mediaPath('playback/video.mp4'), join(dataDir, 'assets', name))
  const card = '<figure data-notarium="media"><a href="../assets/' + name + '">Aula</a></figure>'
  const editor = await open(page, ['Antes', card, 'Destino', 'Fim'])
  const figure = editor.locator('figure.media-file')
  await figure.getByRole('button', { name: /^Reproduzir vídeo/ }).click()
  const video = figure.locator('video')
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(.05)
  const original = await video.evaluateHandle((el: HTMLVideoElement) => {
    el.playbackRate = .25
    return el
  })
  const start = await begin(page, figure.locator('figcaption strong'))
  await cross(page, start, 1)
  await page.mouse.up()
  await expect(editor.locator(':scope > :nth-child(3)')).toHaveClass(/media-file/)
  expect(await video.evaluate((el: HTMLVideoElement, previous) => el === previous && !el.paused, original)).toBe(true)
})

test('a preferência da alça começa ligada, persiste desligada e volta a funcionar sem reabrir a nota', async ({ page }) => {
  const editor = await open(page, ['Antes', grid, 'Depois'])
  const cell = editor.locator('td').first()
  async function toggle(show: boolean) {
    await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
    await page.getByRole('button', { name: 'Preferências', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Preferências' })
    const checkbox = dialog.getByRole('checkbox', { name: 'Mostrar alças para mover blocos na nota' })
    await expect(checkbox).toBeChecked({ checked: !show })
    await checkbox.setChecked(show)
    await dialog.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(dialog).toBeHidden()
  }
  await cell.hover()
  await expect(handle(page)).toHaveCount(1)
  await toggle(false)
  await page.reload()
  expect(await page.evaluate(async () => (await window.desktop.preferences()).showMoveHandles)).toBe(false)
  await cell.hover()
  await expect(editor.getByRole('button', { name: 'Copiar tabela inteira' })).toBeVisible()
  await expect(handle(page)).toHaveCount(0)
  await toggle(true)
  await cell.hover()
  await expect(handle(page)).toHaveCount(1)
})

test('recuperar a seleção após Esc permite voltar ao início de vários arrastes e desfazer o retorno', async ({ page }) => {
  const original = ['Topo', 'Primeira', 'Segunda', 'Passagem', 'Destino', 'Fim']
  const editor = await open(page, original)
  const lines = editor.locator(':scope > p')
  await lines.first().click()
  await lines.evaluateAll(rows => getSelection()!.setBaseAndExtent(rows[1].firstChild!, 1, rows[2].firstChild!, 4))
  const first = editor.getByText('Primeira', { exact: true })
  for (const [index, name] of ['Passagem', 'Destino'].entries()) {
    const start = await begin(page, first)
    await cross(page, start, 1)
    await page.mouse.up()
    await expect(lines.nth(index + 1)).toHaveText(name)
  }
  const final = ['Topo', 'Passagem', 'Destino', 'Primeira', 'Segunda', 'Fim']
  await expect(lines).toHaveText(final)
  await editor.press('Escape')
  await editor.press('Control+z')
  await expect.poll(() => editor.evaluate(() => getSelection()?.toString().replace(/\s+/g, ' '))).toBe('rimeira Segu')
  await handle(page).click({ button: 'right' })
  const restore = page.getByRole('button', { name: 'Voltar à posição original', exact: true })
  await expect(restore).toBeEnabled()
  await restore.click()
  await expect(lines).toHaveText(original)
  await editor.press('Control+z')
  await expect(lines).toHaveText(final)
})

test('o menu da tabela desfaz só o último arraste e se desativa depois de editar o texto', async ({ page }) => {
  const editor = await open(page, ['Topo', grid, 'Passagem', 'Destino', 'Fim'])
  const cell = editor.locator('td').first()
  for (const name of ['Passagem', 'Destino']) {
    const start = await begin(page, cell)
    await cross(page, start, 1)
    await page.mouse.up()
    await expect.poll(() => editor.locator('.tableWrapper').evaluate(el => el.previousElementSibling?.textContent)).toBe(name)
  }
  await expect(editor.locator(':scope > :nth-child(4)')).toHaveClass(/tableWrapper/)
  const undo = page.getByRole('button', { name: 'Desfazer último movimento', exact: true })
  await cell.hover()
  await handle(page).click({ button: 'right' })
  await expect(undo).toBeEnabled()
  await undo.click()
  await expect(editor.locator(':scope > :nth-child(3)')).toHaveClass(/tableWrapper/)
  await editor.getByText('Fim', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' novo')
  await cell.hover()
  await handle(page).click({ button: 'right' })
  await expect(undo).toBeDisabled()
  await expect(editor).toContainText('Fim novo')
})

test('o recuo para no limite da página estreita e mantém as medidas gravadas das colunas', async ({ page }) => {
  await page.evaluate(() => window.desktop.setPreferences({ pageWidth: 320 }))
  const editor = await open(page, ['Antes', grid, 'Depois'])
  const table = editor.locator('table')
  const cell = table.locator('td').first()
  const { x, y } = await begin(page, cell)
  await page.mouse.move(x + 210, y, { steps: 6 })
  await expect(page.locator('.note-move-badge')).toContainText('Limite')
  await page.mouse.up()
  const indent = Number(await table.getAttribute('data-table-indent'))
  expect(indent).toBeGreaterThan(0)
  expect(indent).toBeLessThan(5)
  expect((await table.boundingBox())!.width).toBeGreaterThanOrEqual(155)
  await expect(cell).toHaveAttribute('data-colwidth', '120')
  await expect(table.locator('td').nth(1)).toHaveAttribute('data-colwidth', '180')
  await editor.press('Control+z')
  await expect(table).not.toHaveAttribute('data-table-indent')
  await expect(table.locator('td')).toHaveText(['A', 'B', 'C', 'D'])
})

test('a guia da tabela alta faz a nota rolar sem perder o destino sob o ponteiro parado', async ({ page }) => {
  const before = Array.from({ length: 20 }, (_, i) => 'Antes ' + i)
  const after = Array.from({ length: 40 }, (_, i) => 'Depois ' + i)
  const editor = await open(page, [...before, grid.replace('<tr>', '<tr data-row-height="220">'), ...after])
  const area = page.locator('.paper-scroll')
  const box = (await area.boundingBox())!
  const bottom = box.y + box.height
  const next = editor.getByText('Depois 0', { exact: true })
  const initial = (await next.boundingBox())!
  await area.evaluate(async (el, offset) => {
    el.scrollTop += offset
    await new Promise(requestAnimationFrame)
  }, initial.y + initial.height - bottom - 10)
  const top = await area.evaluate(el => el.scrollTop)
  const start = await begin(page, editor.locator('td').first())
  expect(start.y + 31).toBeLessThan(bottom - box.height * .05)
  await cross(page, start, 1)
  const label = page.locator('.note-move-badge')
  await expect(label).toHaveText('tabela · ↓ 1')
  await expect.poll(() => area.evaluate(el => el.scrollTop)).toBeGreaterThan(top + box.height * .05)
  await expect(label).toHaveText('tabela · ↓ 1')
  const line = (await guide(page).boundingBox())!
  expect(line.y + line.height).toBeLessThan(bottom)
  await page.mouse.up()
  await expect(editor.locator(':scope > .tableWrapper + p').first()).toHaveText('Depois 1')
})

test('a base fora da tela é revelada ao recuar pela alça no alto sem trocar de linha', async ({ page }) => {
  const before = Array.from({ length: 20 }, (_, i) => 'Antes ' + i)
  const after = Array.from({ length: 30 }, (_, i) => 'Depois ' + i)
  const editor = await open(page, [...before, grid.replace('</tr><tr>', '</tr><tr data-row-height="300">'), ...after])
  const table = editor.locator('table')
  const area = page.locator('.paper-scroll')
  const box = (await area.boundingBox())!
  const initial = (await table.boundingBox())!
  const bottom = box.y + box.height
  await area.evaluate(async (el, offset) => {
    el.scrollTop += offset
    await new Promise(requestAnimationFrame)
  }, initial.y + initial.height - bottom - 48)
  const start = await begin(page, editor.locator('td').first())
  const top = await area.evaluate(el => el.scrollTop)
  await page.mouse.move(start.x + 40, start.y)
  await expect.poll(() => area.evaluate(el => el.scrollTop)).toBeGreaterThanOrEqual(top + 47)
  await expectFrame(page, initial)
  await expect(guide(page)).toHaveCount(0)
  await page.mouse.up()
  await expect(table).toHaveAttribute('data-table-indent', '1')
  await expect(editor.locator(':scope > .tableWrapper + p')).toHaveText('Depois 0')
})

test('a roda percorre a nota sob o ponteiro, mantém a prévia e solta no destino indicado', async ({ page }) => {
  const after = Array.from({ length: 60 }, (_, i) => 'Depois ' + i)
  const editor = await open(page, ['Topo', grid, ...after])
  const area = page.locator('.paper-scroll')
  const table = editor.locator('table')
  const start = await begin(page, editor.locator('td').first())
  const scroll = () => area.evaluate(el => el.scrollTop)
  const top = await scroll()
  await page.mouse.move(start.x + 40, start.y)
  await page.mouse.wheel(0, 480)
  await expect.poll(scroll).toBe(top + 480)
  await expect(table).not.toBeInViewport()
  await expect(guide(page)).toBeInViewport()
  await expect(preview(page)).toBeInViewport()
  await page.mouse.wheel(0, -355)
  await expect.poll(scroll).toBe(top + 125)
  await expect(page.locator('.note-move-badge')).toHaveText('tabela · ↓ 4 · → 1')
  await page.mouse.up()
  await expect(editor.locator(':scope > .tableWrapper + p')).toHaveText('Depois 4')
  await expect(table).toHaveAttribute('data-table-indent', '1')
  await editor.press('Control+z')
  await expect(editor.locator(':scope > .tableWrapper + p')).toHaveText('Depois 0')
  await expect(table).not.toHaveAttribute('data-table-indent')
})

test('a guia e a prévia ficam estáveis no topo durante a rolagem e Esc restaura a posição', async ({ page }) => {
  const before = Array.from({ length: 80 }, (_, i) => 'Antes ' + i)
  const editor = await open(page, [...before, grid, 'Depois'])
  const area = page.locator('.paper-scroll')
  const box = (await area.boundingBox())!
  await area.evaluate(async el => {
    el.scrollTop = el.scrollHeight
    await new Promise(requestAnimationFrame)
  })
  const start = await begin(page, editor.locator('td').first())
  const top = await area.evaluate(el => el.scrollTop)
  const original = (await editor.locator('table').boundingBox())!
  const nearTop = box.y + box.height * .025
  for (const { y, wheel } of [{ y: nearTop }, { y: box.y - 12 }, { y: nearTop, wheel: true }]) {
    await page.mouse.move(start.x, y)
    if (wheel) await page.mouse.wheel(0, -400)
    // Sample successive paints across several row changes, independent of frame rate.
    const samples = await area.evaluate(async el => {
      const guide = document.querySelector('.note-move-guide')!
      const frame = document.querySelector('.note-move-preview')!
      const badge = document.querySelector('.note-move-badge')!
      const first = el.scrollTop
      const deadline = performance.now() + 5000
      const frames = []
      while (first - el.scrollTop < 130 && performance.now() < deadline) {
        await new Promise(requestAnimationFrame)
        if (el.scrollTop === first) continue
        const line = guide.getBoundingClientRect()
        const rect = frame.getBoundingClientRect()
        const rows = Number(badge.textContent?.match(/↑ (\d+)/)?.[1])
        frames.push({ line: line.top, y: rect.top, width: rect.width, height: rect.height, rows })
      }
      return frames
    })
    const span = (values: number[]) => Math.max(...values) - Math.min(...values)
    expect(samples.length).toBeGreaterThan(1)
    expect(samples.at(-1)!.rows - samples[0].rows).toBeGreaterThanOrEqual(2)
    expect.soft(span(samples.map(s => s.y))).toBeLessThan(1)
    expect.soft(span(samples.map(s => s.line))).toBeLessThan(1)
    expect(samples.every(s => s.line > box.y && s.line < box.y + box.height * .1 &&
      s.y > s.line && s.y + s.height <= box.y + box.height &&
      Math.abs(s.height - original.height) < 1 && Math.abs(s.width - original.width) < 1)).toBe(true)
  }
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(guide(page)).toHaveCount(0)
  await expect.poll(() => area.evaluate(el => el.scrollTop)).toBe(top)
})

test('sair pela lateral mantém a prévia e soltar acima da nota confirma a primeira posição indicada', async ({ page }) => {
  const before = Array.from({ length: 40 }, (_, i) => 'Antes ' + i)
  const editor = await open(page, [...before, grid, 'Depois'])
  const area = page.locator('.paper-scroll')
  const box = (await area.boundingBox())!
  await area.evaluate(async el => {
    el.scrollTop = el.scrollHeight
    await new Promise(requestAnimationFrame)
  })
  const start = await begin(page, editor.locator('td').first())
  const scroll = () => area.evaluate(el => el.scrollTop)
  const top = await scroll()
  await cross(page, start, -1)
  const color = await guide(page).evaluate(el => getComputedStyle(el).backgroundColor)
  async function expectIndicators() {
    await expect(guide(page)).toBeInViewport()
    await expect(preview(page)).toBeInViewport()
    await expect(guide(page)).toHaveCSS('background-color', color)
    await expect(preview(page)).toHaveCSS('border-top-color', color)
  }
  await page.mouse.move(box.x - 12, start.y - 31)
  // Observe the painted state after the pointer has left the note.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expectIndicators()
  await page.mouse.move(start.x, box.y - 12)
  await expect.poll(scroll).toBeLessThan(top - 40)
  await expectIndicators()
  // Keep the pointer still until the guide reaches the first valid position.
  await expect(page.locator('.note-move-badge')).toContainText('↑ ' + before.length, { timeout: 10000 })
  await expectIndicators()
  await page.mouse.up()
  await expect(guide(page)).toHaveCount(0)
  await expect(preview(page)).toHaveCount(0)
  await expect(editor.locator(':scope > :first-child')).toHaveClass(/tableWrapper/)
  await expect(editor.locator(':scope > .tableWrapper + p')).toHaveText(before[0])
  await expect(editor.locator('table')).not.toHaveAttribute('data-table-indent')
  await editor.press('Control+z')
  await expect(editor.locator(':scope > :nth-child(' + (before.length + 1) + ')')).toHaveClass(/tableWrapper/)
  await expect(editor.locator(':scope > .tableWrapper + p')).toHaveText('Depois')
})

test('manter o ponteiro abaixo da nota rola para baixo e Esc restaura a ordem e a rolagem', async ({ page }) => {
  const editor = await open(page, ['Antes', grid, ...Array.from({ length: 80 }, (_, i) => 'Linha ' + i)])
  const area = page.locator('.paper-scroll')
  const box = (await area.boundingBox())!
  const start = await begin(page, editor.locator('td').first())
  const top = await area.evaluate(el => el.scrollTop)
  await page.mouse.move(start.x, box.y + box.height + 8, { steps: 6 })
  await expect.poll(() => area.evaluate(el => el.scrollTop)).toBeGreaterThan(top + 60)
  await expect(guide(page)).toBeInViewport()
  await expect(preview(page)).toBeInViewport()
  await expect(page.locator('.note-move-badge')).toContainText('↓')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(guide(page)).toHaveCount(0)
  await expect(preview(page)).toHaveCount(0)
  await expect.poll(() => area.evaluate(el => el.scrollTop)).toBe(top)
  await expect(editor.locator(':scope > :nth-child(2)')).toHaveClass(/tableWrapper/)
  await expect(editor.locator('table')).not.toHaveAttribute('data-table-indent')
})
