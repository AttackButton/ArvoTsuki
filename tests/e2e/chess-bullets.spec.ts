import type { Page } from '@playwright/test'
import { expect, launch, test } from './studyFixture'

const pieces = ['♚', '♛', '♜', '♝', '♞', '♟']
const originalStyles = ['chess-king', 'chess-queen', 'chess-rook', 'chess-bishop', 'chess-knight', 'chess-pawn']
const originalChess = [...pieces, '♔', '♕', '♖', '♗', '♘', '♙']
const chess = [...'\uE000\uE001♜♝♞\uE002\uE003\uE004♖♗♘\uE005']
const styles = ['chess-king-2', 'chess-queen-2', 'chess-rook', 'chess-bishop', 'chess-knight', 'chess-pawn-2']
const models = [
  { name: 'Xadrez', id: 'chess', glyphs: chess, bullets: [...styles, ...styles.map(style => 'hollow-' + style)] },
  { name: 'Xadrez 2', id: 'chess-2', glyphs: originalChess, bullets: [...originalStyles, ...originalStyles.map(style => 'hollow-' + style)] },
  { name: 'Xadrez e naipes', id: 'chess-suits', glyphs: [...chess.slice(0, 6), '♠', '♥', '♣', '♦'],
    bullets: [...styles, 'spade', 'heart', 'club', 'diamond'] },
  { name: 'Xadrez (só cheias)', id: 'chess-filled', glyphs: pieces, bullets: originalStyles },
]
const defaults = ['•', '◦', '▪', '▫', '♦', '♢', '▶', '▷', '–', '▲', '△', '•', '◦']

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'Conteúdo da nota' })
}

async function openList(page: Page, levels: number, suffix = '') {
  const markdown = Array.from({ length: levels }, (_, i) => '  '.repeat(i) + '- Item ' + (i + 1)).join('\n')
  const saved = await page.evaluate(async source => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    return { id, revision: await api.savePage(id, source, (await api.readPage(id)).revision) }
  }, markdown + suffix)
  await page.reload()
  await expect(editor(page).locator(':scope > ul').first().locator('li[data-list-marker]')).toHaveCount(levels)
  return saved
}

async function expectMarkers(page: Page, expected: string[]) {
  await expect.poll(() => editor(page).locator('li[data-list-marker]').evaluateAll(
    items => items.map(item => item.getAttribute('data-list-marker')),
  )).toEqual(expected)
}

test('as peças mantêm a altura do losango e só o rei e a dama de Xadrez são mais largos', async ({ page }) => {
  await openList(page, 12)
  await editor(page).getByText('Item 1', { exact: true }).click()
  await page.getByRole('button', { name: 'Escolher bullet' }).click()
  await page.getByRole('button', { name: 'Xadrez', exact: true }).click()
  await expectMarkers(page, chess)
  const samples = await editor(page).locator('li[data-list-marker]').evaluateAll(async (items, extra) => {
    await document.fonts.ready
    const context = document.createElement('canvas').getContext('2d')!
    const style = getComputedStyle(items[0], '::before')
    return [16, 20, 100].map(size => {
      context.font = style.fontWeight + ' ' + size + 'px ' + style.fontFamily
      return ['♦', ...items.map(item => item.getAttribute('data-list-marker')!), ...extra].map(glyph => {
        const m = context.measureText(glyph)
        context.clearRect(0, 0, 100, 120)
        context.fillText(glyph, 0, 100)
        const pixels = context.getImageData(0, 0, 100, 120).data
        let ink = 0
        for (let i = 3; i < pixels.length; i += 4) ink += pixels[i]
        return {
          glyph,
          size,
          ink,
          advance: m.width,
          width: m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
          height: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent,
          image: context.canvas.toDataURL(),
        }
      })
    })
  }, originalChess.filter(glyph => !chess.includes(glyph)))
  // Extra width in em for each crown, solid and outlined.
  const wider = new Map([[chess[0], 0.06], [chess[6], 0.06], [chess[1], 0.11], [chess[7], 0.11]])
  for (const [diamond, ...figures] of samples) {
    expect(new Set(figures.map(figure => figure.image)).size).toBe(18)
    for (let i = 0; i < pieces.length; i++)
      expect(figures[i + pieces.length].ink).toBeLessThan(figures[i].ink)
    for (let i = chess.length; i < chess.length + 3; i++)
      expect(figures[i + 3].ink).toBeLessThan(figures[i].ink)
    for (const figure of figures) {
      expect(figure.height).toBe(diamond.height)
      const delta = (wider.get(figure.glyph) ?? 0) * figure.size
      expect(figure.advance - diamond.advance).toBeCloseTo(delta, 2)
      expect(figure.width).toBe(diamond.width + Math.round(delta))
    }
  }
})

