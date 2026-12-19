// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, readdir, rename, rm, stat, unlink, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Library } from '../electron/storage'

vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return { ...fs, rename: vi.fn(fs.rename) }
})

let lib: Library, root: string, id: string, file: string, directory: string
const copies = async () => (await readdir(directory)).map(name => join(directory, name))
const restart = async (interactive = false) => {
  await lib.close(interactive)
  lib = await Library.open(root)
}
const save = async (body: string) => lib.savePage(id, body, (await lib.readPage(id)).revision)
const blank = '<p></p>\n'

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-recovery-'))
  lib = await Library.open(root)
  const folder = await lib.create('notebook', null, 'Estudos')
  id = (await lib.create('page', folder.id, 'Exercícios', 'Original\n')).id
  file = join(root, 'pages', id + '.md')
  directory = join(root, 'pages', '.recovery')
})
afterEach(async () => {
  await lib.close()
  await rm(root, { recursive: true, force: true })
})

it('grava o rascunho uma vez, reaproveita seu arquivo no salvamento e não o oferece ao reiniciar', async () => {
  const original = await lib.readPage(id)
  await lib.checkpointPage(id, 'A', original.revision)
  await lib.checkpointPage(id, 'AB', original.revision)
  const files = await copies()
  expect(files).toHaveLength(1)
  const draft = await stat(files[0])
  if (process.platform !== 'win32') expect(draft.mode & 0o777).toBe(0o600)
  expect(await lib.readPage(id)).toEqual(original)
  await lib.savePage(id, 'AB', original.revision)
  expect((await stat(file)).ino).toBe(draft.ino)
  expect(await copies()).toEqual([])
  await restart()
  expect(await lib.listRecoveries()).toEqual([])
  expect((await lib.readPage(id)).markdown).toBe('AB')
})

it('uma gravação interrompida continua recuperável após uma gravação independente e falha de restauração', async () => {
  const old = await lib.readPage(id)
  const content = 'Última edição ![Figura](../assets/figura.png)\n'
  vi.mocked(rename).mockRejectedValueOnce(Error('destino ocupado'))
  await expect(lib.savePage(id, content, old.revision)).rejects.toThrow('destino ocupado')
  expect(await lib.readPage(id)).toEqual(old)
  await restart()
  const [entry] = await lib.listRecoveries()
  expect(entry).toMatchObject({ pageId: id, reason: 'pending', prompt: true, path: 'Estudos', name: 'Exercícios' })
  await save('Uma edição independente')
  vi.mocked(rename).mockRejectedValueOnce(Error('disco cheio'))
  await expect(lib.restoreRecovery(entry.id)).rejects.toThrow('disco cheio')
  expect(await lib.readRecovery(entry.id)).toBe(content)
  const copy = await lib.restoreRecovery(entry.id)
  expect(copy.id).not.toBe(id)
  expect(copy.name).toBe('Exercícios (recuperada)')
  expect((await lib.readPage(copy.id)).markdown).toBe(content)
  expect((await lib.readPage(id)).markdown).toBe('Uma edição independente')
  await expect(lib.restoreRecovery(entry.id)).rejects.toThrow()
  expect(await copies()).toEqual([])
})

it('protege a edição mais recente antes da limpeza, conserva apenas a última e dispensa a oferta após fechar normalmente', async () => {
  const original = await lib.readPage(id)
  await lib.protectPage(id, 'Trecho ainda em edição', original.revision)
  await save(blank)
  const [entry] = await lib.listRecoveries()
  expect(await lib.readRecovery(entry.id)).toBe('Trecho ainda em edição')
  await save('Substituição')
  await save(blank)
  await restart(true)
  const entries = await lib.listRecoveries()
  expect(entries).toMatchObject([{ pageId: id, reason: 'cleared', prompt: false }])
  expect(await lib.readRecovery(entries[0].id)).toBe('Substituição')
  await expect(lib.discardRecovery(entry.id)).rejects.toThrow()
  expect(await copies()).toHaveLength(1)
  await save('Substituição')
  expect(await lib.listRecoveries()).toEqual([])
})

it('uma limpeza que passa pelo Main sem editor preserva o original antes do rename', async () => {
  await save(blank)
  await restart()
  const [entry] = await lib.listRecoveries()
  expect(entry).toMatchObject({ pageId: id, reason: 'cleared', prompt: true })
  expect(await lib.readRecovery(entry.id)).toBe('Original\n')
  await lib.discardRecovery(entry.id)
  expect((await lib.readPage(id)).markdown).toBe(blank)
  expect(await copies()).toEqual([])
})

