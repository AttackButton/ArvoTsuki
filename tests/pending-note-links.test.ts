// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Library } from '../electron/storage'
import { noteLink } from '../src/shared/note-link'

let root: string, lib: Library, sourceId: string, notebookId: string
const pending = async () => (await lib.preferences()).pendingNoteLinks
const pagePath = (id: string) => join(root, 'pages', id + '.md')
const reopen = async () => {
  await lib.close()
  lib = await Library.open(root)
}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-pending-links-'))
  lib = await Library.open(root)
  notebookId = (await lib.create('notebook', null, 'Aulas')).id
  sourceId = (await lib.create('page', notebookId, 'Anotações')).id
})
afterEach(async () => {
  await lib.close()
  await rm(root, { recursive: true, force: true })
})

it('reserva um UUID por título sem criar página e recusa homônimos ambíguos', async () => {
  const before = await lib.list()
  const [first, second] = await Promise.all([lib.reserveNoteLink('  Álgebra '), lib.reserveNoteLink('A\u0301lgebra')])
  expect(first).toEqual(second)
  expect(first.name).toBe('Álgebra')
  expect(await lib.list()).toEqual(before)
  await expect(readFile(pagePath(first.id))).rejects.toMatchObject({ code: 'ENOENT' })
  expect((await lib.reserveNoteLink('álgebra')).id).not.toBe(first.id)
  expect((await lib.reserveNoteLink('Algebra')).id).not.toBe(first.id)
  await expect(lib.reserveNoteLink('')).rejects.toThrow('nome')
  await expect(lib.reserveNoteLink('a\nb')).rejects.toThrow('nome')
  expect(await lib.reserveNoteLink('Anotações')).toEqual({ id: sourceId, name: 'Anotações' })
  await lib.create('page', null, 'Anotações')
  await expect(lib.reserveNoteLink('Anotações')).rejects.toThrow('caminho')
})

it('cria apenas uma vez no fim do caderno da origem, mesmo após a origem mudar e o app reiniciar', async () => {
  const target = await lib.reserveNoteLink('Próxima aula')
  const newFolder = await lib.create('notebook', null, 'Novo caderno')
  await lib.move(sourceId, newFolder.id, 0)
  await lib.create('notebook', newFolder.id, 'Material')
  await reopen()
  expect(await pending()).toEqual({ [target.id]: target.name })
  const [created, again] = await Promise.all([
    lib.createLinkedNote(target.id, sourceId), lib.createLinkedNote(target.id, sourceId),
  ])
  expect(created).toEqual({ ...target, kind: 'page', parentId: newFolder.id, position: 2 })
  expect(again).toEqual(created)
  expect((await lib.list()).filter(item => item.id === target.id)).toHaveLength(1)
  expect((await lib.readPage(target.id)).markdown).toBe('')
  expect(await pending()).toEqual({})
  await lib.rename(target.id, 'Título alterado')
  expect((await lib.createLinkedNote(target.id, sourceId)).name).toBe('Título alterado')
})

it.each([false, true])('insere após a origem e conserva posições contíguas, na raiz %s', async rootLevel => {
  const parent = rootLevel ? null : notebookId
  if (rootLevel) await lib.move(sourceId, null, 0)
  await lib.create('notebook', parent, 'Revisão')
  await lib.create('page', parent, 'Outra aula')
  const siblings = async () => (await lib.list()).filter(item => item.parentId === parent)
  const ids = (await siblings()).map(item => item.id)
  const target = await lib.reserveNoteLink('Logo abaixo')
  await lib.setPreferences({ linkNoteFolder: 'after' })
  await reopen()
  const created = await lib.createLinkedNote(target.id, sourceId)
  expect(created).toMatchObject({ parentId: parent, position: 1 })
  ids.splice(1, 0, target.id)
  expect((await siblings()).map(item => item.id)).toEqual(ids)
  expect((await siblings()).map(item => item.position)).toEqual(ids.map((_, i) => i))
})