test('a dama alinhada à esquerda cabe na primeira coluna desde a prévia', async ({ page }) => {
  const format = 'decimal lower-alpha lower-roman chess-queen-2 circle square hollow-square left 0'
  await openList(page, 1, '\n\nIntervalo\n\n<ul data-list-format="' + format + '"><li><p>Dama</p></li></ul>')
  const note = editor(page)
  const line = note.getByText('Dama', { exact: true })
  await line.click()
  const textStart = (await line.boundingBox())!.x
  const left = async (selector: string) => note.locator(selector).last().evaluate(el =>
    el.getBoundingClientRect().left + parseFloat(getComputedStyle(el, '::before').left))
  const margin = (await note.boundingBox())!.x
  expect(await left('li[data-list-marker]')).toBeCloseTo(margin, 1)
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(note.locator('[data-pending-marker]')).toHaveAttribute('data-pending-marker', chess[1])
  expect(await left('[data-pending-marker]')).toBeCloseTo(margin, 1)
  await page.keyboard.insertText('Outra dama')
  expect(await left('li[data-list-marker]')).toBeCloseTo(margin, 1)
  expect((await note.getByText('Outra dama').boundingBox())!.x).toBe(textStart)
})

async function openPreferences(page: Page) {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Preferências', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Preferências' })
  await dialog.getByText('Personalizar Numeração', { exact: true }).click()
  return {
    model: dialog.getByLabel('Modelo de bullets padrão'),
    numbering: dialog.getByLabel('Modelo de numeração padrão'),
    bullet: (level: number) => dialog.getByLabel('Bullet do nível ' + level, { exact: true }),
    save: dialog.getByRole('button', { name: 'Salvar' }),
  }
}

function bulletMenu(page: Page) {
  const menu = page.getByRole('group', { name: 'Opções de bullets' })
  const choice = (name: string) => menu.getByRole('button', { name, exact: true })
  const more = choice('Mais modelos')
  const less = choice('Menos modelos')
  async function expectCollapsed() {
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await expect(menu.locator('.bullet-model')).toHaveCount(4)
    for (const name of ['Padrão', 'Xadrez', 'Xadrez 2', 'Xadrez e naipes']) await expect(choice(name)).toBeVisible()
    await expect(choice('Xadrez (só cheias)')).toBeHidden()
    await expect(choice('Meu modelo')).toBeHidden()
    await expect(choice('♘ Cavalo (contorno)')).toBeVisible()
  }
  async function open() {
    await page.getByRole('button', { name: 'Escolher bullet', exact: true }).click()
    await expectCollapsed()
  }
  async function expand() {
    await more.click()
    await expect(less).toHaveAttribute('aria-expanded', 'true')
    await expect(choice('Xadrez (só cheias)')).toBeVisible()
    await expect(choice('♘ Cavalo (contorno)')).toBeVisible()
  }
  return { menu, choice, open, expand, expectCollapsed }
}

