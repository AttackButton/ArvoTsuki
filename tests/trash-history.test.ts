// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { link, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Library } from '../electron/storage'

vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return { ...fs, link: vi.fn(fs.link) }
})

let root: string
let lib: Library
const undo = async () => lib.undoTrash((await lib.trashHistory()).undo!.token)
const redo = async () => lib.redoTrash((await lib.trashHistory()).redo!.token)

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-trash-history-'))
  lib = await Library.open(root)
})

afterEach(async () => {
  vi.mocked(link).mockReset()
  await lib.close()
  await rm(root, { recursive: true, force: true })
})

it('restaura a seleção inteira em ordem, inclusive subárvores e homônimas de vários cadernos', async () => {
  const first = await lib.create('notebook', null, 'Projetos')
  const second = await lib.create('notebook', null, 'Projetos')
  const a = await lib.create('page', first.id, 'Estudo', 'A')
  await lib.create('page', first.id, 'Entre elas', 'B')
  const folder = await lib.create('notebook', first.id, 'Rascunhos')
  const child = await lib.create('page', folder.id, 'Página', 'texto salvo')
  const c = await lib.create('page', first.id, 'Estudo', 'C')
  await lib.create('page', first.id, 'Depois', 'D')
  const e = await lib.create('page', second.id, 'Exemplo', 'E')
  const original = await lib.list()
  await lib.removeMany([e.id, c.id, child.id, folder.id, a.id], true)
  const batch = (await lib.trashHistory()).undo!
  expect(batch).toMatchObject({ ids: [a.id, folder.id, c.id, e.id], pages: 4, notebooks: 1 })
  const newer = await lib.create('page', first.id, 'Estudo', 'novo')
  const result = await undo()
  expect(result).toMatchObject({ recovered: false, pendingFiles: 0, history: { redo: batch, undoTokens: [] } })
  expect((await lib.list()).filter(item => item.id !== newer.id)).toEqual(original)
  expect((await lib.readPage(child.id)).markdown).toBe('texto salvo')
  expect((await lib.readPage(newer.id)).markdown).toBe('novo')
  expect((await lib.readPage(a.id)).markdown).toBe('A')
  expect((await lib.readPage(c.id)).markdown).toBe('C')
  const again = await redo()
  expect(again.token).not.toBe(batch.token)
  expect(again.history.undo?.token).toBe(again.token)
  await expect(lib.undoTrash(batch.token)).rejects.toThrow('Lixeira')
  expect(await lib.listTrash()).toHaveLength(4)
  await undo()
  expect((await lib.list()).filter(item => item.id !== newer.id)).toEqual(original)
})

it('desfaz várias exclusões na ordem inversa, refaz na ordem original e descarta o histórico ao fechar', async () => {
  const folder = await lib.create('notebook', null, 'Pasta')
  const a = await lib.create('page', folder.id, 'A')
  await lib.create('page', folder.id, 'B')
  const before = await lib.list()
  await lib.remove(a.id)
  await lib.remove(folder.id)
  const after = await lib.list()
  const parent = await undo()
  expect(parent.history.itemCount).toBe(1)
  expect((await undo()).history.itemCount).toBe(0)
  expect(await lib.list()).toEqual(before)
  await expect(lib.redoTrash(parent.token)).rejects.toThrow('refazer')
  expect((await redo()).ids).toEqual([a.id])
  expect(await redo()).toMatchObject({ ids: [folder.id], history: { itemCount: 3 } })
  expect(await lib.list()).toEqual(after)
  await lib.close()
  lib = await Library.open(root)
  expect(await lib.trashHistory()).toEqual({ itemCount: 3, undoTokens: [] })
  expect(await lib.listTrash()).toHaveLength(2)
})

it('desfaz o aviso específico de um lote anterior e usa Recuperados apenas para o pai ausente', async () => {
  const folder = await lib.create('notebook', null, 'Pasta')
  const a = await lib.create('page', folder.id, 'A')
  const b = await lib.create('page', null, 'B')
  await lib.removeMany([a.id, b.id], true)
  const old = (await lib.trashHistory()).undo!
  await lib.remove(folder.id)
  const latest = (await lib.trashHistory()).undo!
  expect(await lib.undoTrash(old.token)).toMatchObject({ recovered: true,
    history: { undo: latest, undoTokens: [latest.token] } })
  const items = await lib.list()
  const recovered = items.find(item => item.name === 'Recuperados')!
  expect(items.find(item => item.id === a.id)?.parentId).toBe(recovered.id)
  expect(items.find(item => item.id === b.id)).toEqual(b)
  expect((await lib.listTrash()).map(item => item.id)).toEqual([folder.id])
})

