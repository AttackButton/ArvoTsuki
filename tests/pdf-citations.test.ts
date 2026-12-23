import { mediaPath } from './synthetic/paths'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { importAttachment } from '../electron/document-file'
import { Library } from '../electron/storage'
import { readingForReference, type Reading } from '../src/editor/attachment-reading'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { documentLinks } from '../src/editor/link-occurrences'
import { changeCitationFormat } from '../src/editor/pdf-citation-edit'
import type { PdfEdit, PdfPosition, PdfWorkspace } from '../src/editor/pdf-workspace'
import type { DesktopAPI, Preferences } from '../src/shared/api'
import type { ReadingMark } from '../src/shared/attachment-state'
import { pdfDestination, pdfFormats, pdfHref } from '../src/shared/pdf-link'
import { createPdfWorkspace } from '../src/ui/pdf-citations'
import { loadSession, type PageSession } from '../src/ui/PageSession'

let root: string, library: Library, api: DesktopAPI, workspace: PdfWorkspace, reading: Reading
let first: string, second: string, preferences: Preferences
const sessions = new Map<string, PageSession>()
const mark = (): ReadingMark => ({
  id: randomUUID(), page: 1, label: 'Um trecho com [colchetes] e “aspas”', color: '#fbb14d',
  kind: 'highlight', boxes: [[.2, .15, .4, .03]], more: [{ page: 2, boxes: [[.2, .1, .4, .05]] }],
})
const send = (entry: ReadingMark, ...targets: PdfPosition[]): PdfEdit => ({
  before: [], after: [entry], send: { targets, marks: [entry], color: 'mark', format: 'panel', copy: false },
})
const doc = async (id: string) => parseDocument((await library.readPage(id)).markdown)
const links = async (id: string) => documentLinks(await doc(id))

async function open(id: string) {
  const tab = await loadSession({
    readPage: api.readPage, savePage: api.savePage, saveYoutubePositions: vi.fn(),
    openLink: vi.fn(), importImage: vi.fn(), importClipboardImages: vi.fn(),
  }, id, { mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }) }, vi.fn(), vi.fn())
  sessions.set(id, tab)
  return tab
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'folio-pdf-citations-'))
  library = await Library.open(root)
  preferences = await library.preferences()
  const ref = await importAttachment(root, mediaPath('duas-paginas.pdf'))
  reading = readingForReference(ref, library.attachmentDocument.bind(library))!
  first = (await library.create('page', null, 'Estudo', 'Introdução')).id
  second = (await library.create('page', null, 'Resumo', 'Antes\n\nDepois')).id
  const pages = await library.list()
  api = {
    readPage: library.readPage.bind(library), savePage: library.savePage.bind(library),
    saveHeadingFolds: library.saveHeadingFolds.bind(library), copyDraft: vi.fn(async () => {}),
    changedLinkPages: library.changedLinkPages.bind(library), indexLinkPages: library.indexLinkPages.bind(library),
    queryLinks: library.queryLinks.bind(library),
    headers: library.headers.bind(library), attachmentDocument: vi.fn(library.attachmentDocument.bind(library)),
  } as unknown as DesktopAPI
  workspace = createPdfWorkspace({
    api, sessions, pages: () => pages, current: () => first, preferences: () => preferences,
    create: vi.fn(), follow: vi.fn(), show: vi.fn(),
  })
})

afterEach(async () => {
  for (const { editor } of sessions.values()) editor.destroy()
  sessions.clear()
  await library.close()
  await rm(root, { recursive: true, force: true })
})

it('exige o cartão real da leitura antes de consultar a marcação, inclusive durante o recorte', async () => {
  const entry = mark()
  await workspace.edit(reading, send(entry, { pageId: second, at: 'end' }))
  const [citation] = await links(second)
  const dest = pdfDestination(citation.href)!
  const card = '<figure data-notarium="document"><a href="' + reading.ref.src + '">Livro.pdf</a></figure>'
  const save = async (text: string) => library.savePage(first, text, (await library.readPage(first)).revision)
  await save(['~~~html', card, '~~~'].join('\n'))
  await expect(workspace.locate(dest)).rejects.toThrow('nenhuma nota ativa')
  expect(api.attachmentDocument).not.toHaveBeenCalled()
  await save(card)
  await expect(workspace.locate({ ...dest, file: randomUUID() })).rejects.toThrow('nenhuma nota ativa')
  expect(api.attachmentDocument).not.toHaveBeenCalled()
  await expect(workspace.locate(dest)).resolves.toMatchObject({ pages: [{ id: first, property: false }], mark: entry })
  const tab = await open(first)
  tab.editor.commands.clearContent()
  await expect(workspace.locate(dest)).rejects.toThrow('nenhuma nota ativa')
  tab.editor.commands.undo()
  await expect(workspace.locate(dest)).resolves.toMatchObject({ mark: entry })
  await tab.writer.flush()
  await library.remove(first)
  await expect(workspace.locate(dest)).rejects.toThrow('nenhuma nota ativa')
  await library.restore(first, null)
  await expect(workspace.locate(dest)).resolves.toMatchObject({ mark: entry })
  expect(await links(second)).toEqual([citation])
})

