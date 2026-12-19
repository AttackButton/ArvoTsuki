// @vitest-environment node
import { raster } from './synthetic/images'
import { mediaPath } from './synthetic/paths'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { importLocalFiles } from '../electron/project-file'
import { MediaCache } from '../electron/av-cache'
import { importAttachment } from '../electron/document-file'
import { Library } from '../electron/storage'

const pdf = Buffer.from('%PDF-1.7\nconteúdo de exemplo\n%%EOF')
const gif = raster('gif')
let root: string
let assets: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-reuse-'))
  assets = join(root, 'assets')
  await mkdir(assets)
})
afterEach(() => rm(root, { recursive: true, force: true }))

it.each(['PDF', 'MP3', 'MP4'])('reutiliza os mesmos bytes de %s sob nomes diferentes sem depender da origem', async format => {
  const ext = format.toLowerCase()
  const bytes = ext === 'pdf' ? pdf : await readFile(mediaPath(ext === 'mp3' ? 'playback/audio.mp3' : 'playback/video.mp4'))
  const input = join(root, 'Aula.' + ext)
  await writeFile(input, bytes)
  const first = await importAttachment(root, input)
  const next = join(root, 'Revisão.' + format)
  await rename(input, next)
  const second = await importAttachment(root, next)
  expect(second).toEqual({ name: basename(next), src: first.src })
  expect((await importAttachment(root, { name: basename(input), bytes })).src).toBe(first.src)
  expect(await readdir(assets)).toEqual([basename(first.src)])
  const modified = Buffer.from(bytes)
  modified[modified.length - 1] ^= 1
  await writeFile(next, modified)
  const third = await importAttachment(root, next)
  expect(third.src).not.toBe(first.src)
  await unlink(next)
  expect(await readFile(join(assets, basename(first.src)))).toEqual(bytes)
  expect(await readFile(join(assets, basename(third.src)))).toEqual(modified)
})

it('indexa anexos antigos, preserva referências existentes e rejeita um candidato substituído externamente', async () => {
  const name = randomUUID() + '.pdf'
  const file = join(assets, name)
  await writeFile(file, pdf)
  const input = { name: 'Livro.pdf', bytes: pdf }
  expect((await importAttachment(root, input)).src).toBe('../assets/' + name)
  const other = Buffer.from(pdf.toString().replace('1.7', '1.6'))
  const path = join(root, 'outra-versão.pdf')
  await writeFile(path, other)
  await rename(path, file)
  const restored = await importAttachment(root, input)
  expect(restored.src).not.toBe('../assets/' + name)
  expect(await readFile(file)).toEqual(other)
  expect(await readFile(join(assets, basename(restored.src)))).toEqual(pdf)
  await unlink(join(assets, basename(restored.src)))
  const replacement = await importAttachment(root, input)
  expect(await readFile(join(assets, basename(replacement.src)))).toEqual(pdf)
})

it.skipIf(process.platform === 'win32')('não reutiliza links simbólicos para arquivos externos', async () => {
  const source = join(root, 'manual.pdf')
  await writeFile(source, pdf)
  await symlink(source, join(assets, randomUUID() + '.pdf'))
  const attached = await importAttachment(root, source)
  await unlink(source)
  expect(await readFile(join(assets, basename(attached.src)))).toEqual(pdf)
})

it('publica uma única cópia em importações concorrentes de disco, memória e download', async () => {
  const source = join(root, 'manual.pdf')
  await writeFile(source, pdf)
  const cache = new MediaCache(root, async () => new Response(new Uint8Array(pdf)))
  const results = await Promise.all([
    importAttachment(root, source),
    importAttachment(root, source),
    importAttachment(root, { name: 'Cópia.pdf', bytes: pdf }),
    cache.start('https://example.org/Manual.pdf', randomUUID()),
    cache.start('https://example.org/Livro.pdf', randomUUID()),
  ])
  expect(new Set(results.map(item => item.src)).size).toBe(1)
  await cache.cancelAll()
  expect(await readdir(assets)).toEqual([basename(results[0].src)])
})

it('só remove a cópia pendente quando todos os downloads dela são cancelados', async () => {
  const cache = new MediaCache(root, async () => new Response(new Uint8Array(gif)))
  const url = 'https://example.org/a.gif'
  const first = randomUUID()
  const pending = await cache.start(url, first)
  expect((await cache.start(url, randomUUID())).src).toBe(pending.src)
  await cache.cancel(first)
  expect(await readdir(assets)).toEqual([basename(pending.src)])
  await cache.cancelAll()
  expect(await readdir(assets)).toEqual([])

  const waiting = await cache.start(url, randomUUID())
  const library = await Library.open(root)
  try {
    expect((await library.importImage({ kind: 'bytes', bytes: gif })).src).toBe(waiting.src)
    await cache.cancelAll()
    expect(await readdir(assets)).toEqual([basename(waiting.src)])
  } finally { await library.close() }
})

it('ao falhar um lote com repetições, conserva somente os arquivos já aceitos', async () => {
  const book = join(root, 'Manual.pdf')
  const image = join(root, 'Papel.gif')
  const invalid = join(root, 'Falso.pdf')
  await Promise.all([writeFile(book, pdf), writeFile(image, gif), writeFile(invalid, 'inválido')])
  const library = await Library.open(root)
  try {
    const saved = await importAttachment(root, book)
    await expect(importLocalFiles(library, [image, book, book, image, invalid], async () => null,
      undefined, new Set(['pdf', 'gif']))).rejects.toThrow('PDF')
    expect(await readdir(assets)).toEqual([basename(saved.src)])
  } finally { await library.close() }
})

it('reconhece extensões equivalentes sem confundir visualizações de texto e Markdown', async () => {
  const bytes = Buffer.from('# Teste')
  const add = (ext: string) => importAttachment(root, { name: 'Exemplo.' + ext, bytes })
  const first = await add('markdown')
  expect((await add('md')).src).toBe(first.src)
  expect((await add('txt')).src).not.toBe(first.src)
})
