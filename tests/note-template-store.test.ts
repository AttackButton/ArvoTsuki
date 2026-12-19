// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Library } from '../electron/storage'
import { builtinNoteTemplates, type NoteTemplate, type NoteTemplateAction } from '../src/shared/note-templates'

let root: string, lib: Library
const template: NoteTemplate = {
  id: randomUUID(), name: 'Lição', tagIds: [],
  markdown: '## Resumo\n\n- **Item**\n    - Exemplo\n\n| Autor | Obra |\n| --- | --- |\n| A | B |\n',
  header: { fields: [{ kind: 'name' }, { kind: 'tags' }, { kind: 'text', name: 'Matéria', value: 'História' }] },
}
const builtin = builtinNoteTemplates[0]

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-note-templates-'))
  lib = await Library.open(root)
})
afterEach(async () => {
  await lib.close()
  await rm(root, { recursive: true, force: true })
})
async function reopen() {
  await lib.close()
  lib = await Library.open(root)
}
async function apply(action: NoteTemplateAction) {
  return lib.updateNoteTemplates((await lib.noteTemplates()).revision, action)
}

it('cria cópias independentes, preenche a reserva de link e conserva formatação, cabeçalho e ordem', async () => {
  const book = await lib.create('notebook', null, 'Estudos')
  const original = await lib.create('page', book.id, 'Fonte', template.markdown)
  const source = await lib.readPage(original.id)
  const pending = await lib.reserveNoteLink('Cópia')
  await apply({ type: 'save', template })
  const catalog = await apply({ type: 'defaults', notebookId: book.id, localId: template.id, globalId: builtin.id })
  const a = await lib.createFromTemplate(book.id, pending.name, template.id, catalog.revision)
  const b = await lib.createFromTemplate(book.id, 'Outra', template.id, catalog.revision)
  expect(a.id).toBe(pending.id)
  expect((await lib.preferences()).pendingNoteLinks).not.toHaveProperty(a.id)
  expect([a.position, b.position]).toEqual([1, 2])
  expect((await lib.headers()).pages).toMatchObject({ [a.id]: template.header, [b.id]: template.header })
  const edited = await lib.readPage(a.id)
  await lib.savePage(a.id, 'Edição', edited.revision)
  await lib.updateHeaders((await lib.headers()).revision, { type: 'page', pageId: a.id, layout: null })
  await reopen()
  expect(await lib.noteTemplates()).toEqual(catalog)
  expect(await lib.readPage(original.id)).toEqual(source)
  expect((await lib.readPage(a.id)).markdown).toBe('Edição')
  expect((await lib.readPage(b.id)).markdown).toBe(template.markdown)
  expect((await lib.headers()).pages[b.id]).toEqual(template.header)
  expect((await lib.headers()).pages[a.id]).toBeUndefined()
  await apply({ type: 'save', template: { ...template, name: 'Novo', markdown: 'V2' } })
  const next = await apply({ type: 'delete', id: template.id })
  expect(next).toMatchObject({ templates: [], defaults: { '*': builtin.id } })
  expect(next.defaults[book.id]).toBeUndefined()
  expect((await lib.readPage(b.id)).markdown).toBe(template.markdown)
})

it('separa templates incluídos da biblioteca, aceita expansão por uso e deixa a criação em branco disponível', async () => {
  expect(await lib.noteTemplates()).toEqual({ revision: 0, templates: [], defaults: {} })
  const state = await apply({ type: 'defaults', globalId: builtin.id, notebookId: null, localId: null })
  const copy = await lib.createFromTemplate(null, 'Avulsa', builtin.id, state.revision)
  expect((await lib.readPage(copy.id)).markdown).toBe(builtin.markdown)
  const blank = await lib.create('page', null, 'Em branco')
  expect((await lib.readPage(blank.id)).markdown).toBe('')
  const saved = await apply({ type: 'save', template: { ...template, markdown: '## {{data}}' } })
  const page = await lib.createFromTemplate(null, 'Hoje', template.id, saved.revision, '## 10/04/2027')
  expect((await lib.readPage(page.id)).markdown).toBe('## 10/04/2027')
  expect((await lib.noteTemplates()).templates[0].markdown).toBe('## {{data}}')
  await expect(apply({ type: 'delete', id: builtin.id })).rejects.toThrow()
  await expect(apply({ type: 'save', template: builtin })).rejects.toThrow()
})

