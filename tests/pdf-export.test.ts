// @vitest-environment node
import { mediaPath } from './synthetic/paths'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { degrees, PDFDocument, PDFHexString, PDFName } from 'pdf-lib'
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { expect, it, vi } from 'vitest'
import { DocumentReads, importAttachment } from '../electron/document-file'
import { AnnotatedPdfExporter, type PdfExportJob } from '../electron/pdf-export'
import { annotatedPdf } from '../electron/pdf-export-worker'
import { Library } from '../electron/storage'
import type { ReadingMark } from '../src/shared/attachment-state'

const fixture = mediaPath('duas-paginas.pdf')
const mark = (values: Partial<ReadingMark>): ReadingMark => ({
  id: randomUUID(), page: 1, label: 'Página 1', boxes: [], ...values,
})
async function generate(job: PdfExportJob) {
  const result = await annotatedPdf(job)
  if (result === 'signed') throw Error('signed')
  return new Uint8Array(result)
}

// Check interoperability with a different decoder from the one writing the file.
async function inspect(bytes: Uint8Array, check: (pdf: PDFDocumentProxy) => Promise<void>) {
  const task = getDocument({ data: new Uint8Array(bytes), standardFontDataUrl: resolve('node_modules/pdfjs-dist/standard_fonts') + '/' })
  try { await check(await task.promise) } finally { await task.destroy() }
}

it.each([false, true])('preserva o sumário e as anotações originais com comentários novos = %s', async includeComments => {
  const original = await generate({ bytes: await readFile(fixture), includeComments: true, marks: [
    mark({ label: 'Introdução' }),
    mark({ kind: 'comment', point: [.5, .5], comment: 'Comentário original' }),
  ] })
  const result = await generate({ bytes: original, includeComments, marks: [
    mark({ kind: 'bookmark', page: 2, point: [.25, .75], label: 'Revisão', comment: 'Ler novamente' }),
    mark({ kind: 'highlight', boxes: [[.1, .2, .3, .1], [.1, .3, .1, .1]], color: '#468ace',
      comment: 'Observação à margem', more: [{ page: 2, boxes: [[.1, .2, .3, .1]] }] }),
    mark({ kind: 'crop', boxes: [[.125, .25, .25, .5]], color: '#12ee26' }),
    mark({ kind: 'comment', page: 2, comment: 'Anotação ✨', point: [.25, .5] }),
    mark({ kind: 'quote', boxes: [[.125, .25, .25, .125]] }),
  ] })
  await inspect(result, async pdf => {
    const outline = await pdf.getOutline()
    expect(outline?.map(item => item.title)).toEqual(['Introdução', 'Revisão'])
    const dest = outline?.[1].dest
    expect(Array.isArray(dest) && await pdf.getPageIndex(dest[0])).toBe(1)
    expect(Array.isArray(dest) && dest.slice(1)).toEqual([{ name: 'XYZ' }, 50, 35, null])
    const first = await pdf.getPage(1)
    const entries = await first.getAnnotations()
    expect(entries.map(a => a.subtype)).toEqual(['Text', 'Highlight', 'Square'])
    expect(entries[0].contentsObj.str).toBe('Comentário original')
    expect(entries[1].contentsObj.str).toBe(includeComments ? 'Observação à margem' : '')
    expect(entries[1].quadPoints).toHaveLength(16)
    expect([...entries[1].color]).toEqual([0x46, 0x8a, 0xce])
    expect(entries[2].rect).toEqual([25, 35, 75, 105])
    expect([...entries[2].color]).toEqual([0x12, 0xee, 0x26])
    expect((await first.getTextContent()).items).toContainEqual(expect.objectContaining({ str: 'Orbita 1' }))
    const second = await (await pdf.getPage(2)).getAnnotations()
    expect(second.map(a => [a.subtype, a.contentsObj.str])).toEqual(includeComments
      ? [['Text', 'Ler novamente'], ['Highlight', ''], ['Text', 'Anotação ✨']]
      : [['Highlight', '']])
  })
})

