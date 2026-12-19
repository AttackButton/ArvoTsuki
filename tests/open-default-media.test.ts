// @vitest-environment node
import { raster } from './synthetic/images'
import { mediaPath } from './synthetic/paths'
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openDefaultMedia, pruneExternalMedia } from '../electron/open-default-media'
import { canOpenDefaultMedia } from '../src/shared/default-media'

const gif = raster('gif')
const mp3 = mediaPath('playback/audio.mp3')
let root: string
let cache: string
const signal = () => new AbortController().signal
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-open-media-'))
  cache = join(root, 'external-media-cache')
  await mkdir(join(root, 'assets'))
})
afterEach(() => rm(root, { recursive: true, force: true }))

it('abre o áudio diretamente e oferece uma prévia protegida da imagem sem criar anexos adicionais', async () => {
  const launch = vi.fn().mockResolvedValue('')
  const network = vi.fn<typeof fetch>()
  for (const [ext, bytes] of [['gif', gif], ['mp3', await readFile(mp3)]] as const) {
    const file = randomUUID() + '.' + ext
    const path = join(root, 'assets', file)
    await writeFile(path, bytes)
    await openDefaultMedia(root, '../assets/' + file, launch, signal(), network)
    const preview = launch.mock.lastCall![0]
    if (ext === 'mp3') expect(preview).toBe(path)
    else {
      expect(preview).not.toBe(path)
      expect(await readFile(preview)).toEqual(bytes)
      expect((await stat(preview)).mode & 0o222).toBe(0)
    }
  }
  expect(network).not.toHaveBeenCalled()
  expect(await readdir(join(root, 'assets'))).toHaveLength(2)
})

it('uma edição externa conserva o PDF da biblioteca e sobrevive à limpeza das prévias', async () => {
  const name = randomUUID() + '.pdf'
  const source = join(root, 'assets', name)
  await writeFile(source, '%PDF-1.7\noriginal')
  const launch = vi.fn<(path: string) => Promise<string>>().mockResolvedValue('')
  for (let i = 0; i < 2; i++) await openDefaultMedia(root, '../assets/' + name, launch, signal())
  const [edited, untouched] = launch.mock.calls.map(([path]) => path)
  expect((await stat(edited)).mode & 0o222).toBe(0)
  await chmod(edited, 0o600)
  await writeFile(edited, '%PDF-1.7\nrevisado')
  await chmod(edited, 0o400)
  for (const folder of await readdir(cache)) await utimes(join(cache, folder), new Date(0), new Date(0))
  await pruneExternalMedia(root)
  expect(await readFile(source, 'utf8')).toBe('%PDF-1.7\noriginal')
  expect(await readFile(edited, 'utf8')).toBe('%PDF-1.7\nrevisado')
  await expect(stat(untouched)).rejects.toMatchObject({ code: 'ENOENT' })
})

it('resolve GIFV pelo conteúdo e passa áudio remoto à associação de arquivo do sistema', async () => {
  const launch = vi.fn<(path: string) => Promise<string>>().mockResolvedValue('')
  const audio = await readFile(mp3)
  const network = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(new Uint8Array(gif)))
    .mockResolvedValueOnce(new Response(new Uint8Array(audio), { headers: { 'content-type': 'audio/mpeg' } }))
  const sources = ['https://64.media.tumblr.com/quadros.gifv', 'https://site.example/Chuva%20na%20rua.mp3?token=privado']
  for (const src of sources) await openDefaultMedia(root, src, launch, signal(), network)
  const paths = launch.mock.calls.map(([path]) => path)
  expect(paths.map(path => basename(path))).toEqual(['quadros.gif', 'Chuva na rua.mp3'])
  expect(await readFile(paths[0])).toEqual(gif)
  expect(await readFile(paths[1])).toEqual(audio)
  expect(await readdir(join(root, 'assets'))).toEqual([])
  expect(network.mock.calls.every(([, init]) => init?.credentials === 'omit' && init.referrerPolicy === 'no-referrer')).toBe(true)
})

it('conserva só downloads válidos que o sistema realmente abriu', async () => {
  const launch = vi.fn().mockResolvedValue('Sem associação')
  const network = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('<svg xmlns="http://www.w3.org/2000/svg"/>'))
    .mockResolvedValueOnce(new Response(new Uint8Array(gif)))
  for (const src of ['file:///tmp/foto.gif', '../assets/../../programa', '../assets/' + randomUUID() + '.svg']) {
    expect(canOpenDefaultMedia(src)).toBe(false)
    await expect(openDefaultMedia(root, src, launch, signal(), network)).rejects.toThrow()
  }
  const spoofed = randomUUID() + '.jpg'
  await writeFile(join(root, 'assets', spoofed), gif)
  await expect(openDefaultMedia(root, '../assets/' + spoofed, launch, signal(), network)).rejects.toThrow('formato')
  expect(network).not.toHaveBeenCalled()
  await expect(openDefaultMedia(root, 'https://site.example/img', launch, signal(), network)).rejects.toThrow()
  expect(launch).not.toHaveBeenCalled()
  await expect(openDefaultMedia(root, 'https://site.example/download', launch, signal(), network)).rejects.toThrow('Sem associação')
  expect(await readdir(cache)).toEqual([])
})

it('descarta uma resposta pendente se a nota fechar antes de abrir o visualizador', async () => {
  const controller = new AbortController()
  const launch = vi.fn().mockResolvedValue('')
  const network = vi.fn<typeof fetch>(async () => {
    controller.abort(Error('Fechado'))
    return new Response(new Uint8Array(gif))
  })
  await expect(openDefaultMedia(root, 'https://site.example/a.gif', launch, controller.signal, network)).rejects.toThrow('Fechado')
  expect(launch).not.toHaveBeenCalled()
  expect(await readdir(cache)).toEqual([])
})

it('mantém downloads recentes disponíveis ao visualizador e limpa as cópias antigas', async () => {
  await pruneExternalMedia(root)
  const recent = randomUUID()
  const old = randomUUID()
  for (const name of [recent, old, 'outra-pasta']) await mkdir(join(cache, name), { recursive: true })
  await writeFile(join(cache, old, 'figura.gif'), gif)
  await utimes(join(cache, old), 0, 0)
  await utimes(join(cache, 'outra-pasta'), 0, 0)
  await pruneExternalMedia(root)
  expect((await readdir(cache)).sort()).toEqual([recent, 'outra-pasta'].sort())
})
