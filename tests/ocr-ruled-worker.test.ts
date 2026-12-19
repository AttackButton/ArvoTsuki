// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { TesseractEngine } from '../electron/ocr-engine'
import { fieldNotes, fieldPage, journal, notebook, numbered } from './synthetic/ocr-unit/pages'
import { originalLines } from '../src/shared/ocr-line-breaks'
import { buildOcr } from '../scripts/build-ocr.mjs'

let root: string
let engine: TesseractEngine
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'arvotsuki-ruled-'))
  await buildOcr(root)
  engine = new TesseractEngine(root, root)
})
afterAll(async () => {
  engine?.close()
  await rm(root, { recursive: true, force: true })
})

function read(bytes: Buffer) {
  return engine.recognize(bytes, ['por', 'eng'], new AbortController().signal, 'image')
}

it('lê as pautas sem repetir palavras e mapeia cada linha ao WebP original', async () => {
  const result = await read(fieldPage())
  expect(result.text).toBe(fieldNotes.join('\n').replace(/(?<!\n)\n(?!\n)/g, ' '))
  expect(originalLines(result).text).toBe(fieldNotes.join('\n'))
  expect(result.words.map(w => result.text.slice(w.from, w.to))).toEqual(result.text.split(/\s+/))
  for (const word of result.words) {
    expect(word.x).toBeGreaterThan(.08)
    expect(word.y).toBeGreaterThan(0)
    expect(word.x + word.width).toBeLessThan(1)
    expect(word.y + word.height).toBeLessThan(1)
  }
  expect(result.byRow).toBeUndefined()
}, 30000)

it.each([16, 22, 32])('preserva acentos e a margem lateral com texto de %i pixels', async size => {
  const { text } = await read(journal(size))
  expect(text).toBe('A oficina fica à direita da ponte. A próxima sessão começa às oito.\n\n' +
    'À tarde temos música ao vivo. Uma canção encerra o encontro.')
}, 20000)

it('preserva a numeração da lista e não intercala as duas colunas da folha pautada', async () => {
  const list = await read(numbered())
  expect(list.text.split('\n')).toEqual([
    '1. Separar as peças de metal', '2. Medir a largura da roda',
    '3. Ajustar os dentes da engrenagem', '4. Conferir o movimento do eixo',
  ])
  const columns = await read(notebook())
  expect(columns.text.split('\n\n')).toEqual([
    'Grupo laranja', 'Ponte suspensa', 'Aves aquáticas', 'Clima da serra',
    'Grupo verde', 'Mundo marinho', 'Flores do cerrado', 'Pintura com argila',
  ])
}, 30000)
