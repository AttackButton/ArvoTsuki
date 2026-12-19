// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Library } from '../electron/storage'
import { inlineTagIds } from '../electron/inline-tags'
import { tagMatches, tagPath, type TagAction } from '../src/shared/tags'

const mention = (id: string) => '[#Estudos/Revisão](folio-local://tag/' + id + ')'
const richMention = (id: string) => '<span data-notarium-tag="' + id + '">#Estudos/Revisão</span>'

let root: string, lib: Library
async function reopen() {
  await lib.close()
  lib = await Library.open(root)
}
async function apply(action: TagAction) {
  return lib.updateTags((await lib.tags()).revision, action)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-tags-'))
  lib = await Library.open(root)
})
afterEach(async () => {
  await lib.close()
  await rm(root, { recursive: true, force: true })
})

it('impede criar, atribuir ou retirar tags na nota em modo somente leitura e mantém as demais editáveis', async () => {
  const { id: pageId } = await lib.create('page', null, 'Consulta')
  const other = await lib.create('page', null, 'Rascunho')
  const assigned = (await apply({ type: 'create', path: 'A', pageId })).tags[0]
  const before = await apply({ type: 'create', path: 'B' })
  const id = before.tags.find(tag => tag.id !== assigned.id)!.id
  await lib.setPreferences({ readOnlyPageIds: [pageId] })
  await expect(apply({ type: 'create', path: 'Estudos/Leitura', pageId })).rejects.toThrow('somente leitura')
  await expect(apply({ type: 'assign', id, pageId, assigned: true })).rejects.toThrow('somente leitura')
  await expect(apply({ type: 'assign', id: assigned.id, pageId, assigned: false })).rejects.toThrow('somente leitura')
  expect(await lib.tags()).toEqual(before)
  const changed = await apply({ type: 'assign', id, pageId: other.id, assigned: true })
  expect(changed.tags.find(tag => tag.id === id)?.pageIds).toEqual([other.id])
  await lib.setPreferences({ readOnlyPageIds: [] })
  const saved = await apply({ type: 'assign', id, pageId, assigned: true })
  expect(saved.tags.find(tag => tag.id === id)?.pageIds).toContain(pageId)
})

it('mostra as tags e suas contagens por padrão e guarda as duas escolhas separadamente', async () => {
  expect(await lib.preferences()).toMatchObject({ showTagCounts: true, showPageTags: true })
  await lib.setPreferences({ theme: 'light' })
  const file = join(root, 'preferences.json')
  const before = await readFile(file, 'utf8')
  await lib.setPreferences({ showTagCounts: false })
  await expect(lib.setPreferences({ showTagCounts: 1 as never })).rejects.toThrow('showTagCounts')
  await expect(lib.setPreferences({ showPageTags: 'true' as never })).rejects.toThrow('showPageTags')
  await reopen()
  expect(await lib.preferences()).toMatchObject({ showTagCounts: false, showPageTags: true })
  await lib.setPreferences({ showPageTags: false })
  await lib.setPreferences({ showTagCounts: true })
  await reopen()
  expect(await lib.preferences()).toMatchObject({ showTagCounts: true, showPageTags: false })
  expect(await readFile(file, 'utf8')).toBe(before)
  expect(JSON.parse(await readFile(join(root, 'tag-preferences.json'), 'utf8'))).toEqual({ showTagCounts: true, showPageTags: false, typedTags: 'inline' })
  await expect(lib.setPreferences({ typedTags: 'auto' as never })).rejects.toThrow('typedTags')
  await lib.setPreferences({ typedTags: 'header' })
  await reopen()
  expect((await lib.preferences()).typedTags).toBe('header')
})

