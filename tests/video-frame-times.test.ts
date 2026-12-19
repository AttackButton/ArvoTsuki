// @vitest-environment node
import { mediaPath } from './synthetic/paths'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { importMediaFile } from '../electron/av-file'
import { CompatibleVideos } from '../electron/mkv-compatibility'
import { VideoFrameTimes } from '../electron/video-frame-times'
import { avPlaybackURL } from '../src/shared/av-media'

const hasProbe = /^\s+fd$/m.test(spawnSync('ffprobe', ['-hide_banner', '-protocols'],
  { encoding: 'utf8', windowsHide: true }).stdout ?? '')
const hasEncoder = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0
let root: string, videos: CompatibleVideos, frames: VideoFrameTimes
const fixture = (name: string) => mediaPath('playback/' + name)
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-frames-'))
  await mkdir(join(root, 'assets'))
  videos = new CompatibleVideos(root)
  frames = new VideoFrameTimes(root, videos)
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await frames.clear()
  await videos.clear()
  await rm(root, { recursive: true, force: true })
})

it('limita a leitura a vídeos da biblioteca e cópias compatíveis ativas', async () => {
  const { src } = await importMediaFile(root, fixture('video.mp4'))
  for (const bad of [null, 'https://example.org/v.mp4', 'file://' + fixture('video.mp4'), src + '?v',
    src.replace('/assets/', '/assets/../assets/'), avPlaybackURL(src) + '#t=1', '../assets/' + randomUUID() + '.mp3',
    'folio-media://compatible/' + randomUUID() + '.mp4'])
    expect(await frames.read(bad as string, 1)).toEqual([])
  for (const time of [-1, Infinity, NaN, Number.MAX_VALUE, '1', null])
    expect(await frames.read(src, time as number)).toEqual([])
  const invalid = randomUUID() + '.mp4'
  await writeFile(join(root, 'assets', invalid), 'texto')
  expect(await frames.read('../assets/' + invalid, 1)).toEqual([])
  if (process.platform !== 'win32') {
    const alias = randomUUID() + '.mp4'
    await symlink(fixture('video.mp4'), join(root, 'assets', alias))
    expect(await frames.read('../assets/' + alias, 1)).toEqual([])
  }
})

it('permite a alternativa do player quando não há ffprobe', async () => {
  const { src } = await importMediaFile(root, fixture('video.mp4'))
  vi.stubEnv('PATH', root)
  expect(await frames.read(src, 1)).toEqual([])
})

it.skipIf(!hasProbe).each(['video.mp4', 'video.webm', 'video.mkv'])(
  'compartilha a leitura de %s e inclui o primeiro e o último quadro', async name => {
    const { src } = await importMediaFile(root, fixture(name))
    const expected = Array.from({ length: 10 }, (_, i) => i / 4)
    expect(await Promise.all([frames.read(src, 0), frames.read(avPlaybackURL(src)!, 3.5)])).toEqual([expected, expected])
    vi.stubEnv('PATH', root)
    expect(await frames.read(src, 0.75)).toEqual(expected)
  })

it.skipIf(!hasProbe)('ordena por apresentação os quadros codificados fora de ordem', async () => {
  const { src } = await importMediaFile(root, fixture('high10.mkv'))
  expect((await frames.read(src, 0.1)).slice(0, 5)).toEqual([0, 0.042, 0.083, 0.125, 0.167])
})

it.skipIf(!hasProbe || !hasEncoder)('consulta o MP4 convertido somente enquanto o player retém essa cópia', async () => {
  const { src } = await importMediaFile(root, fixture('legacy-video.mkv'))
  const id = randomUUID()
  const converted = (await videos.prepare(src, id))!
  expect((await frames.read(converted, 2)).length).toBeGreaterThan(1)
  await videos.release(id)
  expect(await frames.read(converted, 2)).toEqual([])
})

it.skipIf(!hasProbe || !hasEncoder)('preserva intervalos variáveis e busca uma janela no meio de um vídeo longo', async () => {
  const filename = randomUUID() + '.mp4'
  const generated = spawnSync('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=size=16x16:rate=10:duration=70',
    '-vf', "setpts='if(lt(N,355),N,N+4)'", '-fps_mode', 'vfr', '-c:v', 'mpeg4', '-threads', '1',
    join(root, 'assets', filename),
  ], { windowsHide: true, encoding: 'utf8' })
  expect(generated.status, generated.stderr).toBe(0)
  const times = await frames.read('../assets/' + filename, 35.4)
  expect(times[0]).toBeGreaterThan(0)
  expect(times.at(-1)).toBeLessThan(70)
  expect(times.filter(t => t >= 35.3 && t <= 36)).toEqual([35.3, 35.4, 35.9, 36])
})
