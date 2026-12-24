// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { LibraryLinkIndex } from '../electron/link-index'
import type { TreeItem } from '../src/shared/api'
import { LINK_PAGE_SIZE, CARD_HEADING_LIMIT, type MediaCard, type PdfCard } from '../src/shared/link-occurrences'
import { headingLink, notebookLink, noteLink, tableLink } from '../src/shared/note-link'

it('pagina por ocorrência, substitui a contribuição de um rascunho e invalida alterações e remoções', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'folio-link-index-'))
  const a = randomUUID(), b = randomUUID()
  const items: TreeItem[] = [a, b].map((id, position) => ({ id, name: 'Origem', kind: 'page', parentId: null, position }))
  const file = (id: string) => join(directory, id + '.md')
  const entry = (from: number) => ({ href: 'https://example.org', label: 'Mesmo', from, to: from + 1, before: '', after: '' })
  try {
    await Promise.all([a, b].map(id => writeFile(file(id), 'uma revisão')))
    const index = new LibraryLinkIndex(file)
    for (const change of await index.changed(items)) {
      const count = change.id === a ? LINK_PAGE_SIZE : 2
      index.update([{ ...change, page: { id: change.id, revision: 'a', links: Array.from({ length: count }, (_, i) => entry(3 * i)) } }])
    }
    expect(await index.changed(items)).toEqual([])
    const result = index.query(items, { offset: LINK_PAGE_SIZE })
    expect(result).toMatchObject({ total: LINK_PAGE_SIZE + 2, matches: LINK_PAGE_SIZE + 2, unreadable: 0 })
    expect(result.rows.map(row => row.sourcePath)).toEqual(['Origem (2/2)', 'Origem (2/2)'])
    expect(index.query(items, { drafts: [{ id: a, revision: null, links: [] }] }).total).toBe(2)
    const href = entry(0).href
    expect(index.query(items, { countHrefs: [href, href] }).destinationCounts).toEqual({ [href]: LINK_PAGE_SIZE + 2 })
    expect(index.query(items, { countHrefs: [href], drafts: [{ id: a, revision: null, links: [] }] }).destinationCounts)
      .toEqual({ [href]: 2 })
    await writeFile(file(b), 'duas revisões')
    const [changed] = await index.changed(items, [b])
    expect(changed.id).toBe(b)
    index.update([{ ...changed, page: null }])
    expect(await index.changed(items, [b])).toEqual([])
    expect(index.query(items.filter(item => item.id === a), {}).total).toBe(LINK_PAGE_SIZE)
    expect(index.query(items, {}).unreadable).toBe(1)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

it('preserva repetições de PDF, dá prioridade ao rascunho e valida os locais enviados ao índice', async () => {
  const id = randomUUID(), file = randomUUID()
  const items: TreeItem[] = [{ id, name: 'Aula', kind: 'page', parentId: null, position: 0 }]
  const index = new LibraryLinkIndex(() => import.meta.filename)
  const [change] = await index.changed(items)
  const card = { file, reading: file }
  const pdfCards = [{ ...card, pos: 0, heading: '' }, { ...card, pos: 23, heading: 'Aula' }]
  const page = { id, revision: 'r', links: [], pdfCards }
  index.update([{ ...change, page }])
  const draft = (cards: PdfCard[]) => ({ pdfCards: true, drafts: [{ ...page, pdfCards: cards }] })
  const moved = { ...card, pos: 42, heading: 'Revisão' }
  expect(index.query(items, draft([card])).pdfCards).toEqual({ [id]: [card] })
  expect(index.query(items, draft([moved])).pdfCards).toEqual({ [id]: [moved] })
  expect(index.query(items, draft([])).pdfCards).toEqual({})
  expect(index.query(items, { pdfCards: true }).pdfCards).toEqual({ [id]: pdfCards })
  for (const invalid of [{ pos: -1 }, { pos: 1.5 }, { pos: 2 ** 53 }, { heading: 'x'.repeat(CARD_HEADING_LIMIT + 1) }]) {
    const query = draft([{ ...moved, ...invalid }])
    expect(() => index.query(items, query)).toThrow(/inválida/)
    expect(() => index.update([{ ...change, page: query.drafts[0] }])).toThrow(/inválido/)
  }
})

it('retorna imagens, vídeos e áudios por nota, substitui o conteúdo pelo rascunho e valida os resultados', async () => {
  const id = randomUUID(), file = randomUUID()
  const items: TreeItem[] = [{ id, name: 'Aula', kind: 'page', parentId: null, position: 0 }]
  const index = new LibraryLinkIndex(() => import.meta.filename)
  const [change] = await index.changed(items)
  const video: MediaCard = { file, reading: file, kind: 'video', pos: 0, heading: '' }
  const image: MediaCard = { file: randomUUID(), reading: randomUUID(), kind: 'image', pos: 18, heading: 'Fluxo' }
  const audio: MediaCard = { file: randomUUID(), reading: randomUUID(), kind: 'audio', pos: 30, heading: 'Diálogo' }
  const mediaCards = [video, image, { ...video, pos: 25 }, audio]
  const page = { id, revision: 'r', links: [], mediaCards }
  index.update([{ ...change, page }])
  expect(index.query(items, { pdfCards: true }).mediaCards).toBeUndefined()
  expect(index.query(items, { mediaCards: true }).pdfCards).toBeUndefined()
  expect(index.query(items, { mediaCards: true, pdfCards: true })).toMatchObject({
    total: 0, mediaCards: { [id]: mediaCards }, pdfCards: {},
  })
  expect(index.query(items, { mediaCards: true, drafts: [{ ...page, mediaCards: [] }] }).mediaCards).toEqual({})
  for (const invalid of [{ kind: 'file' }, { pos: -1 }, { pos: undefined }, { heading: undefined }, { file: 'x' }, { reading: 'x' }]) {
    const draft = { ...page, mediaCards: [{ ...image, ...invalid } as MediaCard] }
    expect(() => index.query(items, { mediaCards: true, drafts: [draft] })).toThrow(/inválida/)
    expect(() => index.update([{ ...change, page: draft }])).toThrow(/inválido/)
  }
})

it('conta juntos os cartões do mesmo vídeo do YouTube apenas quando o instante de início coincide', () => {
  const id = randomUUID()
  const items: TreeItem[] = [{ id, name: 'Aula', kind: 'page', parentId: null, position: 0 }]
  const index = new LibraryLinkIndex(() => '')
  const video = 'https://www.youtube.com/watch?v=jQZ12jmwx7w'
  const first = video + '&t=191s', next = video + '&t=192s'
  const links = [video, first, next, first].map((href, from) => ({ href, from, to: from + 1, label: 'Aula', before: '', after: '' }))
  const drafts = [{ id, revision: null, links }]
  const result = index.query(items, { drafts, countHrefs: [video, first, next], href: first, offset: 0 })
  expect(result.destinationCounts).toEqual({ [video]: 1, [first]: 2, [next]: 1 })
  expect(result.rows.map(row => row.from)).toEqual([1, 3])
})

it('calcula os contadores solicitados como Quem cita este destino e filtra os resultados antes de paginar', () => {
  const id = randomUUID()
  const items: TreeItem[] = [{ id, name: 'Origem', kind: 'page', parentId: null, position: 0 }]
  const book = notebookLink(randomUUID()), page = noteLink(id), heading = headingLink(id, randomUUID())
  const site = 'https://example.org/Tema', mail = 'mailto:leitura@example.org'
  const hrefs = [...Array<string>(LINK_PAGE_SIZE).fill(site), site.toLowerCase(), page, page.toUpperCase(), heading, book, mail]
  const drafts = [{ id, revision: null, links: hrefs.map((href, i) => ({
    from: i * 2 + 1, to: i * 2 + 2, href, label: 'Rótulo ' + i, before: '', after: '',
  })) }]
  const index = new LibraryLinkIndex(() => '')
  const countHrefs = [site, page.toUpperCase(), page, heading, book, 'https://example.org/ausente']
  const counts = index.query(items, { drafts, countHrefs }).destinationCounts
  expect(counts).toEqual({ [site]: LINK_PAGE_SIZE, [page]: 2, [heading]: 1, [book]: 1, 'https://example.org/ausente': 0 })
  for (const [href, count] of Object.entries(counts)) {
    expect(index.query(items, { drafts, href, offset: 0 }).matches).toBe(count)
  }
  const internal = index.query(items, { drafts, kind: 'internal', offset: 0, countHrefs })
  expect(internal.destinationCounts).toEqual(counts)
  expect(internal.total).toBe(hrefs.length)
  expect(internal.matches).toBe(4)
  expect(internal.rows.map(row => row.href)).toEqual([page, page.toUpperCase(), heading, book])
  const external = index.query(items, { drafts, kind: 'external', offset: LINK_PAGE_SIZE })
  expect(external.matches).toBe(LINK_PAGE_SIZE + 2)
  expect(external.rows.map(row => row.href)).toEqual([site.toLowerCase(), mail])
  expect(index.query(items, { drafts, href: heading, kind: 'external', offset: 0 }).matches).toBe(1)
})

it('agrupa referências externas à seleção por entrada, incluindo âncoras e rascunhos sem contar fontes duas vezes', () => {
  const folder = randomUUID(), page = randomUUID(), archived = randomUUID()
  const source = randomUUID(), second = randomUUID()
  const items: TreeItem[] = [
    { id: folder, kind: 'notebook', name: 'Caderno', position: 0, parentId: null },
    { id: page, kind: 'page', name: 'Também removida', position: 0, parentId: folder },
    { id: source, kind: 'page', name: 'Primeira', position: 1, parentId: null },
    { id: second, kind: 'page', name: 'Outra', position: 2, parentId: null },
  ]
  const heading = headingLink(page, randomUUID()), table = tableLink(page, randomUUID())
  const draft = (id: string, hrefs: string[]) => ({
    id, revision: 'rascunho', links: hrefs.map((href, i) => ({
      from: i * 2 + 1, to: i * 2 + 2, href, label: 'Citação', before: '', after: '',
    })),
  })
  const drafts = [
    draft(source, [heading, table, notebookLink(folder), noteLink(archived), 'https://example.org']),
    draft(second, [noteLink(page).toUpperCase(), noteLink(page), noteLink(randomUUID())]),
    draft(page, [noteLink(page), notebookLink(folder)]),
  ]
  const index = new LibraryLinkIndex(() => '')
  const referenceGroups = { [folder]: [folder, page], [archived]: [archived] }
  const counts = index.query(items, { drafts, referenceGroups })
  expect(counts.referenceCounts).toEqual({
    [folder]: { links: 5, notes: 2 }, [archived]: { links: 1, notes: 1 },
  })
  expect(counts.rows).toEqual([])
  const result = index.query(items, { drafts, referenceGroups: { [folder]: [folder, page] }, offset: 0 })
  expect(result.matches).toBe(5)
  expect(result.rows.find(row => row.href === heading)).toMatchObject({ sourcePath: 'Primeira', pageId: source, from: 1 })
  expect(result.rows.find(row => row.href === table)).toMatchObject({ pageId: source, from: 3 })
  expect(result.rows.filter(row => row.pageId === second).map(row => row.occurrenceNumber)).toEqual([1, 2])
  expect(index.query(items, { referenceGroups, drafts: drafts.slice(0, 1) }).unreadable).toBe(1)
  expect(() => index.query(items, { referenceGroups: { [folder]: [folder, 'inválido'] } })).toThrow(/inválido/)
  expect(() => index.query(items, { referenceGroups: { ...referenceGroups, [page]: [page] } })).toThrow(/repetido/)
})