it('converte coordenadas do leitor em páginas recortadas, deslocadas e giradas', async () => {
  const original = await PDFDocument.create()
  for (const rotation of [0, 90, 180, 270]) {
    const page = original.addPage()
    page.setMediaBox(10, 20, 300, 500)
    page.setCropBox(20, 30, 200, 400)
    page.setRotation(degrees(rotation))
  }
  const bytes = await generate({
    bytes: new Uint8Array(await original.save()), includeComments: false,
    marks: [1, 2, 3, 4].map(page => mark({ page, boxes: [[.125, .25, .25, .125]] })),
  })
  await inspect(bytes, async pdf => {
    for (const index of [1, 2, 3, 4]) {
      const page = await pdf.getPage(index)
      const view = page.getViewport({ scale: 2 })
      const [left, bottom, right, top] = (await page.getAnnotations())[0].rect
      const [x, y] = view.convertToViewportPoint(left, bottom)
      const [u, v] = view.convertToViewportPoint(right, top)
      expect([Math.min(x, u) / view.width, Math.min(y, v) / view.height,
        Math.abs(u - x) / view.width, Math.abs(v - y) / view.height]).toEqual([.125, .25, .25, .125])
    }
  })
})

it('exporta apenas a leitura escolhida, protege a biblioteca e respeita cancelamentos', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'folio-pdf-export-'))
  const root = join(folder, 'biblioteca')
  const library = await Library.open(root)
  try {
    const book = await importAttachment(root, fixture)
    const path = join(root, 'assets', basename(book.src))
    const initial = await readFile(path)
    const copy = await library.attachmentDocument(book, { type: 'copy', name: 'Revisão.pdf', clean: true })
    const ref = { ...book, documentId: copy.id }
    await library.attachmentDocument(ref, { type: 'mark', page: 2, boxes: [], label: 'Só na revisão' })
    const target = join(folder, 'cópia.pdf')
    const choose = vi.fn(async (_name: string) => target as string | undefined)
    const exporter = new AnnotatedPdfExporter(library, new DocumentReads(root), choose, generate)
    await expect(exporter.save({ ...ref, documentId: randomUUID() }, false)).rejects.toThrow()
    await expect(exporter.save({ ...ref, src: 'https://example.org/doc.pdf' }, false)).rejects.toThrow()
    await expect(exporter.save(ref, 'false' as unknown as boolean)).rejects.toThrow()
    expect(choose).not.toHaveBeenCalled()
    choose.mockResolvedValueOnce(undefined)
    await expect(exporter.save(ref, true)).resolves.toBe(false)
    expect(choose).toHaveBeenCalledWith('Revisão — anotado.pdf')
    choose.mockResolvedValueOnce(path)
    await expect(exporter.save(ref, true)).rejects.toThrow('fora da biblioteca')
    const alias = join(folder, 'atalho')
    await symlink(join(root, 'assets'), alias, 'junction')
    choose.mockResolvedValueOnce(join(alias, basename(path)))
    await expect(exporter.save(ref, true)).rejects.toThrow('fora da biblioteca')
    await writeFile(target, 'anterior')
    await expect(exporter.save(ref, false)).resolves.toBe(true)
    await inspect(await readFile(target), async pdf => {
      expect((await pdf.getOutline())?.map(item => item.title)).toEqual(['Só na revisão'])
    })
    expect(await readFile(path)).toEqual(initial)
    expect((await library.attachmentDocument(book)).marks).toEqual([])
  } finally {
    await library.close()
    await rm(folder, { recursive: true, force: true })
  }
})

it('não regrava um arquivo com assinatura digital', async () => {
  const original = await PDFDocument.create()
  const signature = original.context.register(original.context.obj({
    Type: 'Sig', ByteRange: [0, 1, 2, 3], Contents: PDFHexString.of('00'),
  }))
  original.catalog.set(PDFName.of('Perms'), original.context.obj({ DocMDP: signature }))
  await expect(annotatedPdf({ bytes: new Uint8Array(await original.save()), includeComments: true, marks: [mark({})] }))
    .resolves.toBe('signed')
})
