// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { importMediaFile } from '../electron/av-file'
import { Library } from '../electron/storage'
import type { MediaBookmark } from '../src/shared/media-bookmarks'
import { animation } from './synthetic/images'
import { mediaPath } from './synthetic/paths'

let root: string
let lib: Library
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-media-bookmarks-'))
  lib = await Library.open(root)
})
afterEach(async () => {
  await lib.close()
  await rm(root, { recursive: true, force: true })
})

async function restart() {
  await lib.close()
  lib = await Library.open(root)
}

async function media(extension: string) {
  if (extension === 'gif' || extension === 'webp') {
    const name = 'Quadros.' + extension
    const { src } = await lib.importImage({ kind: 'bytes', name, bytes: animation(extension) })
    return { src, name }
  }
  const kind = extension === 'mp3' || extension === 'm4a' ? 'audio' : 'video'
  return importMediaFile(root, mediaPath('playback/' + kind + '.' + extension))
}

const copy = (name: string, clean = false) => ({ type: 'copy', name, clean } as const)
const add = (seconds: number, title: string) => ({ type: 'add', seconds, title } as const)
const content = (marks: MediaBookmark[]) => marks.map(({ seconds, title }) => ({ seconds, title }))

it.each(['mp3', 'm4a', 'mp4', 'mkv', 'webm', 'gif', 'webp'])('separa os marcadores de cada geração de cópias de %s', async extension => {
  const ref = await media(extension)
  const { src } = ref
  const original = await lib.attachmentDocument(ref)
  const first = await lib.mediaBookmarks(src, add(0.125, 'Introdução'))
  expect(await lib.mediaBookmarks(src, undefined, original.id)).toEqual(first)
  const shared = await lib.mediaBookmarks(src, add(0.125, 'Exemplo'), original.id)
  expect(await lib.mediaBookmarks(src + '#t=1')).toEqual(shared)

  const full = await lib.attachmentDocument(ref, copy('Estudo'))
  const clean = await lib.attachmentDocument(ref, copy('Do início', true))
  const changed = await lib.mediaBookmarks(src, add(0.2, 'Incluído após a cópia'))
  const copied = await lib.mediaBookmarks(src, undefined, full.id)
  expect(content(copied)).toEqual(content(shared))
  expect(await lib.mediaBookmarks(src, undefined, clean.id)).toEqual([])
  const edited = await lib.mediaBookmarks(src, { type: 'edit', id: copied[1].id, seconds: 0.25, title: 'Revisão' }, full.id)
  expect(edited).toEqual([copied[0], { id: copied[1].id, seconds: 0.25, title: 'Revisão' }])
  const child = await lib.attachmentDocument({ ...ref, documentId: full.id, name: full.name }, copy('Segunda leitura'))
  const inherited = await lib.mediaBookmarks(src, undefined, child.id)
  expect(content(inherited)).toEqual(content(edited))
  expect(new Set([...shared, ...copied, ...inherited].map(mark => mark.id)).size).toBe(6)
  await expect(lib.mediaBookmarks(src, { type: 'remove', id: shared[0].id }, full.id)).rejects.toThrow()
  const own = await lib.mediaBookmarks(src, add(0.35, 'Somente nesta leitura'), child.id)
  expect(own.slice(0, 2)).toEqual(inherited)

  await restart()
  expect(await lib.mediaBookmarks(src)).toEqual(changed)
  expect(await lib.mediaBookmarks(src, undefined, full.id)).toEqual(edited)
  expect(await lib.mediaBookmarks(src, undefined, child.id)).toEqual(own)
  expect(await lib.mediaBookmarks(src, undefined, clean.id)).toEqual([])
  for (const mark of edited) await lib.mediaBookmarks(src, { type: 'remove', id: mark.id }, full.id)
  const latest = await lib.mediaBookmarks(src, add(0.45, 'Fim'))
  await restart()
  expect(await lib.mediaBookmarks(src, undefined, original.id)).toEqual(latest)
  expect(await lib.mediaBookmarks(src, undefined, full.id)).toEqual([])
  expect(await lib.mediaBookmarks(src, undefined, clean.id)).toEqual([])
  expect(await lib.mediaBookmarks(src, undefined, child.id)).toEqual(own)
})

