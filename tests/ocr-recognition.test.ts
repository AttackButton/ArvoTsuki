// @vitest-environment node
import type { Line, Page } from 'tesseract.js'
import { expect, it } from 'vitest'
import { readImageLayout } from '../electron/ocr-recognition'
import { suspectedNoise } from '../electron/ocr-noise'
import { detectRegions, prepareRegion, type Checkbox } from '../electron/ocr-regions'

function page(text: string, confidence = 90, x = 12, y = 12): Page {
  const bbox = { x0: x, y0: y, x1: x + 20, y1: y + 12 }
  const word = { text, confidence, bbox }
  const line = { ...word, words: [word] }
  const blocks = text ? [{ paragraphs: [{ ...word, lines: [line] }] }] : []
  return { text, confidence, blocks } as Page
}

function labels(count: number) {
  const width = count * 120, height = 50
  const data = new Uint8Array(width * height).fill(255)
  for (let i = 0; i < count; i++) {
    for (let y = 12; y < 24; y++) {
      for (let j = 0; j < 5; j++) {
        const k = y * width + i * 120 + 12 + j * 6
        data.fill(0, k, k + 3)
      }
    }
  }
  return { width, height, data }
}

it('conserva itens no mesmo parágrafo OCR e mantém uma caixa mal lida disponível para revisão', async () => {
  const src = labels(2)
  const whole = page('Itens')
  const entries = ['Itens', '[ ] Estudar', '[x] Ler', '[ 1 Revisar', 'b) Exercício', '3º Outro', '• Mais detalhes',
    'na página seguinte.']
  whole.blocks![0].paragraphs[0].lines = entries.map((text, i) =>
    page(text, 90, 12, 5 + i * 16).blocks![0].paragraphs[0].lines[0])
  const result = await readImageLayout(src.data, src, undefined, async () => whole)
  expect(result).toMatchObject({ text: entries.slice(0, -1).join('\n') + ' na página seguinte.' })
})

// Construct glyphs without relying on available system fonts. Two aligned
// boxes accompany words of the same height on the first and second lines.
function checklist(kinds: string[], reversed = false) {
  const width = 280, height = 148, white = reversed ? 0 : 255, ink = 255 - white
  const data = new Uint8Array(width * height).fill(white)
  function fill(x: number, y: number, w: number, h: number, color = ink) {
    for (let i = y; i < y + h; i++) data.fill(color, i * width + x, i * width + x + w)
  }
  kinds.forEach((kind, index) => {
    const x = 32, y = 20 + index * 40
    if (kind === 'O') {
      fill(x, y + 5, 20, 10)
      fill(x + 2, y + 2, 16, 16)
      fill(x + 5, y, 10, 20)
      fill(x + 3, y + 5, 14, 10, white)
      fill(x + 5, y + 3, 10, 14, white)
    } else if (kind !== 'none') {
      fill(x, y, 20, 20)
      if (kind !== 'solid') fill(x + 2, y + 2, 16, 16, white)
      if (kind === 'checked') {
        for (let j = 0; j < 5; j++) fill(x + 4 + j, y + 9 + j, 2, 2)
        for (let j = 0; j < 9; j++) fill(x + 8 + j, y + 13 - j, 2, 2)
      }
      if (kind === 'plus') {
        fill(x + 5, y + 9, 10, 2)
        fill(x + 9, y + 5, 2, 10)
      }
    }
    for (let j = 0; j < 12; j++) fill(68 + j * 7, y, 3, 20)
  })
  return { width, height, data }
}

it('recupera caixas omitidas ou lidas como O, sem remover o artigo real após uma caixa', async () => {
  for (const reversed of [false, true]) {
    const src = checklist(['empty', 'checked'], reversed)
    const crop = prepareRegion(src, detectRegions(src)[0])
    const result = await readImageLayout(src.data, src, src, async (_, mode) => {
      const x = mode === '6' ? crop.left : 0, y = mode === '6' ? crop.top : 0
      const word = (text: string, left: number, top: number, w: number) =>
        ({ text, confidence: 94, bbox: { x0: left - x, x1: left - x + w, y0: top - y, y1: top - y + 20 } })
      const whole = page('O Ler', 90, 32 - x, 20 - y)
      whole.blocks![0].paragraphs[0].lines = [
        { ...word('O Ler', 32, 20, 116), words: [word('O', 32, 20, 20), word('Ler', 68, 20, 80)] },
        { ...word('O livro', 68, 60, 80), words: [word('O', 68, 60, 20), word('livro', 96, 60, 52)] },
      ] as Line[]
      return whole
    })
    if (result === 'too-long') throw Error('Unexpected size')
    expect(result.text).toBe('☐ Ler\n☑ O livro')
    expect(result.words.map(w => result.text.slice(w.from, w.to))).toEqual(['☐', 'Ler', '☑', 'O', 'livro'])
    expect(result.words[2]).toMatchObject({ from: 6, to: 7, x: 32 / src.width, y: 60 / src.height, confidence: 0 })
  }
})

it('não deduz tarefas de letras O, ícones com sinal de mais, quadrados sólidos ou um único quadrado', () => {
  for (const kinds of [['O', 'O'], ['plus', 'plus'], ['solid', 'solid'], ['empty', 'none']]) {
    const boxes: Checkbox[] = []
    expect(detectRegions(checklist(kinds), boxes)).not.toHaveLength(0)
    expect(boxes).toEqual([])
  }
})

