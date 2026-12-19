// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import type { PageSearchHit } from '../src/shared/api'
import { PdfSearchCache, searchPdfAttachments } from '../src/ui/search-pdf'

const fake = vi.hoisted(() => ({
  getPage: vi.fn(async (id: number) => ({ id, cleanup() {} })),
  read: vi.fn(async (page: { id: number }) => ({ text: 'Aula ' + page.id, partial: false })),
}))
vi.mock('../src/editor/pdf-ocr', () => ({
  readPdfPageText: fake.read,
  withPdfDocument: (_bytes: Uint8Array, _signal: AbortSignal, run: (pdf: unknown) => Promise<void>) =>
    run({ numPages: 2, getPage: fake.getPage }),
}))
const src = '../assets/' + crypto.randomUUID() + '.pdf'
function setup() {
  const api = {
    readDocument: vi.fn(async () => ({ format: 'pdf' as const, bytes: new Uint8Array([1]) })),
    cancelDocumentRead: vi.fn(async () => {}),
    recognizePdfPage: vi.fn(),
    cancelPdfOcr: vi.fn(),
  }
  const cache = new PdfSearchCache()
  const candidates = { unreadable: 0, results: [src, src, 'https://example.org/doc.pdf'].map(pdfSrc => ({
    pdfSrc, name: 'Resumo', path: '', snippet: '', createdAt: '', id: crypto.randomUUID(),
  })) }
  const abort = new AbortController()
  const update = vi.fn<(_hits: PageSearchHit[]) => void>()
  const search = (term: string) => searchPdfAttachments(api, candidates, term, abort.signal, cache, update)
  return { search, api, abort, update }
}

afterEach(() => vi.clearAllMocks())

it('compartilha PDFs locais, reaproveita o texto ao digitar e invalida o documento alterado', async () => {
  const { search, update, api } = setup()
  expect(await search('aula 2')).toBe(false)
  expect(api.readDocument).toHaveBeenCalledTimes(1)
  expect(update.mock.lastCall?.[0].map(hit => hit.pdfPage)).toEqual([2, 2])
  expect(await search('aula 1')).toBe(false)
  expect(update.mock.lastCall?.[0].map(hit => hit.pdfPage)).toEqual([1, 1])
  expect(fake.read).toHaveBeenCalledTimes(2)
  api.readDocument.mockResolvedValueOnce({ format: 'pdf', bytes: new Uint8Array([2]) })
  expect(await search('aula')).toBe(false)
  expect(fake.read).toHaveBeenCalledTimes(4)
})

it('continua após uma página com falha e tenta novamente nas buscas seguintes', async () => {
  const { search, update } = setup()
  fake.getPage.mockRejectedValueOnce(Error())
  expect(await search('aula')).toBe(true)
  expect(update.mock.lastCall?.[0].map(hit => hit.pdfPage)).toEqual([2, 2])
  fake.read.mockResolvedValueOnce({ text: 'Rodapé', partial: true })
  expect(await search('aula')).toBe(true)
  expect(await search('aula')).toBe(false)
  expect(update.mock.lastCall?.[0].map(hit => hit.pdfPage)).toEqual([1, 1, 2, 2])
})

it('cancela a leitura e descarta as respostas atrasadas', async () => {
  const { search, api, abort, update } = setup()
  const pending = search('aula')
  abort.abort()
  await expect(pending).rejects.toHaveProperty('name', 'AbortError')
  expect(api.cancelDocumentRead).toHaveBeenCalledWith(api.readDocument.mock.calls[0]?.at(1))
  expect(update).not.toHaveBeenCalled()
})