test('Mais modelos revela a preferência personalizada e permite aplicá-la a outra lista', async ({ page }) => {
  const { id } = await openList(page, 2, '\n\nSeparação\n\n- Destino\n  - Detalhe')
  const destination = editor(page).getByText('Destino', { exact: true })
  const { menu, choice, open, expand, expectCollapsed } = bulletMenu(page)
  await destination.click()
  await open()
  await expand()
  await expect(menu.locator('.bullet-model')).toHaveCount(5)
  await expect(choice('Meu modelo')).toBeHidden()
  await choice('Xadrez').click()
  await expectMarkers(page, ['•', '◦', ...chess.slice(0, 2)])

  const prefs = await openPreferences(page)
  await prefs.bullet(1).selectOption('dash')
  await prefs.bullet(2).selectOption('hollow-chess-knight')
  await prefs.save.click()
  await expectMarkers(page, ['–', '♘', ...chess.slice(0, 2)])
  await destination.click()
  await open()
  await expand()
  await expect(menu.locator('.bullet-model')).toHaveCount(6)
  const custom = choice('Meu modelo')
  await expect(custom.locator('small')).toHaveText('– ♘ ▪ ▫ ♦ ♢ ▶ ▷ – ▲ △')
  await choice('Menos modelos').click()
  await expectCollapsed()
  await expand()
  await custom.click()
  await expectMarkers(page, ['–', '♘', '–', '♘'])
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id))
    .toContain('dash hollow-chess-knight square hollow-square')
  await page.reload()
  await expectMarkers(page, ['–', '♘', '–', '♘'])
  await destination.click()
  await open()
  await expand()
  await expect(custom).toHaveAttribute('aria-pressed', 'true')
})