it('distingue a marcação apagada e volta ao destino exato ao desfazer sem mudar o link', async () => {
  const entry = mark()
  await workspace.edit(reading, send(entry, { pageId: second, at: 'end' }))
  const dest = pdfDestination((await links(second))[0].href)!
  const snapshot = await library.readPage(first)
  const card = '<figure data-notarium="document"><a href="' + reading.ref.src + '">Livro.pdf</a></figure>'
  await library.savePage(first, card, snapshot.revision)
  await workspace.edit(reading, { before: [entry], after: [] })
  await expect(workspace.locate(dest)).rejects.toThrow('Esta marcação não existe mais no PDF.')
  await workspace.undo(reading)
  await expect(workspace.locate(dest)).resolves.toMatchObject({ mark: entry })
  expect(pdfDestination((await links(second))[0].href)).toEqual(dest)
})

it('preserva os destinos internos no Markdown e rejeita caminhos, páginas e estilos inválidos', () => {
  const target = { reading: reading.id, file: reading.id, origin: first, occurrence: randomUUID(),
    mark: randomUUID(), page: 2, format: 'text' as const, color: 'none' }
  for (const format of pdfFormats) {
    const href = pdfHref({ ...target, format })
    const [link] = documentLinks(parseDocument(serializeMarkdown(parseDocument('[Trecho](' + href + ')'))))
    expect(pdfDestination(link.href)).toEqual({ ...target, format })
  }
  for (const invalid of [{ reading: '' }, { file: '../assets/file.pdf' }, { mark: 'x' },
    { origin: 'file:///tmp/a' }, { occurrence: '%2e' }, { page: 0 }, { page: 2.3 },
    { page: 1_000_000_000 }, { color: 'red' }, { color: 'fff;display:none' }]) {
    expect(pdfDestination(pdfHref({ ...target, ...invalid }))).toBeUndefined()
  }
  const href = pdfHref(target)
  expect(pdfDestination(href.replace(/[a-f0-9-]{36}/g, id => id.toUpperCase()))).toEqual(target)
  expect(pdfHref({ ...target, file: target.file.toUpperCase() })).toBe(href)
  for (const bad of [href + '?name=x', href + '#fragment', href.replace('/text/', '/other/'), href + '/extra'])
    expect(pdfDestination(bad)).toBeUndefined()
})

it('envia à aba com rascunho e à nota fechada, indexa cada ocorrência e desfaz em conjunto', async () => {
  const session = await open(first)
  session.editor.commands.insertContentAt(1, 'Minha ')
  const draft = session.editor.state.doc
  const closed = await doc(second)
  const preview = await workspace.positions(second)
  const entry = mark()
  const action = send(entry, { pageId: first, at: 'end' },
    { pageId: second, at: preview.blocks[0].at, revision: preview.revision })
  action.send!.copy = true
  await workspace.edit(reading, action)
  expect((await doc(first)).toJSON()).toEqual(session.editor.state.doc.toJSON())
  expect((await doc(second)).child(1).textContent).toContain(entry.label)
  expect((await reading.read()).marks).toEqual([entry])
  const rows = await workspace.links(reading.id)
  expect(rows.map(r => r.pageId).sort()).toEqual([first, second].sort())
  const clipboard = vi.mocked(api.copyDraft).mock.calls[0][0]
  const [copied] = documentLinks(parseDocument(clipboard))
  const destinations = [...rows, copied].map(r => pdfDestination(r.href)!)
  expect(new Set(destinations.map(d => d.occurrence)).size).toBe(3)
  for (const destination of destinations) expect(destination).toMatchObject({
    origin: first, reading: reading.id, file: reading.id, mark: entry.id, color: 'fbb14d', format: 'panel',
  })
  await workspace.undo(reading)
  expect(session.editor.state.doc.eq(draft)).toBe(true)
  expect((await doc(second)).toJSON()).toEqual(closed.toJSON())
  expect((await reading.read()).marks).toEqual([])
  expect(await workspace.links(reading.id)).toEqual([])
  session.editor.commands.undo()
  await session.writer.flush()
  expect((await doc(first)).textContent).toBe('Introdução')
})

