// @vitest-environment node
import { raster } from './synthetic/images'
import { mediaPath } from './synthetic/paths'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { MediaCache } from '../electron/av-cache'
import { MAX_IMAGE_BYTES } from '../src/shared/api'

let root: string
let assets: string
const audio = mediaPath('playback/audio.mp3')
const png = raster('png')
const gif = raster('gif')

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-cache-test-'))
  assets = join(root, 'assets')
  await mkdir(assets)
})
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

it('grava todo o áudio redirecionado em um anexo, preservando bytes e nome', async () => {
  const bytes = await readFile(audio)
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://cdn.example/content' } }))
    .mockResolvedValueOnce(new Response(new ReadableStream({ start(stream) {
      stream.enqueue(bytes.subarray(0, 8))
      stream.enqueue(bytes.subarray(8))
      stream.close()
    } }), { headers: { 'content-type': 'audio/mpeg', 'content-length': String(bytes.length) } }))
  const cache = new MediaCache(root, fetcher)
  const id = randomUUID()
  const media = await cache.start('https://example.org/Li%C3%A7%C3%A3o%201.mp3?key=test', id)
  await cache.finish(id)
  expect(media.name).toBe('Lição 1.mp3')
  expect(media.src).toMatch(/^\.\.\/assets\/[a-f\d-]{36}\.mp3$/)
  expect(await readFile(join(assets, media.src.split('/').at(-1)!))).toEqual(bytes)
  expect(fetcher.mock.calls[1]).toEqual(['https://cdn.example/content', expect.objectContaining({
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'manual',
  })])
})

it('escolhe a extensão pelo conteúdo da imagem e preserva o original servido pelo Tumblr', async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(new Uint8Array(gif), { headers: { 'content-type': 'application/octet-stream' } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(png), { headers: { 'content-type': 'image/jpeg' } }))
  const cache = new MediaCache(root, fetcher)
  const id = randomUUID()
  const animated = await cache.start('https://64.media.tumblr.com/foto.gifv', id)
  await cache.finish(id)
  expect(animated.name).toBe('foto.gif')
  expect(new Headers(fetcher.mock.calls[0][1]?.headers).get('Accept')).toBe('image/gif, image/webp')
  expect(await readFile(join(assets, animated.src.split('/').at(-1)!))).toEqual(gif)
  const still = await cache.start('https://example.org/foto.jpg', id)
  await cache.finish(id)
  expect(still.name).toBe('foto.png')
  expect(await readFile(join(assets, still.src.split('/').at(-1)!))).toEqual(png)
})

it('descarta temporários ao receber uma resposta parcial, inválida, incompleta ou grande demais', async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(new Uint8Array([1]), { status: 206, headers: { 'content-range': 'bytes 0-0/200' } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(5000), { headers: { 'content-type': 'video/mp4' } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(20), { headers: { 'content-length': '4000' } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(png), { headers: { 'content-length': String(MAX_IMAGE_BYTES + 1) } }))
  const cache = new MediaCache(root, fetcher)
  for (const [file, error] of [['a.mp4', 'somente parte'], ['a.mp4', 'formato MP4'], ['a.mp4', 'incompleto'], ['a.png', '32 MB']]) {
    await expect(cache.start('https://example.org/' + file, randomUUID())).rejects.toThrow(error)
    expect(await readdir(assets)).toEqual([])
  }
})

it('cancelar os downloads de uma janela libera os pedidos de imagem e vídeo e permite tentar novamente', async () => {
  const canceled = vi.fn()
  const fetcher = vi.fn<typeof fetch>(async () => new Response(new ReadableStream({
    start(stream) { stream.enqueue(new Uint8Array(32)) }, cancel: canceled,
  })))
  const cache = new MediaCache(root, fetcher)
  const imageID = randomUUID()
  const image = cache.start('https://example.org/a.png', imageID)
  const video = cache.start('https://example.org/a.mp4', randomUUID())
  const settled = Promise.allSettled([image, video])
  await expect(cache.start('https://example.org/a.png', imageID)).rejects.toThrow('identificador')
  await vi.waitFor(async () => expect((await readdir(assets)).some(file => file.endsWith('.tmp'))).toBe(true))
  await cache.cancelAll()
  expect((await settled).map(result => result.status)).toEqual(['rejected', 'rejected'])
  expect(canceled).toHaveBeenCalledTimes(2)
  expect(fetcher.mock.calls.every(([, init]) => init?.signal?.aborted)).toBe(true)
  expect(await readdir(assets)).toEqual([])
  fetcher.mockResolvedValueOnce(new Response(new Uint8Array(png)))
  expect((await cache.start('https://example.org/a.png', imageID)).name).toBe('a.png')
  await cache.finish(imageID)
})

it('a confirmação do editor protege somente os arquivos efetivamente inseridos', async () => {
  const cache = new MediaCache(root, async () => new Response(new Uint8Array(png)))
  const url = 'https://example.org/foto.png'
  const accepted = randomUUID()
  const removed = randomUUID()
  const acceptedFile = await cache.start(url, accepted)
  await cache.start(url, removed)
  await expect(cache.start(url, removed)).rejects.toThrow('identificador')
  await cache.cancel(removed)
  await cache.start(url, randomUUID()) // The window goes away before this third file is consumed.
  await cache.cancelActive()
  await cache.finish(accepted)
  await cache.cancelAll()
  await expect(cache.finish(removed)).rejects.toThrow('disponível')
  expect(await readdir(assets)).toEqual([acceptedFile.src.split('/').at(-1)])
})
