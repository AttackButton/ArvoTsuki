// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Library } from '../electron/storage'
import { parseTreeManifest, type ManifestItem, type TreeManifest } from '../electron/tree-manifest'

vi.mock('node:crypto', async (importOriginal) => {
  const crypto = await importOriginal<typeof import('node:crypto')>()
  return { ...crypto, randomUUID: vi.fn(crypto.randomUUID) }
})

const book = (name: string, children: ManifestItem[] = []): ManifestItem => ({
  kind: 'notebook',
  name,
  children,
})
const page = (name: string, markdown?: string): ManifestItem =>
  markdown === undefined ? { kind: 'page', name } : { kind: 'page', name, markdown }

describe('manifesto JSON', () => {
  it.each([
    [null, 'objeto'],
    [{ items: {} }, 'lista'],
    [{ items: [], version: 1 }, 'desconhecido'],
    [{ items: [], parentId: '../../fora' }, 'Identificador'],
    [{ items: [], parentId: null }, 'Identificador'],
    [{ items: [book('  ')] }, 'nome'],
    [{ items: [book('A'), book(' A ')] }, 'repetido'],
    [{ items: [book('A', [page('X'), book('X')])] }, 'repetido'],
    [
      { items: [book('A', [{ kind: 'page', name: 'P', children: [] } as ManifestItem])] },
      'desconhecido',
    ],
    [{ items: [{ kind: 'notebook', name: 'A', markdown: 'texto' }] }, 'desconhecido'],
    [{ items: [{ kind: 'notebook', name: 'A', children: null }] }, 'lista'],
    [{ parentId: randomUUID(), items: [{ kind: 'page', name: 'A', markdown: false }] }, 'Unicode'],
    [{ items: [book('A', [page('P', '\ud800')])] }, 'Unicode'],
    [{ items: [{ kind: 'other', name: 'A' }] }, 'Tipo'],
  ])('rejeita o manifesto inválido %#', (input, message) => {
    expect(() => parseTreeManifest(input)).toThrow(String(message))
  })

  it('aceita uma nota no décimo caderno e recusa o décimo primeiro caderno', () => {
    function nested(leaf: ManifestItem) {
      let item = leaf
      for (let level = 10; level >= 1; level--) item = book(String(level), [item])
      return item
    }
    const input = { items: [nested(page('P', '# Olá\n'))] }
    expect(parseTreeManifest(input)).toEqual(input)
    expect(() => parseTreeManifest({ items: [nested(book('11'))] })).toThrow('10 níveis de cadernos')
  })
})

