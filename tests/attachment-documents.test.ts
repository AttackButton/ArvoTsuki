// @vitest-environment node
import { mediaPath } from './synthetic/paths'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { importAttachment } from '../electron/document-file'
import { Library } from '../electron/storage'
import type { AttachmentReference, AttachmentAction } from '../src/shared/attachment-state'

let lib: Library
let dir: string
let book: AttachmentReference
const copy = (name: string, clean = false) => ({ type: 'copy', name, clean } as const)
const marker: AttachmentAction = { type: 'mark', label: 'Estudo', boxes: [], page: 1 }

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'folio-readings-'))
  lib = await Library.open(dir)
  book = await importAttachment(dir, mediaPath('duas-paginas.pdf'))
})
afterEach(async () => {
  await lib.close()
  await rm(dir, { recursive: true, force: true })
})

it('separa datas e identidades, preserva links e clona marcações sem reescrever o arquivo', async () => {
  const original = await lib.attachmentDocument(book, marker)
  const annotated = await lib.attachmentDocument(book, { type: 'comment', id: original.marks[0].id, comment: 'Revisar', expectedComment: '' })
  await expect(lib.attachmentDocument(book, { type: 'comment', id: original.marks[0].id, comment: 'Rascunho antigo', expectedComment: '' })).rejects.toThrow('outra aba')
  await expect(lib.attachmentDocument(book, { type: 'removeMark', id: original.marks[0].id, expectedComment: '' })).rejects.toThrow('outra aba')
  const before = Date.now()
  const full = await lib.attachmentDocument(book, copy('Estudo.pdf'))
  expect(full.createdAt).toBe(full.updatedAt)
  expect(Date.parse(full.createdAt)).toBeGreaterThanOrEqual(before)
  expect(full.sourceId).toBe(original.id)
  expect(full.sourceName).toBe(original.name)
  expect(full.id).not.toBe(original.id)
  expect(full.marks[0]).toMatchObject({ label: 'Estudo', comment: 'Revisar' })
  expect(full.marks[0].id).not.toBe(original.marks[0].id)
  const ref = { ...book, documentId: full.id, name: full.name }
  const other = await lib.attachmentDocument(ref, { type: 'position', position: 2 })
  expect(other.updatedAt).toBe(full.updatedAt)
  await lib.attachmentDocument(ref, { type: 'removeMark', id: full.marks[0].id, expectedComment: 'Revisar' })
  await lib.close()
  lib = await Library.open(dir)
  expect(await lib.attachmentDocument(ref)).toMatchObject({ marks: [], position: 2 })
  expect(await lib.attachmentDocument(book)).toMatchObject({ marks: annotated.marks, position: 0, updatedAt: annotated.updatedAt })
  const files = await readdir(join(dir, 'assets'))
  expect(files).toEqual([basename(book.src)])
  expect(await readFile(join(dir, 'assets', files[0]))).toEqual(await readFile(mediaPath('duas-paginas.pdf')))
})

it('preserva alterações de abas diferentes e oferece uma leitura em branco sem afetar a anterior', async () => {
  const [, latest] = await Promise.all([
    lib.attachmentDocument(book, marker),
    lib.attachmentDocument(book, { type: 'position', position: 2 }),
  ])
  expect(latest.marks).toHaveLength(1)
  await lib.attachmentDocument(book, { ...marker, label: 'Trecho', boxes: [[.2, .3, .4, .05]] })
  const clean = await lib.attachmentDocument(book, copy('Revisão', true))
  expect(clean).toMatchObject({ marks: [], position: 0 })
  const full = await lib.attachmentDocument(book, copy('Leitura'))
  expect(full.marks).toHaveLength(2)
  expect(full.position).toBe(2)
  expect(full.marks[1].boxes).toEqual([[.2, .3, .4, .05]])
})

it('exige nome distinto para cada cópia do mesmo documento, mesmo em requisições simultâneas', async () => {
  await expect(lib.attachmentDocument(book, copy(book.name.toUpperCase()))).rejects.toThrow('outro nome')
  const { suggestedName } = await lib.attachmentDocument(book)
  const results = await Promise.allSettled([suggestedName, '  ' + suggestedName.toUpperCase()].map(name =>
    lib.attachmentDocument(book, copy(name))))
  expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected'])
  expect((await lib.attachmentDocument(book)).suggestedName).not.toBe(suggestedName)
})

it('recusa caminhos externos, identificadores inválidos, alterações malformadas e associações com outro arquivo', async () => {
  const full = await lib.attachmentDocument(book, copy('Leitura'))
  const other = '../assets/' + randomUUID() + '.pdf'
  await writeFile(join(dir, 'assets', basename(other)), 'ABC')
  for (const patch of [{ src: '/tmp/a.pdf' }, { src: 'https://example.org/a.pdf' }, { documentId: 'bad' },
    { documentId: full.id, src: other }, { documentId: randomUUID() }])
    await expect(lib.attachmentDocument({ ...book, ...patch }, marker)).rejects.toThrow()
  await expect(lib.attachmentDocument(book, { ...marker, boxes: [[.5, 0, 1, 1]] })).rejects.toThrow()
  await expect(lib.attachmentDocument(book, { type: 'position', position: -2 })).rejects.toThrow()
  expect((await lib.attachmentDocument(book)).marks).toEqual([])
})