it('busca somente o padrão efetivo, sem transferir outros textos na criação comum', async () => {
  const a = await lib.create('notebook', null, 'A')
  const b = await lib.create('notebook', null, 'B')
  const local = { ...template, id: randomUUID(), name: 'Curso', markdown: 'Local' }
  await apply({ type: 'save', template })
  await apply({ type: 'save', template: local })
  expect(await lib.noteTemplates(null)).toEqual({ revision: 2, templates: [], defaults: {} })
  const defaults = { type: 'defaults' as const, globalId: template.id, notebookId: a.id, localId: local.id }
  const catalog = await apply(defaults)
  expect(catalog.templates).toEqual([template, local])
  expect(await lib.noteTemplates(a.id)).toEqual({
    revision: catalog.revision, templates: [local], defaults: { [a.id]: local.id },
  })
  for (const id of [null, b.id]) expect(await lib.noteTemplates(id)).toEqual({
    revision: catalog.revision, templates: [template], defaults: { '*': template.id },
  })
  for (const localId of ['', builtin.id]) {
    const { revision } = await apply({ ...defaults, localId })
    expect(await lib.noteTemplates(a.id)).toEqual({ revision, templates: [], defaults: { [a.id]: localId } })
  }
  await expect(lib.noteTemplates(randomUUID())).rejects.toThrow('caderno')
})

it('retém as exceções de caderno na Lixeira e remove os padrões ao apagar definitivamente', async () => {
  const parent = await lib.create('notebook', null, 'Cadernos')
  const child = await lib.create('notebook', parent.id, 'Estudos')
  const defaults = { type: 'defaults' as const, globalId: builtin.id, notebookId: child.id, localId: '' }
  await apply({ type: 'save', template })
  const state = await apply(defaults)
  expect(state.defaults).toEqual({ '*': builtin.id, [child.id]: '' })
  await lib.remove(parent.id)
  await expect(apply({ ...defaults, globalId: null })).rejects.toThrow('caderno')
  await reopen()
  await lib.restore(parent.id, null)
  expect(await lib.noteTemplates()).toEqual(state)
  const inherit = await apply({ ...defaults, localId: null })
  expect(inherit.defaults).toEqual({ '*': builtin.id })
  await apply({ ...defaults, globalId: template.id, localId: template.id })
  await lib.remove(parent.id)
  await lib.purgeTrash(parent.id)
  expect((await lib.noteTemplates()).defaults).toEqual({ '*': template.id })
  const another = await lib.create('notebook', null, 'Outro')
  await apply({ ...defaults, notebookId: another.id, globalId: '', localId: template.id })
  await lib.setPreferences({ useTrash: false })
  await lib.removeMany([another.id], false)
  expect((await lib.noteTemplates()).defaults).toEqual({})
})

it('recusa conflito de revisão, nome equivalente ou destino inválido sem aplicar alterações parciais', async () => {
  const notebook = await lib.create('notebook', null, 'Caderno')
  const page = await lib.create('page', null, 'Nota')
  const initial = await lib.list()
  const first = lib.updateNoteTemplates(0, { type: 'save', template })
  const stale = lib.updateNoteTemplates(0, { type: 'delete', id: template.id })
  const saved = await first
  await expect(stale).rejects.toThrow('mudaram')
  await expect(lib.createFromTemplate(null, 'Teste', template.id, 0)).rejects.toThrow('mudaram')
  await expect(lib.createFromTemplate(null, 'Teste', randomUUID(), saved.revision)).rejects.toThrow()
  await expect(lib.createFromTemplate(null, 'Teste', template.id, saved.revision, 'x\0')).rejects.toThrow('Conteúdo')
  await expect(lib.createFromTemplate(page.id, 'Teste', template.id, saved.revision)).rejects.toThrow('caderno')
  const invalid = { type: 'defaults' as const, globalId: template.id, notebookId: notebook.id, localId: randomUUID() }
  await expect(apply(invalid)).rejects.toThrow()
  for (const notebookId of [null, page.id, randomUUID()])
    await expect(apply({ ...invalid, notebookId, localId: builtin.id })).rejects.toThrow('caderno')
  for (const name of ['LICAO', 'NOTA  em branco', ...builtinNoteTemplates.map(t => t.name.toUpperCase())]) {
    const duplicate = { ...template, id: randomUUID(), name }
    await expect(apply({ type: 'save', template: duplicate })).rejects.toThrow('nome')
  }
  await expect(apply({ type: 'save', template: { ...template, tagIds: ['inválida'] } })).rejects.toThrow()
  await expect(apply({ type: 'save', template: { ...template, header: { fields: [{ kind: 'name' }, { kind: 'name' }] } } }))
    .rejects.toThrow()
  expect(await lib.noteTemplates()).toEqual(saved)
  expect(await lib.list()).toEqual(initial)
})

