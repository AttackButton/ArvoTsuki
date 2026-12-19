// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Library } from '../electron/storage'
import type { SiblingDirection, SortOptions, TreeItem } from '../src/shared/api'
import { sortSiblingItems } from '../src/shared/sorting'
import { siblingStepOrders } from '../src/shared/tree'

const keep: SortOptions = { notebooks: 'keep', pages: 'keep', grouping: 'keep' }

describe('ordens independentes de cadernos e páginas', () => {
  const names: [TreeItem['kind'], string][] = [
    ['page', 'página 2'], ['notebook', 'Árvore'],
    ['page', 'Página 10'], ['notebook', 'Nuvem'],
    ['page', 'PAGINA 2'], ['notebook', 'árvore'],
  ]
  const siblings = names.map(([kind, name], index): TreeItem => ({
    id: String(index), kind, name, parentId: null, position: index,
  }))
  it.each<[SortOptions, number[]]>([
    [keep, [0, 1, 2, 3, 4, 5]],
    [{ ...keep, pages: 'asc' }, [0, 1, 4, 3, 2, 5]],
    [{ ...keep, notebooks: 'asc' }, [0, 1, 2, 5, 4, 3]],
    [{ ...keep, notebooks: 'asc', pages: 'desc' }, [2, 1, 0, 5, 4, 3]],
    [{ ...keep, notebooks: 'desc', pages: 'asc' }, [0, 3, 4, 1, 2, 5]],
    [{ ...keep, grouping: 'notebooks-first' }, [1, 3, 5, 0, 2, 4]],
    [{ ...keep, grouping: 'pages-first' }, [0, 2, 4, 1, 3, 5]],
    [{ notebooks: 'asc', pages: 'asc', grouping: 'pages-first' }, [0, 4, 2, 1, 5, 3]],
    [{ notebooks: 'asc', pages: 'desc', grouping: 'notebooks-first' }, [1, 5, 3, 2, 0, 4]],
  ])('aplica %j preservando empates, ordem manual e posições de cada tipo', (options, expected) => {
    const ordered = sortSiblingItems(siblings, options)
    expect(ordered.map((item) => Number(item.id))).toEqual(expected)
  })

  it.each<[SiblingDirection, string[], number[]]>([
    ['up', ['5', '2', '1'], [1, 2, 0, 3, 5, 4]],
    ['down', ['3', '2', '0'], [1, 0, 4, 2, 3, 5]],
    ['up', ['3', '1', '0'], [0, 1, 3, 2, 4, 5]],
    ['down', ['5', '4', '2'], [0, 1, 3, 2, 4, 5]],
    ['up', ['0', '1'], []],
    ['down', ['4', '5'], []],
    ['up', [], []],
  ])('move uma posição %s a seleção %j, respeitando blocos e bordas', (direction, ids, expected) => {
    const after = siblingStepOrders(siblings.toReversed(), ids, direction)
    expect(after.flat().map(item => Number(item.id))).toEqual(expected)
  })
})