it.each([
  ['mp3', 'm4a', 'audio'], ['mp4', 'gif', 'video'], ['webp', 'webm', 'animation'],
])('recusa ler ou editar marcadores de %s com o arquivo %s', async (from, to, kind) => {
  const a = await media(from), b = await media(to)
  const original = await lib.attachmentDocument(a)
  const full = await lib.attachmentDocument(a, copy('Estudo'))
  const saved = await lib.mediaBookmarks(a.src, add(0, 'Abertura'), full.id)
  for (const documentId of [original.id, full.id, randomUUID(), 'inválido']) {
    await expect(lib.mediaBookmarks(b.src, undefined, documentId)).rejects.toThrow()
    await expect(lib.mediaBookmarks(b.src, add(2, 'Outro'), documentId)).rejects.toThrow()
  }
  await expect(lib.mediaBookmarks(kind + ':' + full.id)).rejects.toThrow()
  expect(await lib.mediaBookmarks(a.src, undefined, full.id)).toEqual(saved)
  expect(await lib.mediaBookmarks(a.src)).toEqual([])
  expect(await lib.mediaBookmarks(b.src)).toEqual([])
})

it.each(['gif', 'webp'])('preserva o número do quadro ao copiar %s e permite voltar a marcar só pelo tempo', async extension => {
  const ref = await media(extension)
  const { src } = ref
  const [blue] = await lib.mediaBookmarks(src, { ...add(0.25, 'Azul'), frame: 2 })
  expect(blue).toEqual({ id: expect.any(String), seconds: 0.25, title: 'Azul', frame: 2 })
  const original = await lib.mediaBookmarks(src, add(0.01, 'Começo'))
  expect(original[1]).toEqual(blue)
  const full = await lib.attachmentDocument(ref, copy('Estudo'))
  const copied = await lib.mediaBookmarks(src, undefined, full.id)
  const id = copied[1].id
  expect(id).not.toBe(blue.id)
  expect(copied[1]).toEqual({ ...blue, id })
  const red = await lib.mediaBookmarks(src, { type: 'edit', id, seconds: 0, frame: 1, title: 'Vermelho' }, full.id)
  expect(red[0]).toEqual({ id, seconds: 0, frame: 1, title: 'Vermelho' })
  const child = await lib.attachmentDocument({ ...ref, documentId: full.id }, copy('Detalhe'))
  const byTime = await lib.mediaBookmarks(src, { type: 'edit', id, seconds: 0.1, title: 'Instante' }, full.id)
  expect(byTime[1]).toStrictEqual({ id, seconds: 0.1, title: 'Instante' })
  await restart()
  expect(await lib.mediaBookmarks(src)).toEqual(original)
  expect(await lib.mediaBookmarks(src, undefined, full.id)).toStrictEqual(byTime)
  expect((await lib.mediaBookmarks(src, undefined, child.id))[0]).toMatchObject({ seconds: 0, frame: 1 })
})