it('pede confirmação por padrão e lembra a escolha sem alterar o destino salvo por versões anteriores', async () => {
  expect((await lib.preferences()).confirmPendingNoteCreation).toBe(true)
  const folder = join(root, 'link-note-folder.json')
  const legacy = JSON.stringify({ linkNoteFolder: 'after' })
  await writeFile(folder, legacy)
  await reopen()
  expect(await lib.preferences()).toMatchObject({ linkNoteFolder: 'after', confirmPendingNoteCreation: true })
  await expect(lib.setPreferences({ confirmPendingNoteCreation: 'false' as never })).rejects.toThrow('confirmPendingNoteCreation')
  await lib.setPreferences({ confirmPendingNoteCreation: false, theme: 'light' })
  expect(await readFile(folder, 'utf8')).toBe(legacy)
  expect(JSON.parse(await readFile(join(root, 'preferences.json'), 'utf8'))).not.toHaveProperty('confirmPendingNoteCreation')
  expect(JSON.parse(await readFile(join(root, 'pending-link-confirmation.json'), 'utf8'))).toEqual({ confirmPendingNoteCreation: false })
  await reopen()
  expect(await lib.preferences()).toMatchObject({ linkNoteFolder: 'after', confirmPendingNoteCreation: false })
})

it('usa caderno fixo por UUID ou raiz e retorna ao caderno de origem se o destino sair da árvore', async () => {
  const custom = await lib.create('notebook', null, 'Caixa de entrada')
  await expect(lib.setPreferences({ linkNoteFolder: '../pasta' })).rejects.toThrow('linkNoteFolder')
  await lib.setPreferences({ linkNoteFolder: custom.id, theme: 'light' })
  const path = join(root, 'link-note-folder.json')
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ linkNoteFolder: custom.id })
  expect(JSON.parse(await readFile(join(root, 'preferences.json'), 'utf8'))).not.toHaveProperty('linkNoteFolder')
  await lib.rename(custom.id, 'Entrada')
  await reopen()
  const create = async (name: string) => lib.createLinkedNote((await lib.reserveNoteLink(name)).id, sourceId)
  expect((await create('X')).parentId).toBe(custom.id)
  await lib.remove(custom.id)
  expect((await create('Y')).parentId).toBe(notebookId)
  await lib.restore(custom.id, null)
  expect((await create('Z')).parentId).toBe(custom.id)
  await lib.setPreferences({ linkNoteFolder: 'root' })
  expect((await create('Raiz')).parentId).toBeNull()
})

it('uma criação manual realiza a reserva pelo título e preserva o texto da página', async () => {
  const target = await lib.reserveNoteLink('Manual')
  await lib.create('notebook', null, target.name)
  const page = await lib.create('page', null, target.name, '# Original')
  expect(page.id).toBe(target.id)
  expect(await pending()).toEqual({})
  expect(await lib.createLinkedNote(target.id, sourceId)).toEqual(page)
  expect((await lib.readPage(target.id)).markdown).toBe('# Original')
})

it('rejeita IDs sem reserva e ignora mapas antigos ou forjados ao salvar as preferências', async () => {
  const fakeId = randomUUID()
  const target = await lib.reserveNoteLink('Real')
  const stale = await lib.preferences()
  await lib.setPreferences({ ...stale, pendingNoteLinks: { [fakeId]: 'Falsa' } })
  expect(await pending()).toEqual({ [target.id]: target.name })
  await expect(lib.createLinkedNote(fakeId, sourceId)).rejects.toThrow('pendente')
  await expect(lib.createLinkedNote(target.id, notebookId)).rejects.toThrow('origem')
  await lib.createLinkedNote(target.id, sourceId)
  await lib.remove(target.id)
  await expect(lib.createLinkedNote(target.id, sourceId)).rejects.toThrow('Lixeira')
  await lib.purgeTrash(target.id)
  await lib.setPreferences(stale)
  expect(JSON.parse(await readFile(join(root, 'preferences.json'), 'utf8'))).not.toHaveProperty('pendingNoteLinks')
  await reopen()
  expect(await pending()).toEqual({})
  await expect(lib.createLinkedNote(target.id, sourceId)).rejects.toThrow('pendente')
  expect((await lib.reserveNoteLink(target.name)).id).not.toBe(target.id)
})

it('jamais sobrescreve arquivos da biblioteca ou da Lixeira com o UUID reservado', async () => {
  const target = await lib.reserveNoteLink('Conflito')
  const before = await lib.list()
  for (const directory of ['pages', 'trash']) {
    const path = join(root, directory, target.id + '.md')
    await writeFile(path, 'Conteúdo externo')
    await expect(lib.createLinkedNote(target.id, sourceId)).rejects.toThrow()
    await expect(lib.create('page', null, target.name)).rejects.toThrow()
    expect(await readFile(path, 'utf8')).toBe('Conteúdo externo')
    expect(await lib.list()).toEqual(before)
    expect(await pending()).toEqual({ [target.id]: target.name })
    await unlink(path)
  }
  await lib.createLinkedNote(target.id, sourceId)
})