it('usa fundo neutro em perfis novos e antigos e guarda um estilo de tag para os dois temas', async () => {
  expect((await lib.preferences()).tagStyle).toBe('neutral')
  const general = join(root, 'preferences.json')
  const tags = join(root, 'tag-preferences.json')
  const legacy = { showTagCounts: false, showPageTags: true, typedTags: 'header' }
  await writeFile(general, JSON.stringify({ theme: 'light' }))
  await writeFile(tags, JSON.stringify(legacy))
  await reopen()
  expect(await lib.preferences()).toMatchObject({ ...legacy, theme: 'light', tagStyle: 'neutral' })
  for (const tagStyle of ['colored', 'outlined', 'neutral'] as const) {
    await lib.setPreferences({ tagStyle })
    await expect(lib.setPreferences({ tagStyle: 'unknown' as never })).rejects.toThrow('tagStyle')
    await reopen()
    expect(await lib.preferences()).toMatchObject({ ...legacy, tagStyle })
  }
  expect(await readFile(general, 'utf8')).toBe(JSON.stringify({ theme: 'light' }))
  expect(await readFile(tags, 'utf8')).toBe(JSON.stringify(legacy))
  await lib.setPreferences({ tagStyle: 'colored' })
  await lib.setPreferences({ theme: 'dark' })
  await reopen()
  expect(await lib.preferences()).toMatchObject({ theme: 'dark', tagStyle: 'colored' })
})

it('isola um estilo inválido no disco sem descartar as demais preferências das tags', async () => {
  await lib.setPreferences({ showTagCounts: false, typedTags: 'off' })
  await writeFile(join(root, 'tag-style.json'), JSON.stringify({ tagStyle: 'unknown' }))
  await reopen()
  expect(lib.preferenceWarning).toContain('tag-style.json')
  expect(await lib.preferences()).toMatchObject({ tagStyle: 'neutral', showTagCounts: false, typedTags: 'off' })
})

it('mantém tags por UUID ao mover, renomear e restaurar uma nota e preserva os dados no backup', async () => {
  const folder = await lib.create('notebook', null, 'Biblioteca')
  const note = await lib.create('page', null, 'Aula', 'Meu **texto**')
  const initial = await lib.readPage(note.id)
  const digest = await lib.backupMetadataDigest()
  expect(await lib.tags()).toEqual({ revision: 0, tags: [] })
  const saved = await apply({ type: 'create', path: 'Estudos/Revisão', color: '#ab3267', pageId: note.id })
  expect(saved.tags).toHaveLength(2)
  expect(saved.tags[1]).toMatchObject({ parentId: saved.tags[0].id, color: '#ab3267', pageIds: [note.id] })
  expect(await lib.backupMetadataDigest()).not.toBe(digest)
  await lib.move(note.id, folder.id, 0)
  await lib.rename(note.id, 'Resumo')
  await lib.remove(folder.id)
  await reopen()
  expect(await lib.tags()).toEqual(saved)
  await lib.restore(folder.id, null)
  expect(await lib.readPage(note.id)).toEqual(initial)
  const capture = await lib.captureBackup(new AbortController().signal)
  try {
    await apply({ type: 'assign', id: saved.tags[1].id, pageId: note.id, assigned: false })
    expect((await lib.tags()).tags[1].pageIds).toEqual([])
    const restored = await Library.open(capture.directory)
    try {
      expect(await restored.tags()).toEqual(saved)
      expect(await restored.readPage(note.id)).toEqual(initial)
    } finally { await restored.close() }
  } finally { await capture.dispose() }
})

it('rejeita revisões antigas, ações inválidas e a atribuição a pastas ou notas ausentes ou arquivadas', async () => {
  const notebook = await lib.create('notebook', null, 'Pasta')
  const page = await lib.create('page', null, 'Texto')
  await lib.remove(page.id)
  for (const pageId of [notebook.id, page.id, randomUUID()])
    await expect(apply({ type: 'create', path: 'A/B', pageId })).rejects.toThrow()
  await expect(lib.updateTags(0, { type: 'inexistente' } as never)).rejects.toThrow()
  const a = lib.updateTags(0, { type: 'create', path: 'A' })
  const b = lib.updateTags(0, { type: 'create', path: 'B' })
  const saved = await a
  await expect(b).rejects.toThrow('As tags mudaram')
  await expect(apply({ type: 'assign', id: saved.tags[0].id, pageId: page.id, assigned: true })).rejects.toThrow()
  await reopen()
  expect(await lib.tags()).toEqual(saved)
})