describe('ordenação dos filhos diretos em disco', () => {
  let directory: string
  let lib: Library
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'folio-sort-'))
    lib = await Library.open(directory)
  })
  afterEach(async () => {
    await lib.close()
    await rm(directory, { recursive: true, force: true })
  })

  it('move seleções em vários cadernos e na raiz, levando os descendentes de um caderno selecionado', async () => {
    const a = await lib.create('notebook', null, 'A')
    const b = await lib.create('notebook', null, 'B')
    const c = await lib.create('notebook', null, 'C')
    const selection = [b.id]
    for (const parent of [a, b, c]) {
      await lib.create('notebook', parent.id, 'Primeiro')
      const second = await lib.create('page', parent.id, 'Segundo', 'Minha nota')
      selection.push(second.id)
    }
    await lib.stepSiblings(selection.toReversed(), 'up')
    await lib.close()
    lib = await Library.open(directory)
    const after = await lib.list()
    const names = (parentId: string | null) => after.filter(item => item.parentId === parentId).map(item => item.name)
    expect(names(null).slice(-3)).toEqual(['B', 'A', 'C'])
    expect(names(a.id)).toEqual(['Segundo', 'Primeiro'])
    expect(names(b.id)).toEqual(['Primeiro', 'Segundo'])
    expect(names(c.id)).toEqual(['Segundo', 'Primeiro'])
    expect((await lib.readPage(selection[1])).markdown).toBe('Minha nota')
  })

  it('rejeita seleção ou direção inválida e reverte todos os cadernos se uma atualização falhar', async () => {
    const ids: string[] = []
    for (const name of ['Origem A', 'Origem B']) {
      const parent = await lib.create('notebook', null, name)
      await lib.create('page', parent.id, 'Primeira')
      const second = await lib.create('page', parent.id, 'Segunda')
      ids.push(second.id)
    }
    const before = await lib.list()
    const db = new DatabaseSync(join(directory, 'library.sqlite'))
    try {
      db.exec(`CREATE TRIGGER fail_next_group BEFORE UPDATE OF position ON items WHEN OLD.id='${ids[1]}'
        BEGIN SELECT RAISE(ABORT, 'ordenação interrompida'); END;`)
      await expect(lib.stepSiblings([], 'up')).rejects.toThrow('Selecione')
      await expect(lib.stepSiblings([ids[0], randomUUID()], 'up')).rejects.toThrow('não existe')
      await expect(lib.stepSiblings(ids, 'direita' as SiblingDirection)).rejects.toThrow('Direção')
      await expect(lib.stepSiblings(ids, 'up')).rejects.toThrow('interrompida')
      expect(await lib.list()).toEqual(before)
    } finally {
      db.close()
    }
  })

  it('persiste apenas as posições do nível escolhido e conserva IDs, revisões e arquivos', async () => {
    const parent = await lib.create('notebook', null, 'Aulas')
    const ten = await lib.create('page', parent.id, 'Aula 10', '# Dez\r\n')
    const last = await lib.create('notebook', parent.id, 'Zebra')
    const two = await lib.create('page', parent.id, 'Aula 2', '# Dois\n')
    const first = await lib.create('notebook', parent.id, 'Árvore')
    await lib.create('notebook', first.id, 'Segundo')
    await lib.create('notebook', first.id, 'Primeiro')
    const before = await lib.list()
    const snapshots = await Promise.all([lib.readPage(ten.id), lib.readPage(two.id)])
    const files = await readdir(join(directory, 'pages'))
    const options: SortOptions = { pages: 'asc', notebooks: 'desc', grouping: 'pages-first' }

    await lib.sortSiblings(parent.id, options)
    await lib.close()
    lib = await Library.open(directory)
    const after = await lib.list()
    expect(after.filter((item) => item.parentId === parent.id)).toEqual([
      { ...two, position: 0 }, { ...ten, position: 1 },
      { ...last, position: 2 }, { ...first, position: 3 },
    ])
    expect(after.filter((item) => item.parentId !== parent.id)).toEqual(
      before.filter((item) => item.parentId !== parent.id),
    )
    expect(await Promise.all([lib.readPage(ten.id), lib.readPage(two.id)])).toEqual(snapshots)
    expect(await readdir(join(directory, 'pages'))).toEqual(files)
  })

  it('ordena os cadernos na raiz e mantém intactas as páginas e subpastas de cada ramo', async () => {
    const z = await lib.create('notebook', null, 'Zebra')
    const a = await lib.create('notebook', null, 'Árvore')
    const before = await lib.list()
    await lib.sortSiblings(null, { ...keep, pages: 'desc', grouping: 'pages-first' })
    expect(await lib.list()).toEqual(before)
    await lib.sortSiblings(null, { ...keep, notebooks: 'desc' })
    const after = await lib.list()
    const roots = after.filter((item) => item.parentId === null)
    expect(roots.at(0)?.id).toBe(z.id)
    expect(roots.at(-1)?.id).toBe(a.id)
    expect(roots.map((item) => item.position)).toEqual(roots.map((_, i) => i))
    expect(after.filter((item) => item.parentId !== null)).toEqual(before.filter((item) => item.parentId !== null))
  })

  it('não escreve em níveis vazios, unitários ou que já tenham a ordem solicitada', async () => {
    const empty = await lib.create('notebook', null, 'Vazio')
    const single = await lib.create('notebook', null, 'Com um')
    await lib.create('page', single.id, 'Página')
    const sorted = await lib.create('notebook', null, 'Ordenado')
    await lib.create('page', sorted.id, 'A')
    await lib.create('page', sorted.id, 'B')
    const before = await lib.list()
    const db = new DatabaseSync(join(directory, 'library.sqlite'))
    try {
      db.exec("CREATE TRIGGER fail_update BEFORE UPDATE ON items BEGIN SELECT RAISE(ABORT,'escrita inesperada'); END")
      for (const parent of [empty, single, sorted])
        await lib.sortSiblings(parent.id, { ...keep, pages: 'asc' })
    } finally {
      db.close()
    }
    expect(await lib.list()).toEqual(before)
  })

  it('rejeita pai, campos e enumerações inválidos antes de mudar qualquer posição', async () => {
    const before = await lib.list()
    const page = before.find((item) => item.kind === 'page')!
    for (const id of ['../../x', undefined, {}, randomUUID(), page.id]) {
      await expect(lib.sortSiblings(id as string, keep)).rejects.toThrow('caderno')
    }
    for (const value of [
      null, [], {}, { ...keep, recursive: true }, { ...keep, pages: false },
      { ...keep, notebooks: 'descending' }, { ...keep, grouping: 'by-kind' },
    ]) {
      await expect(lib.sortSiblings(null, value as SortOptions)).rejects.toThrow('ordenação')
    }
    expect(await lib.list()).toEqual(before)
  })

  it('desfaz a primeira alteração se o SQLite falhar no meio da nova ordem', async () => {
    const parent = await lib.create('notebook', null, 'Caderno')
    for (const name of ['C', 'A', 'B']) await lib.create('page', parent.id, name, name)
    const before = await lib.list()
    const db = new DatabaseSync(join(directory, 'library.sqlite'))
    try {
      db.exec(`CREATE TRIGGER fail_second BEFORE UPDATE OF position ON items WHEN OLD.name='B'
        BEGIN SELECT RAISE(ABORT, 'ordenação interrompida'); END;`)
      await expect(lib.sortSiblings(parent.id, { ...keep, pages: 'asc' })).rejects.toThrow('interrompida')
      expect(await lib.list()).toEqual(before)
    } finally {
      db.close()
    }
  })
})