it('repete só o recorte fraco, conservando posições no texto final e na imagem', async () => {
  const src = labels(2)
  const calls: string[] = []
  const pages = [page('Abrir'), page('Sair', 29), page('Salvar', 95)]
  const result = await readImageLayout(src.data, src, src, async (_, mode) => {
    calls.push(mode)
    return pages.shift()!
  })
  expect(calls).toEqual(['7', '7', '7'])
  expect(result).toMatchObject({
    text: 'Abrir\n\nSalvar',
    words: [{ from: 0, to: 5 }, { from: 7, to: 13, confidence: .95 }],
  })
  if (result !== 'too-long') expect(result.words[1].x).toBeGreaterThan(.5)
})

it('compõe as duas ordens com uma única leitura, conservando caixas e intervalos UTF-16', async () => {
  const src = labels(2)
  const whole = page('📝')
  whole.blocks!.push(...page('B', 90, 145).blocks!, ...page('C', 90, 12, 36).blocks!, ...page('D', 90, 145, 36).blocks!)
  let calls = 0
  const result = await readImageLayout(src.data, src, undefined, async () => {
    calls++
    return whole
  })
  expect(calls).toBe(1)
  expect(result).toMatchObject({
    text: '📝\n\nC\n\nB\n\nD',
    byRow: { text: '📝\n\nB\n\nC\n\nD' },
  })
  if (result === 'too-long') throw Error('Unexpected size')
  const rows = result.byRow!
  expect(rows.words).toEqual([
    result.words[0], { ...result.words[2], from: 4, to: 5 }, { ...result.words[1], from: 7, to: 8 }, result.words[3],
  ])
})

it('omite a alternativa se a mudança na ordem das caixas repete o mesmo texto', async () => {
  const src = labels(2)
  const whole = page('A')
  whole.blocks!.push(...page('B', 90, 145).blocks!, ...page('B', 90, 12, 36).blocks!)
  const result = await readImageLayout(src.data, src, undefined, async () => whole)
  expect(result).toMatchObject({ text: 'A\n\nB\n\nB' })
  expect(result).not.toHaveProperty('byRow')
})

it('limita as novas tentativas e completa regiões vazias sem duplicar o primeiro rótulo', async () => {
  const src = labels(10)
  let crops = 0
  const result = await readImageLayout(src.data, src, src, async (_, mode) => {
    if (mode === '11') {
      const first = page('Abrir')
      first.blocks!.push(...page('Cancelar', 90, 132).blocks!)
      return first
    }
    return ++crops === 1 ? page('Abrir') : page('', 0)
  })
  expect(crops).toBe(10 + 6)
  expect(result).toMatchObject({ text: 'Abrir\n\nCancelar' })
})

it('usa a página inteira quando o raster não está disponível e tenta texto esparso se vier vazia', async () => {
  const calls: string[] = []
  const result = await readImageLayout(new Uint8Array(), { width: 240, height: 60 }, undefined, async (_, mode) => {
    calls.push(mode)
    return mode === '3' ? page('') : page('Confirmar')
  })
  expect(calls).toEqual(['3', '11'])
  expect(result).toMatchObject({ text: 'Confirmar' })
})

const anchors = 'Guia escolar\n\nLinguagem e comunicação'
function illustration(label: string, confidence = .6) {
  const data = Uint8Array.from({ length: 200 * 100 }, (_, i) => i % 2 ? 0 : 255)
  const word = { from: 0, to: label.length, x: .1, y: .7, width: .09, height: .1, confidence }
  const text = label + '\n\n' + anchors
  return { raster: { width: 200, height: 100, data }, result: { text, words: [word] }, word }
}

it('só solicita confirmação para um fragmento isolado sobre fundo irregular', async () => {
  let calls = 0
  const check = async () => { calls++; return page(anchors) }
  for (const label of ['3', 'a)', '☑', '話', 'IA1', 'MEC.', 'Com']) {
    const { raster, result } = illustration(label, label === 'Com' ? .75 : .6)
    expect(await suspectedNoise(result, raster, check)).toEqual([])
  }
  const { raster, result, word } = illustration('OK')
  const byRow = { ...result, text: result.text.replace('\n\n', ' ') }
  expect(await suspectedNoise({ ...result, byRow }, raster, check)).toEqual([])
  const row = { ...result, words: [word, { ...word, x: .5, from: 4, to: 8 }] }
  expect(await suspectedNoise(row, raster, check)).toEqual([])
  raster.data.fill(255)
  expect(await suspectedNoise(result, raster, check)).toEqual([])
  expect(calls).toBe(0)
})

it('uma falha, leitura parcial ou confirmação do rótulo pela posição preserva o texto', async () => {
  const { raster, result, word } = illustration('ix')
  const check = (value: Page) => suspectedNoise(result, raster, async () => value)
  expect(await check(page(anchors))).toEqual([word])
  expect(await check(page(anchors, 42))).toEqual([])
  expect(await check(page('Guia escolar'))).toEqual([])
  expect(await check(page(anchors + '\nIX'))).toEqual([])
  expect(await check(page(anchors, 90, 20, 70))).toEqual([])
  expect(await suspectedNoise(result, raster, async () => { throw Error('OCR') })).toEqual([])
})
