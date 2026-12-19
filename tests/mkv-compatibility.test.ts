// @vitest-environment node
import { mediaPath } from './synthetic/paths'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { importMediaFile } from '../electron/av-file'
import { CompatibleVideos } from '../electron/mkv-compatibility'

let root: string
let videos: CompatibleVideos
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'mkv-compatibility-test-'))
  await mkdir(join(root, 'assets'))
  videos = new CompatibleVideos(root)
})
afterEach(async () => {
  await videos.clear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  await rm(root, { recursive: true, force: true })
})

it('explica a ausência do FFmpeg sem disponibilizar uma cópia incompleta e permite tentar outra vez', async () => {
  const file = await importMediaFile(root, mediaPath('playback/legacy-video.mkv'))
  const id = randomUUID()
  vi.stubEnv('PATH', root)
  for (let i = 0; i < 2; i++)
    await expect(videos.prepare(file.src, id)).rejects.toThrow('Instale o FFmpeg')
  expect((await videos.response(new Request('folio-media://compatible/' + id + '.mp4'))).status).toBe(404)
})

it('interrompe a conexão de entrada da conversão ao recolher o cartão', async () => {
  let pending!: AbortSignal
  vi.stubGlobal('fetch', vi.fn((_url: string, options: RequestInit) => {
    pending = options.signal!
    return new Promise<Response>((_resolve, reject) => pending.addEventListener('abort', () => reject(pending.reason), { once: true }))
  }))
  const id = randomUUID()
  const result = videos.prepare('https://cdn.example/curso.mkv', id).catch(error => error)
  await vi.waitFor(() => expect(pending).toBeDefined())
  await videos.release(id)
  expect(pending.aborted).toBe(true)
  expect(await result).toMatchObject({ name: 'AbortError' })
  expect((await videos.response(new Request('folio-media://compatible/' + id + '.mp4'))).status).toBe(404)
})