it('mantém o ramo que ainda cabe no destino e envia apenas o que excede a profundidade para Recuperados', async () => {
  const old = await lib.create('notebook', null, 'Antigo')
  const child = await lib.create('notebook', old.id, 'Pasta')
  const note = await lib.create('page', old.id, 'Nota')
  await lib.removeMany([child.id, note.id], true)
  let deep = await lib.create('notebook', null, 'Primeiro')
  for (let i = 2; i <= 9; i++) deep = await lib.create('notebook', deep.id, String(i))
  await lib.move(old.id, deep.id, 0)
  expect((await undo()).recovered).toBe(true)
  const items = await lib.list()
  const recovered = items.find(item => item.name === 'Recuperados')!
  expect(items.find(item => item.id === child.id)?.parentId).toBe(recovered.id)
  expect(items.find(item => item.id === note.id)?.parentId).toBe(old.id)
})

it.each(['restore', 'purge'])('invalida o lote todo ao tratar uma raiz manualmente com %s', async action => {
  const a = await lib.create('page', null, 'A')
  const b = await lib.create('page', null, 'B')
  await lib.removeMany([a.id, b.id], true)
  const token = (await lib.trashHistory()).undo!.token
  if (action === 'restore') await lib.restore(a.id, null)
  else await lib.purgeTrash(a.id)
  await expect(lib.undoTrash(token)).rejects.toThrow('Lixeira')
  expect(await lib.trashHistory()).toMatchObject({ itemCount: 1, undoTokens: [] })
  expect((await lib.listTrash()).map(item => item.id)).toEqual([b.id])
})

it('a Lixeira desativada permite recuperar o que sobrou, sem refazer ou registrar exclusões permanentes', async () => {
  const a = await lib.create('page', null, 'A')
  const b = await lib.create('page', null, 'B')
  await lib.remove(a.id)
  await lib.setPreferences({ useTrash: false })
  expect((await lib.trashHistory()).itemCount).toBe(1)
  const result = await undo()
  expect(result.history.redo).toBeUndefined()
  await expect(lib.redoTrash(result.token)).rejects.toThrow('desativada')
  await lib.removeMany([b.id], false)
  await lib.setPreferences({ useTrash: true })
  expect(await lib.trashHistory()).toEqual({ itemCount: 0, undoTokens: [] })
  expect(await lib.list()).toContainEqual(a)
  expect(await lib.listTrash()).toEqual([])
})

it.each(['novo filho', 'nome', 'conteúdo', 'destino', 'arquivo externo', 'cabeçalho', 'tag'])(
  'refazer rejeita mudanças no grupo sem apagar nem a parte intacta (%s)', async change => {
    const folder = await lib.create('notebook', null, 'Pasta')
    const child = await lib.create('page', folder.id, 'A', 'antes')
    const other = await lib.create('page', null, 'B', 'salvo')
    await lib.removeMany([folder.id, other.id], true)
    await undo()
    if (change === 'novo filho') await lib.create('page', folder.id, 'Outro')
    if (change === 'nome') await lib.rename(child.id, 'Novo nome')
    if (change === 'conteúdo') await lib.savePage(child.id, 'depois', (await lib.readPage(child.id)).revision)
    if (change === 'destino') await lib.move(child.id, null, 0)
    if (change === 'arquivo externo') await writeFile(join(root, 'pages', child.id + '.md'), 'mudou no disco')
    if (change === 'cabeçalho') await lib.updateHeaders((await lib.headers()).revision, {
      type: 'page', pageId: child.id, layout: { fields: [{ kind: 'text', name: 'Assunto', value: 'Revisão' }] },
    })
    if (change === 'tag') await lib.updateTags((await lib.tags()).revision, {
      type: 'create', path: 'Estudar', pageId: child.id,
    })
    const expected = await lib.list()
    await expect(redo()).rejects.toThrow('mudaram')
    expect((await lib.trashHistory()).redo).toBeUndefined()
    expect(await lib.list()).toEqual(expected)
    expect(await lib.listTrash()).toEqual([])
    expect((await lib.readPage(other.id)).markdown).toBe('salvo')
  })

it('reverte as transferências de todas as raízes se uma delas falhar, e permite repetir o mesmo aviso', async () => {
  const a = await lib.create('page', null, 'A', 'primeira')
  const b = await lib.create('page', null, 'B', 'segunda')
  await lib.removeMany([a.id, b.id], true)
  const token = (await lib.trashHistory()).undo!.token
  const original = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  vi.mocked(link).mockImplementationOnce(original.link).mockRejectedValueOnce(Error('arquivo ocupado'))
  await expect(lib.undoTrash(token)).rejects.toThrow('arquivo ocupado')
  expect(await lib.listTrash()).toHaveLength(2)
  expect(await readFile(join(root, 'trash', a.id + '.md'), 'utf8')).toBe('primeira')
  expect(await readFile(join(root, 'trash', b.id + '.md'), 'utf8')).toBe('segunda')
  await expect(lib.readPage(a.id)).rejects.toThrow('inexistente')
  await expect(lib.readPage(b.id)).rejects.toThrow('inexistente')
  const results = await Promise.allSettled([lib.undoTrash(token), lib.undoTrash(token)])
  expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected'])
  expect(await lib.listTrash()).toEqual([])
})