it('limpa somente os vínculos de notas excluídas definitivamente e invalida a prévia anterior', async () => {
  const a = await lib.create('page', null, 'A')
  const b = await lib.create('page', null, 'B')
  const tag = (await apply({ type: 'create', path: 'Em andamento', pageId: a.id })).tags[0]
  const saved = await apply({ type: 'assign', id: tag.id, pageId: b.id, assigned: true })
  await lib.remove(a.id)
  await lib.purgeTrash(a.id)
  const remaining = await lib.tags()
  expect(remaining.revision).toBeGreaterThan(saved.revision)
  expect(remaining.tags[0].pageIds).toEqual([b.id])
  const clean: TagAction = { type: 'delete', ids: [tag.id], unusedOnly: true }
  await expect(apply(clean)).rejects.toThrow()
  await lib.setPreferences({ useTrash: false })
  await lib.removeMany([b.id], false)
  await reopen()
  expect((await lib.tags()).tags[0].pageIds).toEqual([])
  await expect(lib.updateTags(remaining.revision, clean)).rejects.toThrow('As tags mudaram')
  await apply(clean)
  expect((await lib.tags()).tags).toEqual([])
})

it('mescla vínculos repetidos e ramos em uma nova tag sem alterar os documentos', async () => {
  const a = await lib.create('page', null, 'A', 'Um')
  const b = await lib.create('page', null, 'B', 'Dois')
  const first = (await apply({ type: 'create', path: 'Prova', pageId: a.id })).tags[0]
  await apply({ type: 'create', path: 'Prova/Final', pageId: b.id })
  const second = (await apply({ type: 'create', path: 'Provas', pageId: b.id })).tags.at(-1)!
  await apply({ type: 'assign', id: second.id, pageId: a.id, assigned: true })
  const merged = await apply({ type: 'merge', ids: [first.id, second.id], target: { path: 'Estudos/Testes' } })
  const target = merged.tags.find(tag => tag.name === 'Testes')!
  expect(target.pageIds.toSorted()).toEqual([a.id, b.id].toSorted())
  expect(merged.tags.find(tag => tag.name === 'Final')?.parentId).toBe(target.id)
  await reopen()
  expect(await lib.tags()).toEqual(merged)
  await apply({ type: 'delete', ids: merged.tags.map(tag => tag.id) })
  expect((await lib.tags()).tags).toEqual([])
  expect((await lib.readPage(a.id)).markdown).toBe('Um')
  expect((await lib.readPage(b.id)).markdown).toBe('Dois')
})

it('reverte a operação inteira se a escrita no SQLite falhar após mover os vínculos', async () => {
  const note = await lib.create('page', null, 'Aula')
  await apply({ type: 'create', path: 'Prova', pageId: note.id })
  const before = await apply({ type: 'create', path: 'Provas' })
  const db = new DatabaseSync(join(root, 'library.sqlite'))
  try {
    db.exec(`CREATE TRIGGER fail_tags BEFORE UPDATE ON tag_revision
      BEGIN SELECT RAISE(ABORT,'Falha simulada'); END`)
  } finally { db.close() }
  await expect(apply({ type: 'merge', ids: before.tags.map(tag => tag.id), target: { id: before.tags[1].id } }))
    .rejects.toThrow('Falha simulada')
  await reopen()
  expect(await lib.tags()).toEqual(before)
})