it('uma substituição em lote verifica a revisão e mantém uma só versão prévia por sete dias', async () => {
  const original = await lib.readPage(id)
  const first = await lib.savePage(id, 'Primeiro lote', original.revision, true)
  await expect(lib.savePage(id, 'Desatualizado', original.revision, true)).rejects.toThrow('mudou no disco')
  const [entry] = await lib.listRecoveries()
  expect(entry).toMatchObject({ reason: 'changed', prompt: false })
  expect(await lib.readRecovery(entry.id)).toBe(original.markdown)
  await lib.savePage(id, 'Segundo lote', first, true)
  await restart()
  const updated = await lib.listRecoveries()
  expect(updated).toMatchObject([{ reason: 'changed', prompt: false }])
  expect(await lib.readRecovery(updated[0].id)).toBe('Primeiro lote')
  const expired = new Date(Date.now() - 8 * 86400_000)
  for (const path of await copies()) await utimes(path, expired, expired)
  await restart()
  expect(await copies()).toEqual([])
  expect((await lib.readPage(id)).markdown).toBe('Segundo lote')
})

it('impede a alteração em lote quando o original não pode ser protegido', async () => {
  const original = await lib.readPage(id)
  const offline = directory + '-offline'
  await rename(directory, offline)
  try {
    await expect(lib.savePage(id, 'Substituição', original.revision, true)).rejects.toThrow()
    expect(await lib.readPage(id)).toEqual(original)
  } finally { await rename(offline, directory) }
  await lib.savePage(id, 'Substituição', original.revision, true)
  expect((await lib.readPage(id)).markdown).toBe('Substituição')
  const [entry] = await lib.listRecoveries()
  expect(await lib.readRecovery(entry.id)).toBe(original.markdown)
})

it('expira a cópia da limpeza aos sete dias mas preserva uma edição não confirmada', async () => {
  await save(blank)
  await lib.checkpointPage(id, 'Edição pendente', (await lib.readPage(id)).revision)
  const old = new Date(Date.now() - 8 * 86400_000)
  for (const path of await copies()) await utimes(path, old, old)
  await restart()
  const entries = await lib.listRecoveries()
  expect(entries).toMatchObject([{ reason: 'pending', prompt: true }])
  expect(await lib.readRecovery(entries[0].id)).toBe('Edição pendente')
  expect(await copies()).toHaveLength(1)
})

it('não grava o conteúdo adulterado de uma cópia, nem oferece arquivos truncados', async () => {
  const { revision } = await lib.readPage(id)
  await lib.checkpointPage(id, 'Completo', revision)
  const [entry] = await lib.listRecoveries()
  const [draft] = await copies()
  await writeFile(draft, 'Compl')
  await expect(lib.restoreRecovery(entry.id)).rejects.toThrow('incompleta')
  await expect(lib.readRecovery('../../library.sqlite')).rejects.toThrow()
  await expect(lib.discardRecovery('../' + entry.id)).rejects.toThrow()
  await lib.savePage(id, 'Completo', revision)
  expect((await lib.readPage(id)).markdown).toBe('Completo')
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try { await restart() } finally { warning.mockRestore() }
  expect(await lib.listRecoveries()).toEqual([])
  expect(await readFile(draft, 'utf8')).toBe('Compl')
})

it('uma nota removida não é ressuscitada e o expurgo remove suas cópias junto com ela', async () => {
  await save(blank)
  await lib.checkpointPage(id, 'Em andamento', (await lib.readPage(id)).revision)
  const entries = await lib.listRecoveries()
  expect(entries).toHaveLength(2)
  await lib.removeMany([id], true)
  expect(await lib.listRecoveries()).toEqual([])
  await expect(lib.restoreRecovery(entries[0].id)).rejects.toThrow()
  await lib.purgeTrash(id)
  expect(await copies()).toEqual([])
  await restart()
  expect(await lib.listRecoveries()).toEqual([])
})

it('um arquivo externo ausente ou inválido não impede a recuperação em outra página', async () => {
  const { revision } = await lib.readPage(id)
  await unlink(file)
  await expect(lib.savePage(id, 'Rascunho', revision)).rejects.toThrow()
  await restart()
  const [entry] = await lib.listRecoveries()
  expect(entry.prompt).toBe(true)
  const copy = await lib.restoreRecovery(entry.id)
  expect((await lib.readPage(copy.id)).markdown).toBe('Rascunho')
  await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' })
})

it('a cópia não duplica o cabeçalho de data e preserva o conteúdo original com metadados', async () => {
  await lib.setPreferences({ includePageDateInMarkdown: true })
  const body = '---\nassunto: lei\n---\n\nTexto\n'
  await save(body)
  await save(blank)
  await restart()
  const [entry] = await lib.listRecoveries()
  expect(await lib.readRecovery(entry.id)).toBe(body)
  const copy = await lib.restoreRecovery(entry.id)
  expect((await lib.readPage(copy.id)).markdown).toBe(body)
  const bytes = await readFile(join(root, 'pages', copy.id + '.md'), 'utf8')
  expect(bytes.match(/notarium:created-at/g)).toHaveLength(1)
})
