// @vitest-environment node
import { mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Library } from '../electron/storage'
import { attachmentLocations, importLocalFiles, localFilePath, projectInfo } from '../electron/project-file'
import { selectedExtensions } from '../electron/attachment-picker'
import { canShowInFolder, externalProjectPath, projectAssetPath, projectExtension } from '../src/shared/project-file'
import { linkKinds } from '../src/shared/search-content'

let dir: string
let lib: Library
let original: string
const json = JSON.stringify({ levels: [], worlds: [{ levels: [{ externalRelPath: 'levels/Terra.ldtkl' }] }, { levels: [{}, {}] }] })
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'folio-projects-'))
  original = join(dir, 'Cidade e bosque.LDTK')
  await writeFile(original, json)
  lib = await Library.open(join(dir, 'biblioteca'))
})
afterEach(async () => {
  await lib.close()
  await rm(dir, { recursive: true, force: true })
})

it('oferece uma escolha para o lote e rejeita extensões fora do filtro antes de perguntar', async () => {
  const sprite = join(dir, 'Sprite.ASE')
  await writeFile(sprite, 'prévia indisponível')
  const choose = vi.fn(async () => null)
  const pick = (formats: string[]) => importLocalFiles(lib, [sprite, original], choose, undefined, new Set(formats))
  expect(await lib.preferences()).toMatchObject({ projectImport: 'ask', previewAseprite: true })
  await expect(pick(['ldtk'])).rejects.toThrow('fora dos formatos')
  expect(choose).not.toHaveBeenCalled()
  const selected = selectedExtensions(['aseprite', 'ldtk'])
  expect(selected).toEqual(['aseprite', 'ase', 'ldtk'])
  expect(await pick(selected)).toEqual([])
  expect(choose).toHaveBeenCalledExactlyOnceWith({
    paths: [sprite, original], extensions: ['ase', 'ldtk'], unknown: [], canLink: true,
  })
  expect(await readdir(join(lib.root, 'assets'))).toEqual([])
  await lib.setPreferences({ projectImport: 'copy' })
  const copies = await pick(selected)
  expect(copies).toMatchObject([{ name: 'Sprite.ASE' }, { name: 'Cidade e bosque.LDTK' }])
  expect(choose).toHaveBeenCalledTimes(1)
  await expect(lib.setPreferences({ projectImport: 'auto' as never })).rejects.toThrow('projectImport')
  await expect(lib.setPreferences({ previewAseprite: 1 as never })).rejects.toThrow('previewAseprite')
})

it('preserva o vínculo por identificador e as cópias editáveis independentes, inclusive no backup', async () => {
  await lib.setPreferences({ projectImport: 'link' })
  const choose = vi.fn()
  const [linked, again] = await importLocalFiles(lib, [pathToFileURL(original).href, original], choose)
  expect(linked).toEqual(again)
  expect(linked.src).toMatch(externalProjectPath)
  expect(linked.src).not.toContain(dir)
  expect(linkKinds(linked.src)).toEqual(['file'])
  expect(await projectInfo(lib, linked.src)).toEqual({ levels: 3 })
  await lib.setPreferences({ projectImport: 'copy' })
  const [first, second] = await importLocalFiles(lib, [original, original], choose)
  expect(first.src).toMatch(projectAssetPath)
  expect(first.src).not.toEqual(second.src)
  const copy = await localFilePath(lib, first.src)
  await writeFile(copy, '{"levels":[{}]}')
  expect(await projectInfo(lib, first.src)).toEqual({ levels: 1 })
  expect(await projectInfo(lib, second.src)).toEqual({ levels: 3 })
  expect(await readFile(original, 'utf8')).toBe(json)
  const capture = await lib.captureBackup(new AbortController().signal)
  try {
    const restored = await Library.open(capture.directory)
    try {
      expect(await localFilePath(restored, linked.src)).toBe(original)
      expect(await readdir(join(restored.root, 'assets'))).toHaveLength(2)
      expect(await readFile(join(restored.root, 'assets', basename(copy)), 'utf8')).toBe('{"levels":[{}]}')
    } finally { await restored.close() }
  } finally { await capture.dispose() }
  await rename(original, original + '.movido')
  await expect(localFilePath(lib, linked.src)).rejects.toThrow('Arquivo indisponível')
  expect(await projectInfo(lib, second.src)).toEqual({ levels: 3 })
  expect(choose).not.toHaveBeenCalled()
})