it('interpreta tags do Markdown e do HTML rico, excluindo código, metadados, rótulos inválidos e texto literal', () => {
  const [a, b, c, d, excluded] = Array.from({ length: 5 }, () => randomUUID())
  const literal = mention(excluded)
  const span = richMention(excluded)
  const markdown = [
    '---\ntags: ' + literal + '\n---',
    '**' + mention(a) + '** e ' + mention(a),
    'Estudar ' + richMention(b) + ' hoje.',
    '<table><tr><td><p><strong>' + richMention(c) + '</strong></p></td></tr></table>',
    '<p><code>' + richMention(d) + '</code></p>',
    '\\' + literal + ' e #Estudos/Revisão e folio-local://tag/' + excluded,
    '`' + literal + '` e `' + span + '`',
    '~~~md\n' + literal + '\n' + span + '\n~~~',
    '    ' + literal,
    '<script>' + span + '</script>',
    '<pre><code>' + span + '</code></pre>',
    '<!-- ' + span + ' -->',
    literal.replace('#', '') + ' ' + literal.replace(')', ' "título")'),
    '<p>' + span.replace('<span', '<span onclick="alert(1)"') + '</p>',
    '<p>' + literal + '</p>',
  ].join('\n\n')
  expect(inlineTagIds(markdown)).toEqual(new Set([a, b, c, d]))
})

it('conta cada nota uma só vez e conserva separadamente os vínculos manuais e no texto', async () => {
  const notify = lib.onInlineTagsChanged = vi.fn()
  const { id } = (await apply({ type: 'create', path: 'Estudos/Revisão' })).tags[1]
  const source = mention(id) + ' ' + richMention(id)
  const { id: pageId } = await lib.create('page', null, 'Resumo', source)
  const initial = await lib.tags()
  expect(initial.tags[1]).toMatchObject({ pageIds: [pageId], manualPageIds: [], inlinePageIds: [pageId] })
  expect(tagMatches(initial.tags, pageId, [initial.tags[0].id], 'all', true)).toBe(true)
  await expect(apply({ type: 'delete', ids: [id], unusedOnly: true })).rejects.toThrow('em uso')
  const manual = await apply({ type: 'assign', id, pageId, assigned: true })
  expect(manual.tags[1]).toMatchObject({ pageIds: [pageId], manualPageIds: [pageId], inlinePageIds: [pageId] })
  expect((await apply({ type: 'assign', id, pageId, assigned: false })).tags).toEqual(initial.tags)
  expect((await apply({ type: 'create', path: 'Estudos/Revisão', pageId })).tags).toEqual(manual.tags)
  const before = await lib.tags()
  const revision = await lib.savePage(pageId, mention(id), (await lib.readPage(pageId)).revision)
  expect(await lib.tags()).toEqual(before)
  expect(notify).toHaveBeenCalledTimes(1)
  await expect(lib.savePage(pageId, 'Versão inválida', '0'.repeat(64))).rejects.toThrow('mudou')
  expect(await lib.tags()).toEqual(before)
  await lib.savePage(pageId, 'Sem referências', revision)
  expect(notify).toHaveBeenCalledTimes(2)
  const after = await lib.tags()
  expect(after.revision).toBe(before.revision + 1)
  expect(after.tags[1].pageIds).toEqual([pageId])
  expect(after.tags[1]).not.toHaveProperty('manualPageIds')
  expect(after.tags[1]).not.toHaveProperty('inlinePageIds')
  await expect(lib.updateTags(before.revision, { type: 'delete', ids: [id] })).rejects.toThrow('mudaram')
})

it('preserva UUIDs em mesclas sucessivas, no backup e após exclusão mantém só o texto original', async () => {
  const a = (await apply({ type: 'create', path: 'A' })).tags[0]
  const b = (await apply({ type: 'create', path: 'B' })).tags[1]
  const c = (await apply({ type: 'create', path: 'C' })).tags[2]
  const markdown = mention(a.id) + '\n\n<p>' + richMention(b.id) + '</p>'
  const { items: [page] } = await lib.importTree({ items: [{ kind: 'page', name: 'Texto', markdown }] })
  expect((await lib.tags()).tags.map(tag => tag.inlinePageIds)).toEqual([[page.id], [page.id], undefined])
  await apply({ type: 'assign', id: a.id, pageId: page.id, assigned: true })
  await apply({ type: 'merge', ids: [a.id, b.id], target: { id: b.id } })
  const merged = await apply({ type: 'merge', ids: [b.id, c.id], target: { path: 'Final' } })
  const target = merged.tags[0]
  expect(target).toMatchObject({ aliases: [b.id, a.id, c.id], pageIds: [page.id],
    manualPageIds: [page.id], inlinePageIds: [page.id] })
  expect(tagPath(merged.tags, a.id)).toBe('Final')
  await reopen()
  expect(await lib.tags()).toEqual(merged)
  const disk = await lib.readPage(page.id)
  expect(disk.markdown).toBe(markdown)
  await lib.savePage(page.id, mention(a.id), disk.revision)
  expect(await lib.tags()).toEqual(merged)
  const capture = await lib.captureBackup(new AbortController().signal)
  try {
    const restored = await Library.open(capture.directory)
    try {
      expect(await restored.tags()).toEqual(merged)
      expect((await restored.readPage(page.id)).markdown).toBe(mention(a.id))
    } finally { await restored.close() }
  } finally { await capture.dispose() }
  await apply({ type: 'delete', ids: [target.id] })
  const newTag = await apply({ type: 'create', path: 'Final' })
  await reopen()
  expect((await lib.readPage(page.id)).markdown).toBe(mention(a.id))
  expect(await lib.tags()).toEqual(newTag)
})

