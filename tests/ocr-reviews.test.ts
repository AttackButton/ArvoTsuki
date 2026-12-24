// @vitest-environment node
import { raster } from './synthetic/images'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TesseractEngine } from '../electron/ocr-engine'
import { Library } from '../electron/storage'
import type { OcrRegion } from '../src/shared/ocr'
import type { OcrRevision, ReviewCommand } from '../src/shared/ocr-review'

const png = raster('png')
const regions: OcrRegion[] = [
  { kind: 'include', x: 0, y: 0.1, width: 1, height: 0.9 },
  { kind: 'exclude', x: 0.8, y: 0.2, width: 0.1, height: 0.2 },
]
const revision: OcrRevision = {
  source: {
    text: '1A', words: [{ from: 0, to: 2, x: 0, y: 0.2, width: 0.3, height: 0.1, confidence: 0.9 }],
    noise: [{ text: 'E', x: 0.4, y: 0.2, width: 0.1, height: 0.1, confidence: 0.4 }],
    unfiltered: { text: '1A\n\nE', words: [], byRow: { text: '1A E', words: [] } },
  },
  regions, restored: [0], columns: 'IA\n\nE', rows: 'IA E',
  cells: [{ row: 0, index: 0, text: 'IA' }, { row: 0, index: 1, text: '', keepBlank: true }],
}
let root: string
let lib: Library
let src: string
let hash: string

async function attach(bytes: Buffer) {
  const name = randomUUID() + '.png'
  await writeFile(join(root, 'assets', name), bytes)
  return '../assets/' + name
}

async function reopen(cacheRoot?: string) {
  await lib.close()
  lib = await Library.open(root, undefined, { cacheRoot })
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'arvo-ocr-reviews-'))
  lib = await Library.open(root)
  src = await attach(png)
  hash = (await lib.imageOcrReview(src)).hash
})
afterEach(async () => {
  vi.restoreAllMocks()
  await lib.close()
  await rm(root, { recursive: true, force: true })
})

it('reabre a revisão completa e consulta uma versão antiga sem trocar a mais recente', async () => {
  const first = await lib.imageOcrReview(src, { hash, type: 'save', revision })
  const updated = { ...revision, rows: 'Inteligência artificial' }
  const second = await lib.imageOcrReview(src, { hash, type: 'save', revision: updated })
  await reopen()
  expect((await lib.imageOcrReview(src)).current).toEqual(updated)
  const earlier = await lib.imageOcrReview(src, { hash, type: 'open', id: first.versions[0].id })
  expect(earlier.current).toEqual(revision)
  expect(earlier.versions).toEqual([second.versions[0], ...first.versions])
  expect((await lib.imageOcrReview(src)).current).toEqual(updated)
  await lib.imageOcrReview(src, { hash, type: 'delete', id: second.versions[0].id })
  await reopen()
  expect(await lib.imageOcrReview(src)).toMatchObject({ versions: first.versions, current: revision })
})

it('retém as cinco revisões mais novas de cada imagem, mesmo com o mesmo horário', async () => {
  const other = await attach(Buffer.concat([png, Buffer.of(1)]))
  const otherHash = (await lib.imageOcrReview(other)).hash
  await lib.imageOcrReview(other, { hash: otherHash, type: 'save', revision })
  vi.spyOn(Date, 'now').mockReturnValue(Date.now())
  const ids: number[] = []
  for (let i = 0; i < 6; i++) {
    const saved = await lib.imageOcrReview(src, { hash, type: 'save', revision: { ...revision, rows: String(i) } })
    ids.push(saved.versions[0].id)
  }
  const state = await lib.imageOcrReview(src)
  expect(state.versions.map(v => v.id)).toEqual(ids.slice(1).reverse())
  expect(state.current?.rows).toBe('5')
  await expect(lib.imageOcrReview(src, { hash, type: 'open', id: ids[0] })).rejects.toThrow()
  expect((await lib.imageOcrReview(other)).current).toEqual(revision)
})

it('compartilha o histórico por conteúdo e rejeita uma edição enviada após a troca da imagem', async () => {
  const copy = await attach(png)
  const saved = await lib.imageOcrReview(src, { hash, type: 'save', revision })
  const id = saved.versions[0].id
  expect(await lib.imageOcrReview(copy)).toMatchObject({ hash, current: revision })
  await writeFile(join(root, 'pages', src), Buffer.concat([png, Buffer.of(1)]))
  const changed = await lib.imageOcrReview(src)
  expect(changed.hash).not.toBe(hash)
  expect(changed.versions).toEqual([])
  await expect(lib.imageOcrReview(src, { hash, type: 'save', revision })).rejects.toThrow()
  for (const type of ['open', 'delete'] as const) {
    await expect(lib.imageOcrReview(src, { hash: changed.hash, type, id })).rejects.toThrow()
  }
  expect((await lib.imageOcrReview(copy)).current).toEqual(revision)
})