it('recusa prévias obsoletas, notas protegidas e inserção no cursor sem sessão antes de alterar a leitura', async () => {
  const preview = await workspace.positions(second)
  await library.savePage(second, 'Edição externa', preview.revision)
  const begin = { pageId: first, at: 'start' } as const
  const stale = { pageId: second, at: preview.blocks[0].at, revision: preview.revision }
  await expect(workspace.edit(reading, send(mark(), begin, stale))).rejects.toThrow('mudou')
  await expect(workspace.edit(reading, send(mark(), { pageId: second, at: 'cursor' }))).rejects.toThrow('mudou')
  preferences.readOnlyPageIds = [second]
  await expect(workspace.edit(reading, send(mark(), begin, { pageId: second, at: 'end' }))).rejects.toThrow()
  expect((await doc(second)).textContent).toBe('Edição externa')
  expect(await links(first)).toEqual([])
  expect((await reading.read()).marks).toEqual([])
})

it('recupera a primeira nota e a marca se a escrita na segunda falhar e mantém a fila utilizável', async () => {
  const session = await open(first)
  const before = session.editor.state.doc
  const action = send(mark(), { pageId: first, at: 'cursor' }, { pageId: second, at: 'end' })
  const save = vi.spyOn(api, 'savePage').mockRejectedValueOnce(Error('Disco cheio'))
  await expect(workspace.edit(reading, action)).rejects.toThrow('Disco cheio')
  expect(session.editor.state.doc.eq(before)).toBe(true)
  expect((await doc(first)).toJSON()).toEqual(before.toJSON())
  expect(await links(second)).toEqual([])
  expect((await reading.read()).marks).toEqual([])
  await expect(workspace.undo(reading)).rejects.toThrow('Nenhuma alteração')
  save.mockRestore()
  await workspace.edit(reading, action)
  expect(await workspace.links(reading.id)).toHaveLength(2)
  await workspace.undo(reading)
})

it('recusa a escrita quando a sessão é fechada durante o envio e recupera a marca', async () => {
  const session = await open(first)
  const unsubscribe = reading.listen(() => sessions.delete(first))
  try {
    await expect(workspace.edit(reading, send(mark(), { pageId: first, at: 'cursor' }))).rejects.toThrow('mudou')
    expect(await links(first)).toEqual([])
    expect((await reading.read()).marks).toEqual([])
  } finally {
    unsubscribe()
    session.editor.destroy()
  }
})

it('preserva a edição concorrente e o destino do link se o retorno ao estado anterior for inseguro', async () => {
  const entry = mark()
  const action = send(entry, { pageId: first, at: 'end' })
  action.send!.copy = true
  vi.mocked(api.copyDraft).mockImplementationOnce(async () => {
    const saved = await library.readPage(first)
    await library.savePage(first, saved.markdown + '\n\nContribuição posterior', saved.revision)
    throw Error('Falha da área de transferência')
  })
  await expect(workspace.edit(reading, action)).rejects.toThrow('incompleta')
  expect((await doc(first)).textContent).toContain('Contribuição posterior')
  const [row] = await workspace.links(reading.id)
  expect(pdfDestination(row.href)?.mark).toBe(entry.id)
  expect((await reading.read()).marks).toEqual([entry])
})

it('não deixa uma citação sem destino se falhar a gravação das dobras de uma nota fechada', async () => {
  const snapshot = await library.readPage(second)
  const revision = await library.savePage(second, '# Título\n\nConteúdo', snapshot.revision)
  await library.saveHeadingFolds(second, revision, [0])
  const entry = mark()
  vi.spyOn(api, 'saveHeadingFolds').mockRejectedValueOnce(Error('Falha nas dobras'))
  const action = send(entry, { pageId: second, at: 'start' })
  await expect(workspace.edit(reading, action)).rejects.toThrow('Falha nas dobras')
  expect(await links(second)).toEqual([])
  expect((await reading.read()).marks).toEqual([])
  expect((await doc(second)).textContent).toBe('TítuloConteúdo')
  expect((await library.readPage(second)).headingFolds).toEqual([0])
  await workspace.edit(reading, action)
  expect((await library.readPage(second)).headingFolds).toEqual([(await doc(second)).firstChild!.nodeSize])
  await workspace.undo(reading)
  expect((await library.readPage(second)).headingFolds).toEqual([0])
})

it('move uma ocorrência sem trocar seu destino e recusa desfazer sobre edições posteriores', async () => {
  const entry = mark()
  await workspace.edit(reading, send(entry, { pageId: first, at: 'end' }))
  const [row] = await workspace.links(reading.id)
  await workspace.edit(reading, { before: [], after: [], remove: [row], moveTo: { pageId: second, at: 'start' } })
  expect(await links(first)).toEqual([])
  expect((await links(second))[0].href).toBe(row.href)
  await workspace.undo(reading)
  expect((await links(first))[0].href).toBe(row.href)
  expect(await links(second)).toEqual([])
  const snapshot = await library.readPage(first)
  await library.savePage(first, snapshot.markdown + '\n\nTexto novo', snapshot.revision)
  await expect(workspace.undo(reading)).rejects.toThrow('mudou')
  expect((await doc(first)).textContent).toContain('Texto novo')
  expect((await reading.read()).marks).toEqual([entry])
})

