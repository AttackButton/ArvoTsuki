import type { Locator, Page } from '@playwright/test'
import type { OcrResult, OcrTranscript, OcrWord } from '../../src/shared/ocr'
import { expect } from './electronFixture'

export type Line = {
  text: string
  x?: number
  y: number
  size?: number
  wrap?: boolean
  uncertain?: boolean
  noise?: boolean
}

export const market = [
  { text: 'Feira da Vila', y: 75, size: 52 },
  { text: 'Horta do lago', y: 190 },
  { text: 'Banca de flores', y: 295 },
  { text: 'Tenda do sol', x: 540, y: 75, size: 52 },
  { text: 'Cesto azul', x: 540, y: 190 },
  { text: 'Cesto verde', x: 540, y: 295 },
]

export const editor = (page: Page) => page.getByRole('textbox', { name: 'Conteúdo da nota' })
export const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true })

// Render from scratch inside Electron. The program's bundled OCR engine reads
// this bitmap unless the test specifically requests a saved review.
export async function drawSign(page: Page, lines: Line[]) {
  return page.evaluate(lines => {
    const canvas = new OffscreenCanvas(1000, 400)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#171717'
    for (const { text, x = 45, y, size = 28 } of lines) {
      ctx.font = size + 'px sans-serif'
      ctx.fillText(text, x, y)
    }
    return canvas.convertToBlob().then(async blob => new Uint8Array(await blob.arrayBuffer()))
  }, lines)
}

// Control word confidence, grouping and noise in tests of the review tools.
// Deriving the coordinates from the same lines keeps crops on the right sign.
function reviewSource(lines: Line[]): OcrResult {
  function transcript(blocks: Line[]): OcrTranscript {
    let text = ''
    const words: OcrWord[] = []
    for (const line of blocks) {
      if (text) text += line.wrap ? ' ' : '\n\n'
      const from = text.length
      text += line.text
      const size = line.size ?? 28
      words.push({
        from, to: text.length, x: (line.x ?? 45) / 1000, y: (line.y - size) / 400,
        width: Math.min(0.45, line.text.length * size / 1800), height: size / 400,
        confidence: line.uncertain ? .38 : .97, breakBefore: line.wrap ? '\n' : undefined,
      })
    }
    return { text, words }
  }
  const blocks = lines.filter(line => !line.noise)
  const result: OcrResult = transcript(blocks)
  const rows = transcript([...blocks].sort((a, b) => a.y - b.y || (a.x ?? 45) - (b.x ?? 45)))
  if (result.text !== rows.text) result.byRow = rows
  if (lines.some(line => line.noise)) {
    const raw = transcript(lines)
    result.unfiltered = raw
    result.noise = lines.flatMap(({ text, noise }, i) => noise ? [{ ...raw.words[i], text }] : [])
  }
  return result
}

export async function attachSign(page: Page, lines: Line[], mode: 'scan' | 'review' | 'once' | 'auto' = 'scan') {
  const bytes = await drawSign(page, lines)
  const revision = mode === 'review' ? reviewSource(lines) : undefined
  const state = await page.evaluate(async ({ bytes, mode, revision }) => {
    const api = window.desktop
    const id = (await api.preferences()).lastPageId!
    await api.setPreferences({ enableImageOCR: mode !== 'once', autoImageOCR: mode === 'auto' })
    const { src } = await api.importImage({ kind: 'bytes', bytes })
    await api.savePage(id, '![Placa](' + src + ')\n', (await api.readPage(id)).revision)
    if (revision) {
      const { hash } = await api.imageOcrReview(src)
      await api.imageOcrReview(src, { hash, type: 'save', revision: { source: revision, regions: [], restored: [] } })
    }
    return { src, id, before: await api.readPage(id) }
  }, { bytes, mode, revision })
  await page.reload()

  const image = editor(page).getByRole('img', { name: 'Placa' })
  const dialog = page.getByRole('dialog', { name: 'Extrair texto da imagem' })
  const press = (name: string) => button(dialog, name).click()
  const check = (name: string) => dialog.getByRole('checkbox', { name, exact: true })
  const preview = dialog.getByRole('region', { name: 'Prévia', exact: true })
  async function open() {
    await image.click({ button: 'right' })
    await button(page, 'Extrair texto da imagem…').click()
    if (mode === 'once') await press('Extrair texto')
    await expect(button(dialog, 'Salvar revisão')).toBeVisible({ timeout: 20000 })
  }
  async function save() {
    await press('Salvar revisão')
    await expect(dialog.getByText('Revisão salva nesta biblioteca.')).toBeVisible()
  }
  const read = () => page.evaluate(id => window.desktop.readPage(id), state.id)
  const reviews = () => page.evaluate(src => window.desktop.imageOcrReview(src), state.src)
  const cached = () => page.evaluate(src => window.desktop.inspectImageOcr(src), state.src)
  return { ...state, read, reviews, cached, image, dialog, press, check, preview, open, save }
}

export async function editPreview(region: Locator, value: string) {
  await region.press('F2')
  const input = region.page().locator('.image-text-output textarea')
  await input.fill(value)
  await input.press('Escape')
  await expect(region).toBeVisible()
}