it('reconcilia edições externas e a Lixeira sem perder referências por falhas temporárias de leitura', async () => {
  const { id } = (await apply({ type: 'create', path: 'A' })).tags[0]
  const page = await lib.create('page', null, 'Resumo')
  const file = join(root, 'pages', page.id + '.md')
  await writeFile(file, mention(id))
  await reopen()
  const indexed = await lib.tags()
  expect(indexed.tags[0].inlinePageIds).toEqual([page.id])
  await writeFile(file, Buffer.from([0xff]))
  await reopen()
  expect(await lib.tags()).toEqual(indexed)
  await writeFile(file, 'Sem referências')
  const notify = lib.onInlineTagsChanged = vi.fn()
  await lib.readPage(page.id)
  expect((await lib.tags()).tags[0].pageIds).toEqual([])
  await lib.remove(page.id)
  await writeFile(join(root, 'trash', page.id + '.md'), mention(id))
  await lib.restore(page.id, null)
  expect(notify).toHaveBeenCalledTimes(2)
  expect((await lib.tags()).tags).toEqual(indexed.tags)
  const both = await apply({ type: 'assign', id, pageId: page.id, assigned: true })
  await lib.remove(page.id)
  await reopen()
  expect(await lib.tags()).toEqual(both)
  await lib.purgeTrash(page.id)
  const clean = await lib.tags()
  expect(clean.revision).toBe(both.revision + 1)
  expect(clean.tags[0].pageIds).toEqual([])
  expect(clean.tags[0]).not.toHaveProperty('inlinePageIds')
})

it('mantém a gravação canônica e repara o índice na reabertura se o SQLite falhar após a troca do arquivo', async () => {
  const first = (await apply({ type: 'create', path: 'A' })).tags[0]
  const second = (await apply({ type: 'create', path: 'B' })).tags[1]
  const page = await lib.create('page', null, 'Resumo', mention(first.id))
  await reopen()
  const before = await lib.tags()
  const { revision } = await lib.readPage(page.id)
  const notify = lib.onInlineTagsChanged = vi.fn()
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const db = new DatabaseSync(join(root, 'library.sqlite'))
  try {
    db.exec(`CREATE TRIGGER fail_index BEFORE UPDATE ON tag_revision
      BEGIN SELECT RAISE(ABORT,'Falha simulada'); END`)
    const next = await lib.savePage(page.id, mention(second.id), revision)
    expect(next).not.toBe(revision)
    expect(log).toHaveBeenCalledOnce()
    expect(notify).not.toHaveBeenCalled()
    expect(await lib.tags()).toEqual(before)
    db.exec('DROP TRIGGER fail_index')
  } finally {
    db.close()
    log.mockRestore()
  }
  await reopen()
  const recovered = await lib.tags()
  expect(recovered.revision).toBe(before.revision + 1)
  expect(recovered.tags.map(tag => tag.pageIds)).toEqual([[], [page.id]])
  expect((await lib.readPage(page.id)).markdown).toBe(mention(second.id))
})