it('um arquivo legado recuperado na Lixeira invalida a reserva mesmo após a exclusão definitiva', async () => {
  const target = await lib.reserveNoteLink('Nota de outro backup')
  await writeFile(join(root, 'trash', target.id + '.md'), 'Origem desconhecida')
  await reopen()
  expect(await pending()).toEqual({})
  expect(await lib.listTrash()).toMatchObject([{ id: target.id }])
  await lib.purgeTrash(target.id)
  await expect(lib.createLinkedNote(target.id, sourceId)).rejects.toThrow('pendente')
})

it('reverte a reserva, a posição dos irmãos e o arquivo novo em caso de falha da transação', async () => {
  await lib.setPreferences({ linkNoteFolder: 'after' })
  await lib.create('page', notebookId, 'Outra nota')
  const before = await lib.list()
  const target = await lib.reserveNoteLink('Falha')
  const db = new DatabaseSync(join(root, 'library.sqlite'))
  try {
    db.exec("CREATE TRIGGER fail_note BEFORE INSERT ON items BEGIN SELECT RAISE(ABORT, 'falha'); END;")
    await expect(lib.createLinkedNote(target.id, sourceId)).rejects.toThrow('falha')
    db.exec('DROP TRIGGER fail_note')
  } finally { db.close() }
  expect(await lib.list()).toEqual(before)
  expect(await pending()).toEqual({ [target.id]: target.name })
  await expect(readFile(pagePath(target.id))).rejects.toMatchObject({ code: 'ENOENT' })
  expect((await lib.createLinkedNote(target.id, sourceId)).position).toBe(1)
})

it('consulta a nota pelo UUID e conserva os títulos anteriores ao mover, reabrir e restaurar um grupo', async () => {
  const group = await lib.create('notebook', notebookId, 'Matemática')
  const sub = await lib.create('notebook', group.id, 'Geometria')
  const page = await lib.create('page', null, 'Aula 1')
  await lib.rename(page.id, 'Formas')
  await lib.rename(page.id, 'Exercícios')
  await lib.rename(page.id, 'Exercícios')
  await lib.move(page.id, sub.id, 0)
  const namesake = await lib.create('page', null, page.name)
  expect(await lib.linkTargetInfo(namesake.id)).toEqual({ state: 'active', item: namesake, previousNames: [] })
  const removedFirst = await lib.create('page', sub.id, 'Outro grupo')
  await lib.remove(removedFirst.id)
  await lib.remove(group.id)
  await lib.rename(notebookId, 'Nome alterado depois da exclusão')
  await reopen()
  const entries = await lib.listTrash()
  const entry = entries.find(row => row.id === group.id)!
  expect(new Set(entry.memberIds)).toEqual(new Set([group.id, sub.id, page.id]))
  expect(await lib.linkTargetInfo(page.id)).toEqual({
    state: 'trash', item: { ...page, name: 'Exercícios', parentId: sub.id, position: 0 }, entry,
    path: 'Aulas / Matemática / Geometria / Exercícios',
  })
  expect(await lib.linkTargetInfo(removedFirst.id)).toMatchObject({
    state: 'trash', entry: { id: removedFirst.id, parentEntryId: group.id, memberIds: [removedFirst.id] },
    path: 'Aulas / Matemática / Geometria / Outro grupo',
  })
  await lib.restore(group.id, notebookId)
  expect(await lib.linkTargetInfo(page.id.toUpperCase())).toMatchObject({
    state: 'active', item: { id: page.id, name: 'Exercícios' }, previousNames: ['Formas', 'Aula 1'],
  })
  await lib.rename(page.id, page.name)
  expect(await lib.linkTargetInfo(page.id)).toMatchObject({ previousNames: ['Exercícios', 'Formas'] })
})

