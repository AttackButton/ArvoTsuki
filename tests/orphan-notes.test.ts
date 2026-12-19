// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { LibraryLinkIndex } from '../electron/link-index'
import type { TreeItem } from '../src/shared/api'
import type { IndexedLinkPage } from '../src/shared/link-occurrences'
import { headingLink, notebookLink, noteLink, tableLink } from '../src/shared/note-link'

function page(name: string): TreeItem {
  return { id: randomUUID(), kind: 'page', name, parentId: null, position: 0 }
}

function source(item: TreeItem, ...links: string[]): IndexedLinkPage {
  return { id: item.id, revision: null, links: links.map((href, i) => ({
    href, from: i + 1, to: i + 2, label: 'Link', before: '', after: '',
  })) }
}

it('só conta links entre notas ativas distintas, inclusive títulos e tabelas, em qualquer ordem', () => {
  const index = new LibraryLinkIndex(() => '')
  const book: TreeItem = { ...page('Estudos'), kind: 'notebook' }
  const a = page('A'), b = page('B'), c = page('C'), d = page('D'), e = page('E')
  const items = [book, a, b, c, d, e]
  const trash = page('Lixeira')
  const drafts = [
    source(a, noteLink(b.id), noteLink(b.id), headingLink(c.id, randomUUID())),
    source(b, tableLink(d.id, randomUUID()).toUpperCase()),
    source(c, noteLink(b.id)),
    source(d),
    source(e, noteLink(e.id), headingLink(e.id, randomUUID()), notebookLink(book.id), noteLink(trash.id),
      noteLink(randomUUID()), notebookLink(a.id), 'https://example.org'),
    source(trash, noteLink(a.id), noteLink(e.id)),
  ]
  expect(index.query(items, { drafts })).not.toHaveProperty('orphans')
  const options = { orphans: true, drafts }
  const result = index.query(items, options)
  expect(result.orphans).toEqual([{ id: a.id, isolated: false }, { id: e.id, isolated: true }])
  expect(result.rows).toEqual([])
  expect(result.unreadable).toBe(0)
  expect(index.query(items.toReversed(), options).orphans).toEqual(result.orphans!.toReversed())
  const cycle = index.query(items, { ...options, drafts: [...drafts, source(d, noteLink(a.id))] })
  expect(cycle.orphans).toEqual([{ id: e.id, isolated: true }])
  expect(() => index.query(items, { orphans: 'false' as unknown as boolean })).toThrow('Consulta de links inválida')
})

it('usa os rascunhos sobre o índice, sinaliza leituras incompletas e considera a retirada de uma nota', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'folio-orphans-'))
  const file = (id: string) => join(directory, id + '.md')
  const index = new LibraryLinkIndex(file)
  const a = page('A'), b = page('B'), unreadable = page('Falha')
  const items = [a, b, unreadable]
  try {
    await Promise.all([a, b].map(item => writeFile(file(item.id), 'revisão')))
    const pages = [source(a, noteLink(b.id)), source(b)]
    const changes = await index.changed(items)
    index.update(changes.map(change => ({ ...change, page: pages.find(page => page.id === change.id)! })))
    expect(index.query(items, { orphans: true })).toMatchObject({
      unreadable: 1, orphans: [{ id: a.id, isolated: false }],
    })
    expect(index.query(items, { orphans: true, drafts: [source(a), source(b, noteLink(a.id))] }).orphans)
      .toEqual([{ id: b.id, isolated: false }])
    expect(index.query([b], { orphans: true })).toMatchObject({
      unreadable: 0, orphans: [{ id: b.id, isolated: true }],
    })
  } finally { await rm(directory, { recursive: true, force: true }) }
})
