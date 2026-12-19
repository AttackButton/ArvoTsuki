// @vitest-environment node
import { mediaPath } from './synthetic/paths'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, open, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { exportMediaFile, importMediaFile, mediaFilename } from '../electron/av-file'
import { importLocalFiles } from '../electron/project-file'
import { Library } from '../electron/storage'
import { mediaResponse } from '../electron/av-protocol'
import { avMime, avPlaybackURL } from '../src/shared/av-media'

const fixture = (name: string) => mediaPath('playback/' + name)
let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-av-'))
  await mkdir(join(root, 'assets'))
})
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

it.each(['mp3', 'm4a', 'mkv', 'mp4', 'webm'] as const)('guarda, transmite por intervalo e exporta os bytes originais em %s', async format => {
  const name = (format === 'mp3' || format === 'm4a' ? 'audio' : 'video') + '.' + format
  const path = fixture(name)
  const data = await readFile(path)
  const media = await importMediaFile(root, pathToFileURL(path).href)
  expect(media.name).toBe(name)
  const url = avPlaybackURL(media.src)!
  const metadata = await mediaResponse(root, new Request(url, { method: 'HEAD' }))
  expect(metadata.headers.get('Content-Type')).toBe(avMime[format])
  expect(Number(metadata.headers.get('Content-Length'))).toBe(data.length)
  expect(metadata.body).toBeNull()
  for (const [range, start, end] of [
    ['bytes=0-3', 0, 3], ['bytes=128-', 128, data.length - 1], ['bytes=-64', data.length - 64, data.length - 1],
  ] as const) {
    const part = await mediaResponse(root, new Request(url, { headers: { Range: range } }))
    expect(part.status).toBe(206)
    expect(part.headers.get('Content-Range')).toBe('bytes ' + start + '-' + end + '/' + data.length)
    expect(Buffer.from(await part.arrayBuffer())).toEqual(data.subarray(start, end + 1))
  }
  const invalid = await mediaResponse(root, new Request(url, { headers: { Range: 'bytes=99999999-' } }))
  expect(invalid.status).toBe(416)
  expect(invalid.headers.get('Content-Range')).toBe('bytes */' + data.length)
  const output = join(root, name)
  await exportMediaFile(root, media.src, output)
  expect(await readFile(output)).toEqual(data)
})

it('distingue o tipo WebM pelo cabeçalho EBML e corrige a extensão sugerida ao exportar', async () => {
  const matroska = await readFile(fixture('video.mkv'))
  const webm = await readFile(fixture('video.webm'))
  await expect(importMediaFile(root, { name: 'renomeado.webm', bytes: matroska })).rejects.toThrow('formato WEBM')
  const saved = await importMediaFile(root, { name: 'Aula.WEBM', bytes: webm })
  expect(mediaFilename(saved.src, saved.name)).toBe('Aula.webm')
  const mkv = await importMediaFile(root, { name: 'Compatível.mkv', bytes: webm })
  expect(mkv.src).toMatch(/\.mkv$/)
})

it('mantém os anexos anteriores quando um arquivo do lote é inválido', async () => {
  const valid = fixture('audio.m4a')
  const media = await importMediaFile(root, { bytes: await readFile(valid), name: 'Canção.M4A' })
  const before = await readdir(join(root, 'assets'))
  expect(mediaFilename(media.src, 'Canção.M4A')).toBe('Canção.m4a')
  const invalid = join(root, 'invalido.mp4')
  await writeFile(invalid, '<html>página</html>')
  const library = await Library.open(root)
  try {
    await expect(importLocalFiles(library, [valid, invalid], vi.fn(), undefined, new Set(['m4a', 'mp4'])))
      .rejects.toThrow('formato MP4')
  } finally { await library.close() }
  expect(await readdir(join(root, 'assets'))).toEqual(before)
})