it('só revela arquivos locais autorizados, sem seguir esquemas remotos, caminhos brutos ou links simbólicos', async () => {
  expect(projectExtension('C:\\Jogos\\personagem.ase')).toBe('ase')
  expect(projectExtension('https://site.example/Cidade.ldtk')).toBeUndefined()
  const [linked] = await importLocalFiles(lib, [original], async () => ({ mode: 'link', remember: false }))
  for (const ref of [original, pathToFileURL(original).href, 'https://example.org/Cidade.ldtk', '../assets/../../library.sqlite']) {
    expect(canShowInFolder(ref)).toBe(false)
    await expect(localFilePath(lib, ref)).rejects.toThrow()
  }
  await expect(localFilePath(lib, linked.src.replace('.ldtk', '.ase'))).rejects.toThrow()
  await expect(projectInfo(lib, 'folio-local://project/' + crypto.randomUUID() + '.ldtk')).rejects.toThrow()
  if (process.platform !== 'win32') {
    const src = '../assets/' + crypto.randomUUID() + '.ldtk'
    await symlink(original, join(lib.root, 'assets', basename(src)))
    await expect(localFilePath(lib, src)).rejects.toThrow()
  }
})

it.each([['pdf', 'pdf'], ['mkv', 'video'], ['jpeg', 'image'], ['mp3', 'audio']])(
  'classifica um vínculo de .%s por tipo também antes da incorporação', (ext, kind) => {
    expect(linkKinds('folio-local://project/' + crypto.randomUUID() + '.' + ext)).toEqual(['file', kind])
  })

it('verifica anexos locais e externos por lote, mantendo o caminho apenas do original válido, mesmo movido', async () => {
  const [linked] = await importLocalFiles(lib, [original], async () => ({ mode: 'link', remember: false }))
  const lookup = vi.spyOn(lib, 'linkedProject')
  const copies = ['png', 'gif', 'mp3', 'mp4', 'pdf', 'txt', 'ase', 'psd'].map(ext => '../assets/' + crypto.randomUUID() + '.' + ext)
  for (const src of copies) await writeFile(join(lib.root, 'assets', basename(src)), '')
  const imageURL = copies[0].replace('../assets/', 'folio-asset://local/')
  const absent = Array.from({ length: 20 }, () => '../assets/' + crypto.randomUUID() + '.xls')
  const locations = await attachmentLocations(lib, [linked.src, ...copies, ...absent, imageURL, linked.src])
  expect(lookup).toHaveBeenCalledOnce()
  expect(locations[linked.src]).toEqual({ available: true, path: original })
  for (const src of [...copies, imageURL]) expect(locations[src]).toEqual({ available: true })
  for (const src of absent) expect(locations[src]).toEqual({ available: false })
  await rename(original, original + '.movido')
  expect((await attachmentLocations(lib, [linked.src]))[linked.src]).toEqual({ available: false, path: original })
  await rename(original + '.movido', original)
  expect((await attachmentLocations(lib, [linked.src]))[linked.src]).toEqual({ available: true, path: original })
})

it('omite endereços, notas e referências inválidas, sem revelar caminhos por identificador ou extensão forjados', async () => {
  const [linked] = await importLocalFiles(lib, [original], async () => ({ mode: 'link', remember: false }))
  const id = crypto.randomUUID()
  const forged = linked.src.replace('.ldtk', '.psd')
  const unknown = 'folio-local://project/' + id + '.ldtk'
  const locations = await attachmentLocations(lib, [
    forged, unknown, original, pathToFileURL(original).href, 'https://example.org/Cidade.ldtk',
    'folio-local://note/' + id, '../assets/../../library.sqlite', linked.src + '.exe',
    '__proto__', null as never, [linked.src] as never,
  ])
  expect(locations).toEqual({ [forged]: { available: false }, [unknown]: { available: false } })
})

it.skipIf(process.platform === 'win32')('considera indisponíveis arquivos substituídos por links simbólicos', async () => {
  const [linked] = await importLocalFiles(lib, [original], async () => ({ mode: 'link', remember: false }))
  const copy = '../assets/' + crypto.randomUUID() + '.ldtk'
  const path = join(lib.root, 'assets', basename(copy))
  await rename(original, original + '.movido')
  await symlink(original + '.movido', original)
  await symlink(original + '.movido', path)
  expect(await attachmentLocations(lib, [linked.src, copy])).toEqual({
    [linked.src]: { available: false, path: original }, [copy]: { available: false },
  })
  await rename(join(lib.root, 'assets'), join(lib.root, 'old-assets'))
  await symlink(dir, join(lib.root, 'assets'), 'dir')
  await writeFile(join(dir, basename(copy)), '')
  expect((await attachmentLocations(lib, [copy]))[copy]).toEqual({ available: false })
})