describe('importação da hierarquia', () => {
  let root: string
  let lib: Library
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'folio-tree-'))
    lib = await Library.open(root)
  })
  afterEach(async () => {
    await lib.close()
    await rm(root, { recursive: true, force: true })
  })

  it('reutiliza IDs, preserva a ordem existente e grava bytes Markdown em cada página criada', async () => {
    const parent = await lib.create('notebook', null, 'Curso')
    const old = await lib.create('page', parent.id, 'Preexistente', 'rascunho')
    const markdown = '# Revisão 📚\r\n\r\n1. Tema\r\n   - Exemplo\r\n'
    const manifest = {
      items: [
        book(' Curso ', [
          book('Aulas', [page('Capítulo', markdown)]),
          page('Preexistente'),
          page('Nova'),
        ]),
        page('Nota da raiz', markdown),
      ],
    }
    const first = await lib.importTree(manifest)
    const [folder, subfolder, lesson, previous, empty, rootNote] = first.items
    expect(first).toMatchObject({ created: 4, reused: 2 })
    expect(folder).toEqual(parent)
    expect(previous).toEqual(old)
    expect(subfolder).toMatchObject({ parentId: parent.id, position: 1 })
    expect(lesson).toMatchObject({ parentId: subfolder.id, position: 0 })
    expect(empty).toMatchObject({ parentId: parent.id, position: 2 })
    expect(rootNote).toMatchObject({ parentId: null, position: parent.position + 1 })
    expect((await lib.readPage(rootNote.id)).markdown).toBe(markdown)
    expect(await readFile(join(root, 'pages', lesson.id + '.md'), 'utf8')).toBe(markdown)
    expect((await lib.readPage(empty.id)).markdown).toBe('')
    await lib.close()
    lib = await Library.open(root)
    expect(await lib.importTree(manifest)).toEqual({ created: 0, reused: 6, items: first.items })
    expect((await lib.readPage(old.id)).markdown).toBe('rascunho')
  })

  it('verifica o destino e toda a profundidade antes de criar o lote', async () => {
    let leaf = await lib.create('notebook', null, 'Nível 1')
    for (let n = 2; n <= 10; n++) leaf = await lib.create('notebook', leaf.id, String(n))
    const before = await lib.list()
    const files = await readdir(join(root, 'pages'))
    await expect(
      lib.importTree({ parentId: leaf.id, items: [page('Nova'), book('11')] }),
    ).rejects.toThrow('10 níveis de cadernos')
    await expect(lib.importTree({ parentId: randomUUID(), items: [] })).rejects.toThrow('existente')
    expect(await lib.list()).toEqual(before)
    expect(await readdir(join(root, 'pages'))).toEqual(files)
    const { items } = await lib.importTree({ parentId: leaf.id, items: [page('Nova')] })
    await expect(lib.importTree({ parentId: items[0].id, items: [page('Filha')] })).rejects.toThrow(
      'caderno',
    )
  })

  it('recusa colisão de tipo, ambiguidade e diferença de conteúdo sem tocar nos arquivos', async () => {
    const parent = await lib.create('notebook', null, 'Curso')
    const existing = await lib.create('page', parent.id, 'Nota', 'preservar\r\n')
    await lib.create('notebook', parent.id, 'Duplicado')
    await lib.create('notebook', parent.id, 'Duplicado')
    const before = await lib.list()
    const files = await readdir(join(root, 'pages'))
    for (const [entry, message] of [
      [book('Nota'), 'outro tipo'],
      [book('Duplicado'), 'ambíguo'],
      [page('Nota', 'preservar\n'), 'diferente'],
      [page('Nota', ''), 'diferente'],
    ] as const) {
      await expect(
        lib.importTree({ parentId: parent.id, items: [page('Planejada'), entry] }),
      ).rejects.toThrow(message)
    }
    expect(await lib.list()).toEqual(before)
    expect(await readdir(join(root, 'pages'))).toEqual(files)
    expect((await lib.readPage(existing.id)).markdown).toBe('preservar\r\n')
  })

  it('faz rollback de todos os metadados e arquivos novos se a transação falhar', async () => {
    const parent = await lib.create('notebook', null, 'Destino')
    const before = await lib.list()
    const files = await readdir(join(root, 'pages'))
    const db = new DatabaseSync(join(root, 'library.sqlite'))
    const manifest = { parentId: parent.id, items: [page('Antes', 'A'), page('Falha', 'B')] }
    try {
      db.exec(`CREATE TRIGGER fail_import BEFORE INSERT ON items WHEN NEW.name='Falha'
        BEGIN SELECT RAISE(ABORT,'falha de teste'); END;`)
      await expect(lib.importTree(manifest)).rejects.toThrow('falha de teste')
      expect(await lib.list()).toEqual(before)
      expect(await readdir(join(root, 'pages'))).toEqual(files)
      db.exec('DROP TRIGGER fail_import')
    } finally {
      db.close()
    }
    expect((await lib.importTree(manifest)).created).toBe(2)
  })

  it('preserva um arquivo preexistente em colisão com um UUID e remove apenas os seus novos arquivos', async () => {
    const parent = await lib.create('notebook', null, 'Destino')
    const firstId = randomUUID()
    const collision = randomUUID()
    const path = join(root, 'pages', collision + '.md')
    await writeFile(path, 'conteúdo alheio')
    const before = await lib.list()
    const files = await readdir(join(root, 'pages'))
    vi.mocked(randomUUID).mockReturnValueOnce(firstId).mockReturnValueOnce(collision)
    await expect(lib.importTree({ parentId: parent.id, items: [page('A'), page('B')] })).rejects.toThrow(
      'EEXIST',
    )
    expect(await readFile(path, 'utf8')).toBe('conteúdo alheio')
    expect(await lib.list()).toEqual(before)
    expect(await readdir(join(root, 'pages'))).toEqual(files)
  })

  it('impede duplicatas quando duas conexões planejam a mesma importação simultaneamente', async () => {
    const second = await Library.open(root)
    try {
      const manifest: TreeManifest = { items: [book('Duplicação', [page('Nota', 'Olá')])] }
      const files = await readdir(join(root, 'pages'))
      const results = await Promise.allSettled([lib.importTree(manifest), second.importTree(manifest)])
      expect(results.some((result) => result.status === 'fulfilled' && result.value.created === 2)).toBe(
        true,
      )
      expect((await lib.importTree(manifest)).reused).toBe(2)
      expect((await lib.list()).filter((item) => item.name === 'Duplicação')).toHaveLength(1)
      expect(await readdir(join(root, 'pages'))).toHaveLength(files.length + 1)
    } finally {
      await second.close()
    }
  })
})
