// @vitest-environment node
import { mkdtemp, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { TesseractEngine } from '../electron/ocr-engine'
import { buildOcr } from '../scripts/build-ocr.mjs'
import { flyer, kiosk, sign } from './synthetic/ocr-unit/pages'

const png = sign()
let dir: string
let engine: TesseractEngine
const signal = new AbortController().signal

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'folio-ocr-engine-'))
  await buildOcr(dir)
})
beforeEach(() => { engine = new TesseractEngine(dir, dir) })
afterEach(() => engine.close())
afterAll(async () => { await rm(dir, { recursive: true, force: true }) })

it('reconhece offline com os dois modelos incluídos, preserva posições e reutiliza o worker para o PDF', async () => {
  const languages = ['por', 'eng']
  const result = await engine.recognize(png, languages, signal, 'image')
  expect(result.text).toBe('NOVA LUA')
  expect(result.byRow).toBeUndefined()
  expect(result.words.map(w => result.text.slice(w.from, w.to))).toEqual(['NOVA', 'LUA'])
  for (const w of result.words) {
    expect(w.width).toBeGreaterThan(0)
    expect(w.height).toBeGreaterThan(0)
    expect(w.x + w.width).toBeLessThanOrEqual(1)
    expect(w.y + w.height).toBeLessThanOrEqual(1)
    expect(w.confidence).toBeGreaterThan(0)
    expect(w.confidence).toBeLessThanOrEqual(1)
  }
  const por = join(dir, 'por.traineddata.gz')
  await rename(por, por + '.moved')
  try {
    const pdf = await engine.recognize(png, languages, signal, 'page')
    expect(pdf.text).toBe(result.text)
    expect(pdf.byRow).toBeUndefined()
    await expect(engine.recognize(png, ['por'], signal, 'page')).rejects.toHaveProperty('name', 'OCRUnavailableError')
  } finally { await rename(por + '.moved', por) }
})

it('lê a união de áreas, dá prioridade às exclusões e mantém as caixas sobre a imagem original', async () => {
  const left = { x: 0, y: 0, width: .5, height: 1 }
  const right = { x: .5, y: 0, width: .5, height: 1 }
  const includeLeft = { ...left, kind: 'include' } as const
  const includeRight = { ...right, kind: 'include' } as const
  const languages = ['por', 'eng']
  const both = await engine.recognize(png, languages, signal, 'image', [includeLeft, includeRight])
  expect(both.text).toBe('NOVA LUA')
  const last = await engine.recognize(png, languages, signal, 'image', [
    { ...left, kind: 'exclude' }, includeLeft, includeRight,
  ])
  expect(last.text).toBe('LUA')
  expect(last.words[0].x).toBeCloseTo(both.words[1].x)
  const first = await engine.recognize(png, languages, signal, 'image', [{ ...right, kind: 'exclude' }])
  expect(first.text).toBe('NOVA')
  expect(first.words[0].width).toBeCloseTo(both.words[0].width)
  const empty = await engine.recognize(png, languages, signal, 'image', [includeRight, { ...right, kind: 'exclude' }])
  expect(empty.text).toBe('')
  expect((await engine.recognize(png, languages, signal, 'image')).text).toBe(both.text)
}, 15000)

it('cancela uma leitura, recria o worker e encerra a sessão ao fechar', async () => {
  await engine.recognize(png, ['eng'], signal, 'image')
  const abort = new AbortController()
  const reading = engine.recognize(png, ['eng'], abort.signal, 'image')
  setImmediate(() => abort.abort())
  await expect(reading).rejects.toHaveProperty('name', 'AbortError')
  expect((await engine.recognize(png, ['eng'], signal, 'page')).text).toBe('NOVA LUA')
  engine.close()
  await expect(engine.recognize(png, ['eng'], signal, 'page')).rejects.toHaveProperty('name', 'AbortError')
})