it.each([true, false])('descarta o histórico de nomes ao excluir de vez, com Lixeira %s', async useTrash => {
  await lib.rename(sourceId, 'Revisão')
  await lib.setPreferences({ useTrash })
  await lib.removeMany([notebookId], useTrash)
  if (useTrash) await lib.purgeTrash(notebookId)
  expect(await lib.linkTargetInfo(sourceId)).toEqual({ state: 'missing' })
  const db = new DatabaseSync(join(root, 'library.sqlite'), { readOnly: true })
  try {
    expect(db.prepare('SELECT name FROM previous_page_names WHERE pageId=?').all(sourceId)).toEqual([])
  } finally { db.close() }
})

it('revalida o destino e a origem antes de criar substituta e conserva reservas de outros links', async () => {
  const missingId = randomUUID()
  const target = await lib.reserveNoteLink('Álgebra')
  expect(await lib.linkTargetInfo(target.id)).toEqual({ state: 'pending', name: target.name })
  const replacement = (id: string, name = 'Outra nota') => lib.createReplacementNote(id, sourceId, name)
  await expect(lib.linkTargetInfo('inválido')).rejects.toThrow('inválido')
  await expect(replacement('inválido')).rejects.toThrow('inválido')
  await expect(replacement(target.id)).rejects.toThrow('destino')
  await expect(replacement(missingId, ' A\u0301lgebra ')).rejects.toThrow('reserva')
  await expect(replacement(missingId, '')).rejects.toThrow('nome')
  await expect(lib.createReplacementNote(missingId, notebookId, 'X')).rejects.toThrow('origem')
  expect(await pending()).toEqual({ [target.id]: target.name })
  await lib.createLinkedNote(target.id, sourceId)
  await lib.remove(target.id)
  await expect(replacement(target.id)).rejects.toThrow('Lixeira')
  await lib.restore(target.id, notebookId)
  await expect(replacement(target.id)).rejects.toThrow('destino')
  expect((await lib.list()).some(item => item.name === 'Outra nota')).toBe(false)
})

it('cria a substituta com UUID próprio, respeita a posição após a origem e não desvia outras citações', async () => {
  const old = await lib.create('page', null, 'Aula')
  const markdown = '[Rótulo](' + noteLink(old.id) + ')'
  await lib.savePage(sourceId, markdown, (await lib.readPage(sourceId)).revision)
  await lib.remove(old.id)
  await lib.purgeTrash(old.id)
  const sibling = await lib.create('page', notebookId, 'Outra nota')
  const namesake = await lib.create('page', null, old.name)
  await lib.setPreferences({ linkNoteFolder: 'after' })
  await reopen()
  const replacement = await lib.createReplacementNote(old.id, sourceId, old.name)
  expect(replacement).toMatchObject({ name: old.name, parentId: notebookId, position: 1 })
  expect([old.id, namesake.id]).not.toContain(replacement.id)
  expect((await lib.list()).find(item => item.id === sibling.id)?.position).toBe(2)
  expect((await lib.readPage(sourceId)).markdown).toBe(markdown)
  expect(await lib.linkTargetInfo(old.id)).toEqual({ state: 'missing' })
  const custom = await lib.create('notebook', null, 'Caixa de entrada')
  await lib.setPreferences({ linkNoteFolder: custom.id })
  expect((await lib.createReplacementNote(randomUUID(), sourceId, 'Outra')).parentId).toBe(custom.id)
})

it('o backup inclui os links ainda pendentes e a pasta de destino', async () => {
  const digest = await lib.backupMetadataDigest()
  const target = await lib.reserveNoteLink('No backup')
  expect(await lib.backupMetadataDigest()).not.toBe(digest)
  const markdown = '[Ver mais](' + noteLink(target.id) + ')'
  await lib.savePage(sourceId, markdown, (await lib.readPage(sourceId)).revision)
  await lib.setPreferences({ linkNoteFolder: 'root' })
  const backup = await lib.captureBackup(new AbortController().signal)
  try {
    const restored = await Library.open(backup.directory)
    try {
      expect(await restored.preferences()).toMatchObject({
        linkNoteFolder: 'root', pendingNoteLinks: { [target.id]: target.name },
      })
      expect(await restored.createLinkedNote(target.id, sourceId)).toMatchObject({ ...target, parentId: null })
      expect((await restored.readPage(sourceId)).markdown).toBe(markdown)
    } finally { await restored.close() }
  } finally { await backup.dispose() }
  expect(await pending()).toEqual({ [target.id]: target.name })
})