it('limpa o OCR automático da imagem ou da biblioteca sem remover a revisão manual', async () => {
  vi.spyOn(TesseractEngine.prototype, 'recognize').mockResolvedValue(revision.source)
  await lib.setPreferences({ enableImageOCR: true })
  await lib.imageOcrReview(src, { hash, type: 'save', revision })
  for (const clear of [() => lib.clearOcrSources([src], []), () => lib.clearOcrCache()]) {
    await lib.reviewImageText(src, new AbortController().signal)
    expect(await lib.inspectImageOcr(src)).toBe(true)
    await clear()
    expect(await lib.inspectImageOcr(src)).toBe(false)
    expect((await lib.imageOcrReview(src)).current).toEqual(revision)
  }
  await reopen()
  expect((await lib.imageOcrReview(src)).current).toEqual(revision)
})

it('isola a leitura automática na pasta de cache escolhida e mantém a revisão na biblioteca', async () => {
  const cacheRoot = join(root, 'cache', 'original')
  const recognize = vi.spyOn(TesseractEngine.prototype, 'recognize').mockResolvedValue(revision.source)
  await lib.setPreferences({ enableImageOCR: true })
  await lib.imageOcrReview(src, { hash, type: 'save', revision })
  await lib.readImageText(src)
  await reopen(cacheRoot)
  expect(await lib.inspectImageOcr(src)).toBe(false)
  expect(await readdir(root)).not.toContain('cache')
  await lib.readImageText(src)
  expect(await readdir(join(cacheRoot, 'ocr-cache'))).toContain('text.sqlite')
  await reopen(cacheRoot)
  expect(await lib.inspectImageOcr(src)).toBe(true)
  await lib.clearOcrCache()
  expect(await lib.inspectImageOcr(src)).toBe(false)
  expect((await lib.imageOcrReview(src)).current).toEqual(revision)
  await reopen()
  expect(await lib.inspectImageOcr(src)).toBe(true)
  expect(recognize).toHaveBeenCalledTimes(2)
})

it('usa a memória se a pasta de cache estiver indisponível, sem gravar o cache na biblioteca', async () => {
  const cacheRoot = join(root, 'indisponivel')
  await writeFile(cacheRoot, 'arquivo')
  await reopen(cacheRoot)
  const recognize = vi.spyOn(TesseractEngine.prototype, 'recognize').mockResolvedValue(revision.source)
  await lib.setPreferences({ enableImageOCR: true })
  await lib.readImageText(src)
  await lib.readImageText(src)
  expect(recognize).toHaveBeenCalledTimes(1)
  expect(await readdir(root)).not.toContain('ocr-cache')
})

it('compartilha correções e modelos entre imagens da biblioteca e persiste alterações e exclusões', async () => {
  const other = await attach(Buffer.concat([png, Buffer.of(1)]))
  const otherHash = (await lib.imageOcrReview(other)).hash
  const name = 'Apostila'
  await lib.imageOcrReview(src, { hash, type: 'template', name, regions })
  await lib.imageOcrReview(src, { hash, type: 'correction', from: '1A', to: 'Ia' })
  await lib.imageOcrReview(src, { hash, type: 'correction', from: '1A', to: 'IA' })
  await reopen()
  expect(await lib.imageOcrReview(other)).toMatchObject({
    templates: [{ name, regions }], corrections: [{ from: '1A', to: 'IA' }], versions: [],
  })
  await lib.imageOcrReview(other, { hash: otherHash, type: 'template', name, regions: null })
  await lib.imageOcrReview(other, { hash: otherHash, type: 'correction', from: '1A', to: null })
  await reopen()
  expect(await lib.imageOcrReview(src)).toMatchObject({ templates: [], corrections: [] })
})

it('recusa entradas inválidas e revisões maiores que 4 MB sem alterar dados já salvos', async () => {
  await lib.imageOcrReview(src, { hash, type: 'save', revision })
  const before = await lib.imageOcrReview(src)
  const invalid: ReviewCommand[] = [
    { type: 'open', id: 1.5 },
    { type: 'save', revision: { ...revision, restored: [1] } },
    { type: 'save', revision: { ...revision, restored: [0, 0] } },
    { type: 'save', revision: { ...revision, cells: [{ row: 0, index: 8, text: 'IA' }] } },
    { type: 'save', revision: { ...revision, source: { ...revision.source, unfiltered: undefined } } },
    { type: 'template', name: 'Vazio', regions: [] },
    { type: 'template', name: 'Área inválida', regions: [{ ...regions[0], width: 2 }] },
    { type: 'correction', from: 'IA', to: 'IA' },
    { type: 'correction', from: '1A', to: 'I\nA' },
  ]
  for (const command of invalid) {
    await expect(lib.imageOcrReview(src, { hash, ...command })).rejects.toThrow()
  }
  const large = { ...revision, columns: 'á'.repeat(2 * 1024 * 1024) }
  await expect(lib.imageOcrReview(src, { hash, type: 'save', revision: large })).rejects.toThrow('4 MB')
  expect(await lib.imageOcrReview(src)).toEqual(before)
})