it('recupera uma falha da thread durante a inicialização, sem bloquear o próximo pedido', async () => {
  const file = join(dir, 'worker.cjs')
  await rename(file, file + '.moved')
  try {
    await expect(engine.recognize(png, ['eng'], signal, 'page')).rejects.toThrow('Tesseract')
  } finally { await rename(file + '.moved', file) }
  expect((await engine.recognize(png, ['eng'], signal, 'page')).text).toBe('NOVA LUA')
})

it('encerra o worker em caso de tempo esgotado e libera os modelos após um minuto ocioso', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(AbortSignal.abort())
  try {
    await expect(engine.recognize(png, ['eng'], signal, 'page')).rejects.toThrow('tempo de reconhecimento')
  } finally { timeout.mockRestore() }

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    expect((await engine.recognize(png, ['eng'], signal, 'page')).text).toBe('NOVA LUA')
    vi.advanceTimersByTime(60_000)
  } finally { vi.useRealTimers() }

  const eng = join(dir, 'eng.traineddata.gz')
  await rename(eng, eng + '.moved')
  try {
    await expect(engine.recognize(png, ['eng'], signal, 'page')).rejects.toHaveProperty('name', 'OCRUnavailableError')
  } finally { await rename(eng + '.moved', eng) }
})

it('lê um quiosque com menu, corpo menor e legenda lateral, mantendo as caixas no JPEG', async () => {
  const result = await engine.recognize(kiosk(), ['por', 'eng'], signal, 'image')
  const parts = result.text.split('\n\n')
  expect(parts).toEqual([
    'Agenda Eventos Mapas', 'Reservar', 'Museu do Vento', 'Oficina de pipas',
    'As salas abrem no começo da tarde. Cada visitante pode montar uma pipa e pintar o papel com tinta natural.',
    'Comprar ingresso', 'Jardim das nuvens',
  ])
  expect(result.byRow?.text.split('\n\n')).toEqual([...parts.slice(0, 4), parts[6], parts[4], parts[5]])
  for (const transcript of [result, result.byRow!]) {
    let last = 0
    for (const w of transcript.words) {
      expect(w.from).toBeGreaterThanOrEqual(last)
      expect(w.to).toBeLessThanOrEqual(transcript.text.length)
      expect(w.x + w.width).toBeLessThanOrEqual(1)
      expect(w.y + w.height).toBeLessThanOrEqual(1)
      last = w.to
    }
  }
  const box = (text: string) => result.words.find(w => result.text.slice(w.from, w.to) === text)!
  expect(box('Reservar').x).toBeGreaterThan(.8)
  expect(box('As').x * 880).toBeCloseTo(34, -1)
  expect(box('As').y * 460).toBeCloseTo(248, -1)
  expect(box('Jardim').x).toBeGreaterThan(.6)
  expect(box('Jardim').y).toBeLessThan(box('As').y)
  expect(box('Jardim').from).toBeGreaterThan(box('ingresso').to)
  const rows = result.byRow!
  const from = rows.text.indexOf('Jardim')
  const caption = rows.words.find(w => w.from === from)
  expect(caption).toEqual({ ...box('Jardim'), from, to: from + 'Jardim'.length })
  expect(from).toBeGreaterThan(box('pipas').to)
  expect(from).toBeLessThan(rows.text.indexOf('As salas'))
  expect(result.noise).toBeUndefined()
  expect(result.unfiltered).toBeUndefined()
}, 20000)

it('não intercala as texturas de duas ilustrações com os parágrafos da página', async () => {
  const result = await engine.recognize(flyer(), ['por', 'eng'], signal, 'image')
  expect(result.text.split('\n\n')).toEqual([
    'Construção de um moinho', 'Ligar o motor ao eixo central.', 'Usar uma base de madeira.',
  ])
  expect(result.byRow).toBeUndefined()
  expect(result.words.map(w => result.text.slice(w.from, w.to))).toEqual(result.text.split(/\s+/))
  expect(result.words.every(w => w.x + w.width < .66)).toBe(true)
}, 15000)