it('resolve tags mescladas e não recria as apagadas ao copiar o cabeçalho e o texto', async () => {
  const a = (await lib.updateTags(0, { type: 'create', path: 'Livro' })).tags[0]
  const b = (await lib.updateTags(1, { type: 'create', path: 'Obra' })).tags[1]
  const c = (await lib.updateTags(2, { type: 'create', path: 'Outra' })).tags[2]
  const material = {
    ...template, tagIds: [a.id, b.id, c.id], markdown: '[#Livro](folio-local://tag/' + a.id + ')',
  }
  const saved = await apply({ type: 'save', template: material })
  await lib.updateTags(3, { type: 'merge', ids: [a.id, b.id], target: { id: b.id } })
  const before = await lib.updateTags(4, { type: 'delete', ids: [c.id] })
  const notify = lib.onInlineTagsChanged = vi.fn()
  const { id } = await lib.createFromTemplate(null, 'Leitura', material.id, saved.revision)
  expect(notify).toHaveBeenCalledTimes(1)
  await reopen()
  const after = await lib.tags()
  expect(after.revision).toBe(before.revision + 1)
  expect(after.tags).toHaveLength(1)
  expect(after.tags[0]).toMatchObject({ id: b.id, pageIds: [id], manualPageIds: [id], inlinePageIds: [id] })
  expect((await lib.readPage(id)).markdown).toBe(material.markdown)
})

it('reverte o arquivo, as tags, o cabeçalho e a reserva quando a gravação da nota falha', async () => {
  const tag = (await lib.updateTags(0, { type: 'create', path: 'A' })).tags[0]
  const saved = await apply({ type: 'save', template: { ...template, tagIds: [tag.id] } })
  const pending = await lib.reserveNoteLink('Livro')
  const before = await lib.list()
  const files = await readdir(join(root, 'pages'))
  const headers = await lib.headers()
  const tags = await lib.tags()
  const db = new DatabaseSync(join(root, 'library.sqlite'))
  try {
    db.exec("CREATE TRIGGER fail_template BEFORE INSERT ON page_tags BEGIN SELECT RAISE(ABORT, 'erro de teste'); END;")
    await expect(lib.createFromTemplate(null, pending.name, template.id, saved.revision)).rejects.toThrow('erro de teste')
    db.exec('DROP TRIGGER fail_template')
  } finally { db.close() }
  expect(await lib.list()).toEqual(before)
  expect(await readdir(join(root, 'pages'))).toEqual(files)
  expect(await lib.headers()).toEqual(headers)
  expect(await lib.tags()).toEqual(tags)
  expect(await lib.reserveNoteLink(pending.name)).toEqual(pending)
  const path = join(root, 'pages', pending.id + '.md')
  await writeFile(path, 'Manter arquivo')
  await expect(lib.createFromTemplate(null, pending.name, template.id, saved.revision)).rejects.toThrow('preservado')
  expect(await readFile(path, 'utf8')).toBe('Manter arquivo')
})

it('inclui os templates, padrões e materiais exclusivos deles na cópia de segurança', async () => {
  const path = randomUUID() + '.txt'
  const header = { fields: [{ kind: 'file' as const, name: 'Leitura', value: '../assets/' + path }] }
  const digest = await lib.backupMetadataDigest()
  await apply({ type: 'save', template: { ...template, header } })
  expect(await lib.backupMetadataDigest()).not.toBe(digest)
  const saved = await apply({ type: 'defaults', globalId: template.id, notebookId: null, localId: null })
  await expect(lib.captureBackup(new AbortController().signal)).rejects.toThrow('Faltam anexos')
  await writeFile(join(root, 'assets', path), 'Material')
  const capture = await lib.captureBackup(new AbortController().signal)
  try {
    const copy = await Library.open(capture.directory)
    try {
      expect(await copy.noteTemplates()).toEqual(saved)
      expect(await readFile(join(copy.root, 'assets', path), 'utf8')).toBe('Material')
    } finally { await copy.close() }
  } finally { await capture.dispose() }
})

it('uma mudança no destino do link invalida a prévia e preserva a reserva e a posição', async () => {
  const book = await lib.create('notebook', null, 'Trabalho')
  const src = await lib.create('page', book.id, 'Assuntos')
  const last = await lib.create('page', book.id, 'Última')
  const pending = await lib.reserveNoteLink('Discussão')
  const { revision } = await apply({ type: 'save', template })
  const use = { parentId: book.id, id: template.id, revision }
  await lib.setPreferences({ linkNoteFolder: 'root' })
  await expect(lib.createLinkedNote(pending.id, src.id, use)).rejects.toThrow('destino mudou')
  await lib.setPreferences({ linkNoteFolder: 'after' })
  const copy = await lib.createLinkedNote(pending.id, src.id, use)
  expect(copy).toMatchObject({ id: pending.id, parentId: book.id, position: 1 })
  expect((await lib.list()).find(item => item.id === last.id)?.position).toBe(2)
  expect((await lib.headers()).pages[copy.id]).toEqual(template.header)
  expect((await lib.readPage(copy.id)).markdown).toContain('Resumo')
})