it('altera só a apresentação clicada, mantém identidade e cor e usa o desfazer da nota', async () => {
  const entry = mark()
  await workspace.edit(reading, send(entry, { pageId: second, at: 'end' }))
  const [saved] = await links(second)
  const link = '[Alias](' + saved.href + ')'
  await library.savePage(first, link + ' e ' + link, (await library.readPage(first)).revision)
  const { editor, writer } = await open(first)
  const before = editor.state.doc
  const [firstCopy, other] = documentLinks(before)
  const reader = { attachmentDocument: library.attachmentDocument.bind(library) }
  const source = { href: other.href, pos: other.from, label: other.label }
  await changeCitationFormat(reader, editor, source, 'page')
  await writer.flush()
  const [untouched, changed] = await links(first)
  expect(untouched.href).toBe(firstCopy.href)
  expect(untouched.label).toBe('Alias')
  expect(changed.label).toBe('Pág. 1')
  expect(pdfDestination(changed.href)).toEqual({ ...pdfDestination(saved.href), format: 'page' })
  expect((await reading.read()).marks).toEqual([entry])
  await expect(changeCitationFormat(reader, editor, source, 'dots')).rejects.toThrow('O link mudou')
  editor.commands.undo()
  await writer.flush()
  expect((await doc(first)).toJSON()).toEqual(before.toJSON())
})

it('separa no índice as leituras independentes que compartilham o mesmo PDF', async () => {
  const entry = mark()
  await workspace.edit(reading, send(entry, { pageId: first, at: 'end' }))
  const copy = await library.attachmentDocument(reading.ref, { type: 'copy', name: 'Segunda leitura', clean: false })
  const other = readingForReference({ ...reading.ref, documentId: copy.id }, library.attachmentDocument.bind(library))!
  expect(await workspace.links(other.id)).toEqual([])
  const action = send(copy.marks[0], { pageId: second, at: 'end' })
  await workspace.edit(other, { ...action, after: [] })
  const [row] = await workspace.links(other.id)
  expect(pdfDestination(row.href)).toMatchObject({ reading: copy.id, file: reading.id, mark: copy.marks[0].id })
  await workspace.undo(other)
  expect(await workspace.links(other.id)).toEqual([])
  expect((await workspace.links(reading.id)).map(row => row.pageId)).toEqual([first])
  expect((await other.read()).marks).toEqual(copy.marks)
})

it('valida a operação inteira e preserva as demais marcações quando outra aba altera a leitura', async () => {
  const first = mark(), second = mark()
  const invalidMarks: ReadingMark[] = [
    { ...first, color: 'red' }, { ...first, more: [{ page: 1, boxes: first.boxes }] },
    { ...first, point: [-1, .5] }, { ...first, more: [{ page: 2, boxes: [] }] },
    { ...first, boxes: new Array(2) }, { ...first, boxes: [], more: undefined },
    { ...first, kind: 'bookmark' }, { ...first, kind: 'comment' },
    { ...first, kind: 'crop' }, { ...first, kind: 'crop', more: undefined, boxes: [] },
  ]
  for (const invalid of invalidMarks) {
    await expect(workspace.edit(reading, { before: [], after: [second, invalid] })).rejects.toThrow('inválida')
  }
  await workspace.edit(reading, { before: [], after: [first] })
  await reading.change({ type: 'editMarks', before: [], after: [second] })
  await reading.change({ type: 'position', position: 2 })
  await workspace.undo(reading)
  expect(await reading.read()).toMatchObject({ marks: [second], position: 2 })
  const stale = { ...second, color: '#ff0000' }
  await expect(workspace.edit(reading, { before: [stale], after: [] })).rejects.toThrow('outra aba')
  expect((await reading.read()).marks).toEqual([second])
})

it('restaura a marca removida mesmo se uma das notas recusar a recuperação', async () => {
  const source = mark()
  await workspace.edit(reading, send(source, { pageId: first, at: 'end' }, { pageId: second, at: 'end' }))
  const rows = await workspace.links(reading.id)
  const save = api.savePage
  vi.spyOn(api, 'savePage').mockImplementationOnce(save).mockRejectedValue(Error('Disco cheio'))
  await expect(workspace.edit(reading, { before: [source], after: [], remove: rows })).rejects.toThrow('incompleta')
  expect((await reading.read()).marks[0]).toMatchObject(source)
  expect(await workspace.links(reading.id)).toHaveLength(1)
})
