// @vitest-environment node
import { mediaPath } from './synthetic/paths'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { htmlToMarkdown } from '../electron/import-html'
import { NoteTransfers } from '../electron/note-transfers'
import { Library } from '../electron/storage'
import { noteLink } from '../src/shared/note-link'

let dir: string, folder: string, src: string, library: Library, service: NoteTransfers, paths: string[]
const request = { type: 'import', source: 'folder', includeSubfolders: true } as const
const pdf = mediaPath('duas-paginas.pdf')
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'folio-transfer-'))
  folder = join(dir, 'Aulas')
  src = join(folder, 'Um.md')
  await mkdir(folder)
  await writeFile(src, '---\ntags: [Curso/Física]\nAutor: Ana\n---\n\n[[Dois]]\n\n![[Livro.pdf]]')
  await writeFile(join(folder, 'Dois.md'), '[Um](Um.md)\n\n[Livro](Livro.pdf)')
  await copyFile(pdf, join(folder, 'Livro.pdf'))
  paths = [folder]
  library = await Library.open(join(dir, 'Perfil'))
  service = new NoteTransfers(library, async () => paths)
})
afterEach(async () => {
  await library.close(false)
  await rm(dir, { recursive: true, force: true })
})

it('invalida prévias, preserva edições na origem e recolhe apenas os anexos do lote que falhou', async () => {
  const before = await library.list()
  const assets = join(library.root, 'assets')
  const pages = join(library.root, 'pages')
  const original = [await readdir(assets), await readdir(pages)]
  const first = (await service.preview(request))!
  const next = (await service.preview(request))!
  await expect(service.finish(first.token, true)).rejects.toThrow('expirou')
  await writeFile(src, 'alterada externamente')
  await expect(service.finish(next.token, true)).rejects.toThrow('mudou')
  expect(await library.list()).toEqual(before)
  expect([await readdir(assets), await readdir(pages)]).toEqual(original)
  expect(await readFile(src, 'utf8')).toBe('alterada externamente')
  await expect(service.finish(next.token, true)).rejects.toThrow('expirou')
})

it('protege a biblioteca de origem, inclusive em referências relativas de uma nota ao lado da biblioteca', async () => {
  paths = [dir]
  await expect(service.preview(request)).rejects.toThrow('fora da biblioteca')
  const local = join(dir, 'Vizinha.md')
  await copyFile(pdf, join(library.root, 'Livro.pdf'))
  await writeFile(local, '[Privado](Perfil/Livro.pdf)')
  paths = [local]
  const preview = await service.preview({ ...request, source: 'files' })
  expect(preview?.assets).toBe(0)
  expect(preview?.warnings[0].message).toContain('Livro.pdf')
})

it('mantém dados, vínculo e PDF ao importar, exportar e reimportar em outra biblioteca', async () => {
  const first = (await service.preview(request))!
  expect(first).toMatchObject({ notes: 2, assets: 1, links: 2 })
  const created = await service.finish(first.token, true)
  if (created?.type !== 'import') throw Error('Falhou a importação')
  const duplicate = (await service.preview(request))!
  expect(duplicate.name).toBe('Aulas (2)')
  expect(duplicate.warnings[0].message).toContain('sem mesclar')
  await service.finish(duplicate.token, false)
  await rename(folder, join(dir, 'Originais'))
  const plan = (await service.preview({ type: 'export', id: created.notebook.id }))!
  paths = [dir]
  expect(await service.finish(plan.token, true)).toEqual({ type: 'export', path: folder })
  await library.close(false)
  library = await Library.open(join(dir, 'Segunda'))
  paths = [folder]
  service = new NoteTransfers(library, async () => paths)
  const incoming = (await service.preview(request))!
  expect(incoming).toMatchObject({ notes: 2, assets: 1, links: 2 })
  await service.finish(incoming.token, true)
  const tree = await library.list()
  const a = tree.find(i => i.name === 'Um')!, b = tree.find(i => i.name === 'Dois')!
  expect((await library.readPage(a.id)).markdown).toContain(noteLink(b.id))
  expect((await library.readPage(b.id)).markdown).toContain(noteLink(a.id))
  expect((await library.headers()).pages[a.id].fields).toContainEqual({ kind: 'text', name: 'Autor', value: 'Ana' })
  const tags = (await library.tags()).tags
  expect(tags.find(t => t.name === 'Física')).toMatchObject({ parentId: tags.find(t => t.name === 'Curso')!.id, pageIds: [a.id] })
  const assets = join(library.root, 'assets')
  const files = (await readdir(assets)).filter(name => name.endsWith('.pdf'))
  expect(files).toHaveLength(1)
  expect(await readFile(join(assets, files[0]))).toEqual(await readFile(pdf))
})

it('não exporta uma versão obsoleta se a nota mudar depois da prévia', async () => {
  const item = await library.create('page', null, 'Manuscrito', 'Antes')
  const plan = (await service.preview({ type: 'export', id: item.id }))!
  await writeFile(join(library.root, 'pages', item.id + '.md'), 'Depois')
  paths = [dir]
  await expect(service.finish(plan.token, true)).rejects.toThrow('mudou')
  expect(await readdir(dir)).not.toContain('Manuscrito')
  expect((await library.readPage(item.id)).markdown).toBe('Depois')
})

it('simplifica HTML com título, lista de tarefas, tabela e links sem conteúdo ativo', () => {
  const text = htmlToMarkdown('<title>Assunto</title><script>ignore</script><h2>Capítulo</h2>' +
    '<ul><li><input type="checkbox" checked>Pronto</li></ul><a href="javascript:ignore">rótulo</a>' +
    '<table><tr><th>Curso</th></tr><tr><td>História</td></tr></table><img src="minha foto.png">')
  expect(text).toContain('title: "Assunto"')
  expect(text).toContain('## Capítulo')
  expect(text).toContain('- [x] Pronto')
  expect(text).toContain('| Curso |\n| --- |\n| História |')
  expect(text).toContain('minha%20foto.png')
  expect(text).toContain('rótulo')
  expect(text).not.toMatch(/ignore|script/)
})
