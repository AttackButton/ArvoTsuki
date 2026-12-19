// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Library } from '../electron/storage'
import { headerKey } from '../src/shared/header-index'
import { headerGlyphs, validateHeaderLayout, type HeaderAction, type HeaderField,
  type HeaderLayout, type HeaderTemplate } from '../src/shared/headers'

const layout: HeaderLayout = { fields: [
  { kind: 'created' },
  { kind: 'text', name: 'Matéria', value: 'Direito civil' },
  { kind: 'name' },
  { kind: 'date', name: 'Prova', value: '2028-02-29' },
  { kind: 'number', name: 'Nota', value: '8,50' },
  { kind: 'tags' },
  { kind: 'checkbox', name: 'Revisar', value: 'true' },
  { kind: 'path' },
], hidden: true }
const template: HeaderTemplate = { id: randomUUID(), name: 'Revisão', fields: layout.fields, body: 'Resumo\n\n{{nome}}' }

describe('cabeçalhos e modelos da biblioteca', () => {
  let root: string, lib: Library
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'folio-headers-'))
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
  async function apply(action: HeaderAction) {
    return lib.updateHeaders((await lib.headers()).revision, action)
  }

  it('conserva os materiais do modelo e vincula uma referência sem sobrescrever campos nem duplicar cópias', async () => {
    const a = await lib.create('page', null, 'Aula', 'Anotações da aula')
    const b = await lib.create('page', null, 'Referência', 'Leitura')
    const pdf: HeaderField = {
      kind: 'file', name: 'Código', value: 'https://example.org/a.pdf', mark: 42,
      display: 'thumbnail', title: 'Direito Civil',
    }
    const fields: HeaderField[] = [
      pdf,
      { kind: 'formula', name: 'Cálculo', value: 'a = b + c\n  + d' },
      { kind: 'url', name: 'Vídeo', value: 'https://youtu.be/01234abcDEF', mark: 0 },
      { kind: 'note', name: 'Leitura', value: b.id },
    ]
    const model = { ...template, fields }
    const existing: HeaderField = { kind: 'text', name: 'CODIGO', value: '123' }
    await apply({ type: 'saveTemplate', template: model })
    await apply({ type: 'page', pageId: a.id, layout: { fields } })
    const before = await apply({ type: 'page', pageId: b.id, layout: { hidden: true, fields: [existing] } })
    const reference = { type: 'reference' as const, pageId: a.id, name: 'codigo', id: b.id }
    const saved = await apply(reference)
    expect(saved.revision).toBe(before.revision + 1)
    expect(saved.pages[a.id].fields).toEqual([{ ...pdf, referenceId: b.id }, ...fields.slice(1)])
    expect(saved.pages[b.id]).toEqual({ hidden: true, fields: [existing, { ...pdf, name: 'Código (2)' }] })
    expect(saved.templates).toEqual([model])
    const repeated = await apply(reference)
    expect(repeated.pages).toEqual(saved.pages)
    await reopen()
    expect(await lib.headers()).toEqual(repeated)
    expect((await lib.readPage(a.id)).markdown).toBe('Anotações da aula')
    expect((await lib.readPage(b.id)).markdown).toBe('Leitura')
  })

  it('protege o cabeçalho da nota em modo somente leitura como origem ou destino de uma referência', async () => {
    const source = await lib.create('page', null, 'Aula')
    const target = await lib.create('page', null, 'Referência')
    const field: HeaderField = { kind: 'formula', name: 'Cálculo', value: 'x^2' }
    const before = await apply({ type: 'page', pageId: source.id, layout: { fields: [field] } })
    const reference = { type: 'reference' as const, pageId: source.id, name: field.name, id: target.id }
    await lib.setPreferences({ readOnlyPageIds: [source.id] })
    await expect(apply({ type: 'page', pageId: source.id, layout: null })).rejects.toThrow('somente leitura')
    await expect(apply(reference)).rejects.toThrow('somente leitura')
    expect(await lib.headers()).toEqual(before)
    const other = await apply({ type: 'page', pageId: target.id, layout })
    await lib.setPreferences({ readOnlyPageIds: [target.id] })
    await expect(apply(reference)).rejects.toThrow('somente leitura')
    expect(await lib.headers()).toEqual(other)
    await lib.setPreferences({ readOnlyPageIds: [] })
    const saved = await apply(reference)
    expect(saved.pages[source.id].fields).toEqual([{ ...field, referenceId: target.id }])
    expect(saved.pages[target.id].fields).toContainEqual(field)
  })

  it('rejeita vínculos inválidos e reverte a operação inteira se a nota de destino não tiver espaço', async () => {
    const a = await lib.create('page', null, 'Aula')
    const b = await lib.create('page', null, 'Referência')
    const source: HeaderField[] = [
      { kind: 'formula', name: 'Fórmula', value: 'x^2' }, { kind: 'note', name: 'Outra', value: b.id },
      { kind: 'url', name: 'Vazia', value: '' }, { kind: 'text', name: 'Autor', value: 'Ana' },
    ]
    const full = Array.from({ length: 64 }, (_, i) => ({ kind: 'text' as const, name: 'Campo ' + i, value: '' }))
    await apply({ type: 'page', pageId: a.id, layout: { fields: source } })
    const before = await apply({ type: 'page', pageId: b.id, layout: { fields: full } })
    const action = { type: 'reference' as const, pageId: a.id, name: 'Fórmula', id: b.id }
    for (const override of [{ id: a.id }, { id: randomUUID() }, { name: 'Outra' }, { name: 'Vazia' }, { name: 'Autor' }])
      await expect(apply({ ...action, ...override })).rejects.toThrow()
    await expect(apply(action)).rejects.toThrow('64')
    await reopen()
    expect(await lib.headers()).toEqual(before)
  })

  it('exige no backup até os anexos usados apenas em modelos ou na Lixeira', async () => {
    const script = randomUUID() + '.txt'
    const text = randomUUID() + '.txt'
    const field: HeaderField = { kind: 'file', name: 'Código', value: '../assets/' + script, title: 'exemplo.js' }
    const model = { ...template, fields: [field] }
    const capture = () => lib.captureBackup(new AbortController().signal)
    await apply({ type: 'saveTemplate', template: model })
    await expect(capture()).rejects.toThrow('Faltam anexos')
    await writeFile(join(root, 'assets', script), 'let x = 1')
    const page = await lib.create('page', null, 'Aula')
    const file = { ...field, value: '../assets/' + text, title: 'comentário.txt' }
    await apply({ type: 'page', pageId: page.id, layout: { fields: [file] } })
    await lib.remove(page.id)
    await expect(capture()).rejects.toThrow('Faltam anexos')
    await writeFile(join(root, 'assets', text), 'Comentário')
    const copy = await capture()
    try {
      expect(await readFile(join(copy.directory, 'assets', script), 'utf8')).toBe('let x = 1')
      expect(await readFile(join(copy.directory, 'assets', text), 'utf8')).toBe('Comentário')
      const restored = await Library.open(copy.directory)
      try {
        expect((await restored.headers()).templates).toEqual([model])
        await restored.restore(page.id, null)
        expect((await restored.headers()).pages[page.id].fields).toEqual([file])
      } finally { await restored.close() }
    } finally { await copy.dispose() }
  })

  it('compartilha glifos pelo nome entre notas e modelos sem alterar campos ou Markdown', async () => {
    const a = await lib.create('page', null, 'Aula 1', 'Um texto')
    const b = await lib.create('page', null, 'Aula 2', 'Outro texto')
    const second: HeaderField = { kind: 'text', name: 'MATERIA', value: 'Direito penal' }
    await apply({ type: 'page', pageId: a.id, layout })
    await apply({ type: 'page', pageId: b.id, layout: { fields: [second] } })
    const before = await apply({ type: 'saveTemplate', template })
    const snapshots = await Promise.all([lib.readPage(a.id), lib.readPage(b.id)])
    expect(before.glyphs).toBeUndefined()
    const saved = await apply({ type: 'glyph', name: '  Mate\u0301ria  ', glyph: 'book' })
    expect(saved.glyphs).toEqual({ 'prop:materia': 'book' })
    expect(saved.glyphs![headerKey(layout.fields[1])]).toBe('book')
    expect(saved.glyphs![headerKey(second)]).toBe('book')
    expect(saved.glyphs![headerKey(template.fields[1])]).toBe('book')
    expect(saved.pages).toEqual(before.pages)
    expect(saved.templates).toEqual(before.templates)
    expect(saved.revision).toBe(before.revision + 1)
    expect(await apply({ type: 'glyph', name: 'MATERIA', glyph: 'book' })).toEqual(saved)
    const changed = await apply({ type: 'glyph', name: 'materia', glyph: 'graduation' })
    expect(changed.glyphs).toEqual({ 'prop:materia': 'graduation' })
    await reopen()
    expect(await lib.headers()).toEqual(changed)
    expect(await Promise.all([lib.readPage(a.id), lib.readPage(b.id)])).toEqual(snapshots)
  })

  it('inclui no backup as escolhas de glifo e permite voltar ao automático por nome', async () => {
    const digest = await lib.backupMetadataDigest()
    await apply({ type: 'glyph', name: 'Autor', glyph: 'person' })
    const before = await apply({ type: 'glyph', name: 'Prazo', glyph: 'clock' })
    expect(await lib.backupMetadataDigest()).not.toBe(digest)
    const capture = await lib.captureBackup(new AbortController().signal)
    try {
      const partial = await apply({ type: 'glyph', name: 'autor', glyph: null })
      expect(partial.glyphs).toEqual({ 'prop:prazo': 'clock' })
      expect(await apply({ type: 'glyph', name: 'Autor', glyph: null })).toEqual(partial)
      const cleared = await apply({ type: 'glyph', name: 'PRAZO', glyph: null })
      expect(cleared).not.toHaveProperty('glyphs')
      await reopen()
      expect(await lib.headers()).toEqual(cleared)
      const copy = await Library.open(capture.directory)
      try { expect(await copy.headers()).toEqual(before) }
      finally { await copy.close() }
    } finally { await capture.dispose() }
  })

  it('aceita o catálogo de glifos e rejeita ações inválidas ou com revisão antiga', async () => {
    for (const glyph of headerGlyphs) {
      const next = await apply({ type: 'glyph', name: 'Área', glyph })
      expect(next.glyphs).toEqual({ 'prop:area': glyph })
    }
    const saved = await lib.headers()
    for (const glyph of ['estrela', 'Star', 'auto', '', 5, true, undefined, {}, ['star']])
      await expect(apply({ type: 'glyph', name: 'Área', glyph: glyph as never })).rejects.toThrow('Glifo')
    for (const name of [' ', 'Autor: teste', 'Nome\nda nota', 'TAGS DA NOTA', '@data', 'a'.repeat(81)])
      await expect(apply({ type: 'glyph', name, glyph: 'star' })).rejects.toThrow()
    await expect(lib.updateHeaders(saved.revision - 1, { type: 'glyph', name: 'Área', glyph: null })).rejects.toThrow('mudaram')
    await reopen()
    expect(await lib.headers()).toEqual(saved)
  })

  it('mantém a ordem, os tipos e a visibilidade pelo UUID ao mover, renomear, arquivar e restaurar', async () => {
    const folder = await lib.create('notebook', null, 'Estudos')
    const page = await lib.create('page', null, 'Aula', 'Meu **texto**')
    const file = join(root, 'pages', page.id + '.md')
    const content = await readFile(file)
    const note = await lib.readPage(page.id)
    const before = await lib.headers()
    expect(before).toMatchObject({ revision: 0, pages: {}, templates: [] })
    expect(before.createdAt[page.id]).toBe(note.createdAt)
    expect(before.createdAt[folder.id]).toBeUndefined()
    const digest = await lib.backupMetadataDigest()
    const saved = await apply({ type: 'page', pageId: page.id, layout })
    expect(saved.pages).toEqual({ [page.id]: layout })
    expect(await lib.backupMetadataDigest()).not.toBe(digest)
    await lib.move(page.id, folder.id, 0)
    await lib.rename(page.id, 'Resumo')
    await lib.remove(folder.id)
    await reopen()
    expect((await lib.headers()).pages).toEqual({})
    expect((await lib.headers()).createdAt[page.id]).toBeUndefined()
    await lib.restore(folder.id, null)
    expect(await lib.headers()).toEqual(saved)
    expect(await readFile(file)).toEqual(content)
    expect(await lib.readPage(page.id)).toEqual(note)
  })

  it('distingue o cabeçalho vazio do padrão e lembra a visibilidade mesmo sem campos', async () => {
    const { id: pageId } = await lib.create('page', null, 'Nota')
    for (const empty of [{ fields: [] }, { fields: [], hidden: true }, { fields: [], hidden: false }]) {
      await apply({ type: 'page', pageId, layout: empty })
      await reopen()
      expect((await lib.headers()).pages[pageId]).toStrictEqual(empty)
    }
    await apply({ type: 'page', pageId, layout: null })
    await reopen()
    expect((await lib.headers()).pages[pageId]).toBeUndefined()
  })

  it('inclui no backup modelos e notas independentes, mesmo quando apenas um modelo muda', async () => {
    const { id: pageId } = await lib.create('page', null, 'Nota')
    await apply({ type: 'page', pageId, layout })
    const digest = await lib.backupMetadataDigest()
    const before = await apply({ type: 'saveTemplate', template })
    expect(await lib.backupMetadataDigest()).not.toBe(digest)
    const capture = await lib.captureBackup(new AbortController().signal)
    try {
      const updated = { ...template, name: 'Versão 2', body: 'Anotações', fields: [] }
      expect((await apply({ type: 'saveTemplate', template: updated })).templates).toEqual([updated])
      await apply({ type: 'deleteTemplate', id: template.id })
      await reopen()
      expect((await lib.headers()).templates).toEqual([])
      expect((await lib.headers()).pages[pageId]).toEqual(layout)
      const copy = await Library.open(capture.directory)
      try { expect(await copy.headers()).toEqual(before) }
      finally { await copy.close() }
    } finally { await capture.dispose() }
  })

  it('apaga só os cabeçalhos em exclusão definitiva e invalida a revisão anterior', async () => {
    const a = await lib.create('page', null, 'Primeira')
    const b = await lib.create('page', null, 'Outra')
    await apply({ type: 'saveTemplate', template })
    await apply({ type: 'page', pageId: a.id, layout })
    const saved = await apply({ type: 'page', pageId: b.id, layout })
    await lib.remove(a.id)
    await lib.purgeTrash(a.id)
    await expect(lib.updateHeaders(saved.revision, { type: 'deleteTemplate', id: template.id })).rejects.toThrow('mudaram')
    await reopen()
    const state = await lib.headers()
    expect(state.pages).toEqual({ [b.id]: layout })
    expect(state.templates).toEqual([template])
    const db = new DatabaseSync(join(root, 'library.sqlite'), { readOnly: true })
    try { expect(db.prepare('SELECT pageId FROM page_headers').all()).toEqual([{ pageId: b.id }]) }
    finally { db.close() }
  })

  it('rejeita escritas concorrentes e alterações em cadernos, notas arquivadas ou ausentes', async () => {
    const folder = await lib.create('notebook', null, 'Caderno')
    const archived = await lib.create('page', null, 'Nota')
    const page = await lib.create('page', null, 'Ativa')
    await lib.remove(archived.id)
    const first = lib.updateHeaders(0, { type: 'page', pageId: page.id, layout })
    const second = lib.updateHeaders(0, { type: 'page', pageId: page.id, layout: null })
    const saved = await first
    await expect(second).rejects.toThrow('mudaram')
    for (const pageId of [folder.id, archived.id, randomUUID(), 'inválido'])
      await expect(apply({ type: 'page', pageId, layout })).rejects.toThrow('nota')
    await expect(apply({ type: 'page', pageId: page.id, layout: { fields: [], hidden: 1 as never } })).rejects.toThrow()
    await expect(apply({ type: 'outra' } as never)).rejects.toThrow()
    await reopen()
    expect(await lib.headers()).toEqual(saved)
  })

  it('preserva o modelo original em caso de colisão, erro de tipo ou valores fora dos limites', async () => {
    const before = await apply({ type: 'saveTemplate', template })
    for (const change of [
      { id: randomUUID(), name: 'REvisao' }, { id: 'id' }, { name: ' ' }, { name: 'a'.repeat(81) },
      { body: 'a'.repeat(50_001) }, { body: 34 }, { fields: [{ kind: 'text', name: 'Autor', value: null }] },
    ]) await expect(apply({ type: 'saveTemplate', template: { ...template, ...change } as HeaderTemplate })).rejects.toThrow()
    await expect(apply({ type: 'deleteTemplate', id: randomUUID() })).rejects.toThrow()
    await reopen()
    expect(await lib.headers()).toEqual(before)
  })
})

