// @vitest-environment node
import { mediaPath } from './synthetic/paths'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { imageSize } from 'image-size'
import { expect, it, vi } from 'vitest'
import { importMediaFile } from '../electron/av-file'
import { MkvThumbnails } from '../electron/mkv-thumbnail'

const request = (src: string) => new Request('folio-asset://video-thumbnail/frame?' + new URLSearchParams({ src }))

it.skipIf(spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status !== 0)(
  'recebe o JPEG do MKV diretamente do processo sem criar arquivos de miniatura', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mkv-frame-test-'))
    const scratch = join(root, 'temporários')
    try {
      await Promise.all([mkdir(scratch), mkdir(join(root, 'assets'))])
      vi.stubEnv('TMPDIR', scratch)
      vi.stubEnv('TEMP', scratch)
      const file = await importMediaFile(root, mediaPath('playback/legacy-video.mkv'))
      const response = await new MkvThumbnails(root).response(request(file.src))
      expect(response.status).toBe(200)
      const img = imageSize(new Uint8Array(await response.arrayBuffer()))
      expect(img).toMatchObject({ type: 'jpg', width: 320, height: 240 })
      expect(await readdir(scratch)).toEqual([])
    } finally { vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }) }
  },
)

it('ao fechar interrompe as leituras pendentes e aguarda sua conclusão', async () => {
  const thumbnails = new MkvThumbnails('/tmp')
  let reading!: AbortSignal
  let ended = false
  vi.stubGlobal('fetch', vi.fn((_href: string, init: RequestInit) => {
    reading = init.signal!
    return new Promise<Response>((_resolve, reject) => reading.addEventListener('abort', () => {
      setTimeout(() => { ended = true; reject(reading.reason) }, 5)
    }, { once: true }))
  }))
  try {
    const result = thumbnails.response(request('https://example.org/aula.mkv'))
    await vi.waitFor(() => expect(reading).toBeDefined())
    await thumbnails.clear()
    expect(reading.aborted && ended).toBe(true)
    expect((await result).ok).toBe(false)
  } finally { vi.unstubAllGlobals() }
})