it.skipIf(process.platform === 'win32')('lê um intervalo de MKV além de 2 GiB sem materializar o arquivo inteiro', async () => {
  const media = await importMediaFile(root, fixture('video.mkv'))
  const asset = join(root, 'assets', media.src.split('/').at(-1)!)
  const position = 2 * 1024 ** 3 + 128
  const tail = Buffer.from('fim')
  // A positioned write leaves a sparse hole after the small MKV fixture.
  const file = await open(asset, 'r+')
  try { await file.write(tail, 0, tail.length, position) } finally { await file.close() }
  const response = await mediaResponse(root, new Request(avPlaybackURL(media.src)!, { headers: { Range: 'bytes=' + position + '-' } }))
  expect(response.status).toBe(206)
  expect(response.headers.get('content-range')).toBe('bytes ' + position + '-' + (position + tail.length - 1) + '/' + (position + tail.length))
  expect(await response.text()).toBe('fim')
})

it.skipIf(process.platform === 'win32')('recusa um link simbólico no lugar do anexo local', async () => {
  const src = '../assets/11111111-1111-1111-1111-111111111111.mp4'
  await symlink(fixture('video.mp4'), join(root, 'assets', src.split('/').at(-1)!))
  expect((await mediaResponse(root, new Request(avPlaybackURL(src)!))).status).toBe(404)
  await expect(exportMediaFile(root, src, join(root, 'fora.mp4'))).rejects.toThrow()
})

it('encaminha o intervalo da mídia remota pelo redirecionamento sem expor cookies', async () => {
  const fetchMedia = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { Location: 'https://cdn.example/blob' } }))
    .mockResolvedValueOnce(new Response('abc', { status: 206, headers: { 'Content-Range': 'bytes 1-3/1000',
      'Content-Length': '3', 'Content-Type': 'application/octet-stream', 'Set-Cookie': 'unneeded=1' } }))
  const url = avPlaybackURL('https://example.org/file.mp4')!
  const response = await mediaResponse(root, new Request(url, { headers: { Range: 'bytes=1-3', Cookie: 'do-not-forward=1' } }), fetchMedia)
  expect(fetchMedia.mock.calls.map(([href]) => href)).toEqual(['https://example.org/file.mp4', 'https://cdn.example/blob'])
  for (const [, options] of fetchMedia.mock.calls) {
    expect(options?.credentials).toBe('omit')
    expect(new Headers(options?.headers).get('range')).toBe('bytes=1-3')
    expect(new Headers(options?.headers).get('cookie')).toBeNull()
  }
  expect(response.status).toBe(206)
  expect(response.headers.get('content-type')).toBe('video/mp4')
  expect(response.headers.get('set-cookie')).toBeNull()
  expect(response.headers.get('content-range')).toBe('bytes 1-3/1000')
  expect(await response.text()).toBe('abc')
})

it('aceita somente mídia local canônica e links HTTP(S) diretos', async () => {
  for (const src of ['file:///tmp/arquivo.mp3', '/tmp/arquivo.mp3', 'https://usuario:senha@example.org/a.mp4', 'https://example.com/page.html'])
    expect(avPlaybackURL(src)).toBeUndefined()
  const fetchMedia = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 302, headers: { Location: 'file:///tmp/media.mp4' } }))
  const response = await mediaResponse(root, new Request(avPlaybackURL('https://example.org/file.mp4')!), fetchMedia)
  expect(response.ok).toBe(false)
  expect(fetchMedia).toHaveBeenCalledTimes(1)
})

it('interrompe o download remoto ao descartar o player', async () => {
  const canceled = vi.fn()
  const fetchMedia = vi.fn<typeof fetch>().mockResolvedValue(new Response(new ReadableStream({ cancel: canceled })))
  const response = await mediaResponse(root, new Request(avPlaybackURL('https://example.org/file.m4a')!), fetchMedia)
  await response.body!.cancel()
  expect(canceled).toHaveBeenCalledOnce()
  expect(fetchMedia.mock.calls[0][1]?.signal?.aborted).toBe(true)
})