describe('validação de campos do cabeçalho', () => {
  it.each([
    ['text', ''], ['number', ''], ['date', ''], ['number', '2.25'], ['number', '-1,5'],
    ['checkbox', 'false'], ['date', '2000-02-29'], ['text', 'http://exemplo.local/'],
  ])('aceita %s com valor %s', (kind, value) => {
    const field = { kind, name: 'Propriedade', value } as HeaderField
    expect(() => validateHeaderLayout({ fields: [field] })).not.toThrow()
  })
  it.each([
    ['number', '2.'], ['date', '2026-02-29'], ['date', '2026-13-01'], ['date', '0000-02-29'],
    ['number', 'Infinity'], ['number', '1e2'], ['checkbox', 'sim'], ['checkbox', ''],
    ['text', 'uma\nlinha'], ['text', 'a'.repeat(1001)], ['inexistente', 'x'],
  ])('recusa %s inválido', (kind, value) => {
    const field = { kind, name: 'Propriedade', value } as HeaderField
    expect(() => validateHeaderLayout({ fields: [field] })).toThrow()
  })
  it.each([' ', 'á'.repeat(81), 'Dois:pontos', 'Nome\ninválido', 'nome da nota', 'DATA DE CRIACAO',
    'Caminho da nota', ' Tags da nota '])('rejeita nomes inválidos ou reservados como %s', name => {
    expect(() => validateHeaderLayout({ fields: [{ kind: 'text', name, value: '' }] })).toThrow()
  })
  it('limita a quantidade e rejeita duplicação de nomes e de campos automáticos', () => {
    const fields = Array.from({ length: 64 }, (_, i) => ({ kind: 'text' as const, name: 'Revisão ' + i, value: '' }))
    expect(() => validateHeaderLayout({ fields })).not.toThrow()
    expect(() => validateHeaderLayout({ fields: [...fields, { kind: 'name' }] })).toThrow('64')
    expect(() => validateHeaderLayout({ fields: [fields[1], { kind: 'number', name: 'REVISAO 1', value: '' }] })).toThrow()
    expect(() => validateHeaderLayout({ fields: [{ kind: 'tags' }, { kind: 'tags' }] })).toThrow()
    expect(() => validateHeaderLayout({ fields: [{ kind: 'created', value: '2026-01-01' } as never] })).toThrow()
  })
})