it('aceita quadros nas animações da web e rejeita índices e mídias incompatíveis', async () => {
  const mark = { ...add(0, 'Início'), frame: 1 }
  for (const src of ['https://example.org/x.gif', 'https://example.org/x?format=webp', 'https://media.tumblr.com/x.gifv']) {
    const saved = await lib.mediaBookmarks(src, mark)
    expect(saved[0].frame).toBe(1)
    expect(await lib.mediaBookmarks(src + '#t=1')).toEqual(saved)
  }
  const { src } = await media('gif')
  const saved = await lib.mediaBookmarks(src, mark)
  for (const frame of [0, -1, 1.25, NaN, Infinity, 2 ** 53, null, '1']) {
    await expect(lib.mediaBookmarks(src, { ...mark, frame: frame as number })).rejects.toThrow()
  }
  await expect(lib.mediaBookmarks(src, { type: 'add', frame: 1, title: '' } as never)).rejects.toThrow()
  await expect(lib.mediaBookmarks(src, { type: 'edit', id: saved[0].id, frame: 0, seconds: 0, title: '' })).rejects.toThrow()
  expect(await lib.mediaBookmarks(src)).toEqual(saved)
  for (const other of [(await media('mp4')).src, (await media('m4a')).src, 'https://example.org/file.webm',
    'https://example.org/a.mp3', 'https://youtu.be/M7lc1UVf-VE?format=gif', 'https://open.spotify.com/episode/7makk4oTQel546B0PZlDM5'])
    await expect(lib.mediaBookmarks(other, mark)).rejects.toThrow()
})

async function copies(extension: string) {
  const ref = await media(extension)
  const { src } = ref
  if (extension === 'mp3') await lib.attachmentDocument(ref, { type: 'position', position: 1 })
  const shared = await lib.mediaBookmarks(src, add(0.125, 'Início ' + extension))
  const { id: first } = await lib.attachmentDocument(ref, copy('Estudo'))
  const { id: second } = await lib.attachmentDocument({ ...ref, documentId: first }, copy('Revisão', true))
  const [mark] = await lib.mediaBookmarks(src, undefined, first)
  const edited = await lib.mediaBookmarks(src, { type: 'edit', id: mark.id, seconds: 0.3, title: 'Estudo' }, first)
  return { src, first, second, shared, edited }
}

it.each([0, 1, 2])('separa apenas as listas que ainda eram compartilhadas na versão %i', async version => {
  const audio = await copies('mp3')
  const video = await copies('mp4')
  const animation = await copies('gif')
  await lib.close()
  const db = new DatabaseSync(join(root, 'library.sqlite'))
  try {
    db.exec('ALTER TABLE media_bookmarks DROP COLUMN frame')
    // Version 1 isolated audio lists, version 2 also isolated video and animation lists.
    if (version < 2) db.exec("DELETE FROM media_bookmarks WHERE source LIKE 'video:%' OR source LIKE 'animation:%'")
    if (version === 0) db.exec("DELETE FROM media_bookmarks WHERE source LIKE 'audio:%'")
    db.exec('PRAGMA user_version = ' + version)
  } finally { db.close() }

  lib = await Library.open(root)
  expect((await lib.attachmentDocument({ src: audio.src, documentId: audio.first, name: 'Estudo' })).position).toBe(1)
  const migrated = []
  for (const { src, first, second, shared, edited } of [audio, video, animation]) {
    expect(await lib.mediaBookmarks(src)).toEqual(shared)
    const a = await lib.mediaBookmarks(src, undefined, first)
    const b = await lib.mediaBookmarks(src, undefined, second)
    if (version === 2 || (version === 1 && src === audio.src)) {
      expect(a).toEqual(edited)
      expect(b).toEqual([])
    } else {
      expect(content(a)).toEqual(content(shared))
      expect(content(b)).toEqual(content(shared))
      expect(new Set([shared[0].id, a[0].id, b[0].id]).size).toBe(3)
    }
    await lib.mediaBookmarks(src, { type: 'remove', id: a[0].id }, first)
    const latest = await lib.mediaBookmarks(src, { ...add(0.25, 'Anotação posterior'), ...(src === animation.src && { frame: 2 }) })
    migrated.push({ src, first, second, latest, b })
  }
  await restart()
  for (const { src, first, second, latest, b } of migrated) {
    expect(await lib.mediaBookmarks(src)).toEqual(latest)
    expect(await lib.mediaBookmarks(src, undefined, first)).toEqual([])
    expect(await lib.mediaBookmarks(src, undefined, second)).toEqual(b)
  }
})