test('o teclado expande os modelos da nota e reutiliza uma sequência sem duplicar variações de alinhamento', async ({ page }) => {
  const custom = (align: string) => '<ul data-list-format="decimal lower-alpha lower-roman heart club square dash '
    + align + ' 0.2"><li><p>Origem</p></li></ul>'
  await openList(page, 2, '\n\n' + custom('left') + '\n\nOutra lista\n\n' + custom('right'))
  await expectMarkers(page, ['•', '◦', '♥', '♥'])
  await editor(page).getByText('Item 1', { exact: true }).click()
  const { menu, choice, expectCollapsed } = bulletMenu(page)
  await page.getByRole('button', { name: 'Escolher bullet', exact: true }).press('Enter')
  await expectCollapsed()
  await expect(choice('Padrão')).toBeFocused()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown')
  await expect(choice('Mais modelos')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(choice('Menos modelos')).toBeFocused()
  await expect(menu.locator('.bullet-model')).toHaveCount(6)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(choice('Da nota (1)')).toBeFocused()
  await page.keyboard.press('Enter')
  await expectMarkers(page, ['♥', '♣', '♥', '♥'])
  await expect(editor(page).locator(':scope > ul').first()).toHaveAttribute('data-list-format', /right 0\.2$/)
})

for (const model of models) {
  test(`${model.name} recomeça no ${model.glyphs.length + 1}º nível e conserva a peça escolhida por linha`, async ({ page }) => {
    const { id } = await openList(page, 6)
    const item = (level: number) => editor(page).getByText('Item ' + level, { exact: true })
    const { menu, choice, open, expand } = bulletMenu(page)
    await item(1).click()
    await open()
    if (model.id === 'chess-filled') await expand()
    await expect(menu.getByRole('heading', { name: 'Modelo da lista inteira' })).toBeVisible()
    await expect(choice(model.name).locator('small')).toHaveText(model.glyphs.join(' '))
    for (const name of ['♚ Rei', '♛ Dama', '♜ Torre', '♝ Bispo', '♞ Cavalo', '♟ Peão',
      '\uE000 Rei 2', '\uE001 Dama 2', '\uE002 Peão 2', '\uE003 Rei 2 (contorno)', '\uE004 Dama 2 (contorno)', '\uE005 Peão 2 (contorno)',
      '♔ Rei (contorno)', '♕ Dama (contorno)', '♖ Torre (contorno)', '♗ Bispo (contorno)', '♘ Cavalo (contorno)', '♙ Peão (contorno)'])
      await expect(choice(name)).toHaveCount(1)
    await choice(model.name).click()
    await expectMarkers(page, model.glyphs.slice(0, 6))
    expect((await page.evaluate(() => window.desktop.preferences())).listFormat.bullets).toHaveLength(11)

    await item(6).click()
    await page.keyboard.press('End')
    const preview = editor(page).locator('[data-pending-marker]')
    const sequence = [...model.glyphs, model.glyphs[0]]
    for (let level = 7; level <= sequence.length; level++) {
      await page.keyboard.press('Enter')
      await expect(preview).toHaveAttribute('data-pending-marker', sequence[level - 2])
      await page.keyboard.press('Tab')
      await expect(preview).toHaveAttribute('data-pending-marker', sequence[level - 1])
      await page.keyboard.insertText('Item ' + level)
    }
    await expectMarkers(page, sequence)

    await item(2).click()
    await open()
    const knight = model.id === 'chess-filled'
      ? { name: '♞ Cavalo', style: 'chess-knight', glyph: '♞' }
      : { name: '♘ Cavalo (contorno)', style: 'hollow-chess-knight', glyph: '♘' }
    await choice(knight.name).click()
    await page.keyboard.press('Control+s')
    const read = () => page.evaluate(async id => (await window.desktop.readPage(id)).markdown, id)
    await expect.poll(read).toContain('data-marker-style="' + knight.style + '"')
    expect(await read()).toContain(model.bullets.join(' '))
    await page.reload()
    await expectMarkers(page, [sequence[0], knight.glyph, ...sequence.slice(2)])
    await item(1).click()
    await open()
    if (model.id === 'chess-filled') await expand()
    await expect(choice(model.name)).toHaveAttribute('aria-pressed', 'true')
    await choice('Padrão').click()
    await expectMarkers(page, ['•', knight.glyph, ...defaults.slice(2, sequence.length)])
  })

  test(`a preferência ${model.name} persiste ao reabrir e permite voltar aos onze níveis`, async ({ page, app, dataDir }) => {
    const { id, revision } = await openList(page, 13)
    const expected = Array.from({ length: 13 }, (_, i) => model.glyphs[i % model.glyphs.length])
    await expectMarkers(page, defaults)
    const prefs = await openPreferences(page)
    await expect(prefs.model).toHaveValue('standard')
    await prefs.numbering.selectOption('legal')
    await prefs.model.selectOption({ label: model.name })
    await expect(prefs.model).toHaveValue(model.id)
    for (const [index, style] of model.bullets.entries()) await expect(prefs.bullet(index + 1)).toHaveValue(style)
    await prefs.save.click()
    await expectMarkers(page, expected)

    const closed = app.waitForEvent('close')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    await closed
    const next = await launch(dataDir)
    try {
      const reopened = await next.firstWindow()
      await expectMarkers(reopened, expected)
      const { menu, choice, open, expand } = bulletMenu(reopened)
      await editor(reopened).getByText('Item 1', { exact: true }).click()
      await open()
      await expand()
      await expect(menu.locator('.bullet-model')).toHaveCount(5)
      await expect(choice('Meu modelo')).toBeHidden()
      await expect(choice(model.name)).toHaveAttribute('aria-pressed', 'true')
      await reopened.keyboard.press('Escape')
      await expect(menu).toBeHidden()
      const saved = await openPreferences(reopened)
      await expect(saved.model).toHaveValue(model.id)
      await saved.model.selectOption('standard')
      await expect(saved.bullet(11)).toHaveValue('hollow-triangle-up')
      await expect(saved.numbering).toHaveValue('legal')
      await saved.save.click()
      await expectMarkers(reopened, defaults)
      expect(await reopened.evaluate(async id => (await window.desktop.readPage(id)).revision, id)).toBe(revision)
    } finally {
      await next.close()
    }
  })
}
