import { expect, it, vi } from 'vitest'
import type { DesktopAPI, TreeItem } from '../src/shared/api'
import { clearScopedOcr, inspectOcrFile, ocrNoteIds, resultOcrFiles } from '../src/ui/ocr-management'
import { inspectPdfOcr } from '../src/editor/pdf-ocr'

vi.mock('../src/editor/pdf-ocr', () => ({ inspectPdfOcr: vi.fn() }))

const image = '../assets/8238f2bf-488c-4265-a26a-a2c5a5a8791c.png'
const pdf = image.replace('.png', '.pdf')
const hash = 'f'.repeat(64)
const signal = new AbortController().signal

it('resolve a união das subárvores escolhidas, sem duplicar notas nem sair dos cadernos', () => {
  const tree: TreeItem[] = [
    { id: 'a', name: 'A', kind: 'notebook', parentId: null, position: 0 },
    { id: 'b', name: 'B', kind: 'notebook', parentId: 'a', position: 1 },
    { id: 'x', name: 'X', kind: 'page', parentId: 'b', position: 0 },
    { id: 'y', name: 'Y', kind: 'page', parentId: 'a', position: 0 },
    { id: 'z', name: 'Z', kind: 'page', parentId: null, position: 1 },
  ]
  expect(ocrNoteIds(tree, [tree[2], tree[0], tree[1]])).toEqual(['y', 'x'])
  expect(ocrNoteIds(tree, [tree[3], tree[4]])).toEqual(['y', 'z'])
})

it('limita a limpeza da busca às ocorrências locais e agrupa páginas do mesmo PDF', async () => {
  const base = { id: 'a', path: '', name: 'A', snippet: 'teste', createdAt: '' }
  const files = resultOcrFiles([base, { ...base, imageSrc: image }, { ...base, imageSrc: image },
    { ...base, imageSrc: 'https://example.org/image.jpg' }, { ...base, pdfSrc: pdf, pdfPage: 2 },
    { ...base, pdfSrc: pdf, pdfPage: 2 }, { ...base, pdfSrc: pdf, pdfPage: 4 }])
  expect(files).toEqual([{ src: image }, { src: pdf, only: new Set([2, 4]) }])
  const api = { clearOcrSources: vi.fn().mockResolvedValue(2) } as unknown as DesktopAPI
  vi.mocked(inspectPdfOcr).mockResolvedValueOnce({ total: 2, failed: 0, pages: [{ page: 2, hash }, { page: 4, hash }] })
  const commit = vi.fn()
  await expect(clearScopedOcr(api, new Map(), { kind: 'files', title: '', files }, signal, vi.fn(), commit)).resolves.toBe(2)
  expect(inspectPdfOcr).toHaveBeenCalledWith(api, pdf, signal, expect.any(Function), new Set([2, 4]))
  expect(commit).toHaveBeenCalledWith(true)
  expect(api.clearOcrSources).toHaveBeenCalledWith([image], [hash])
})

it('uma falha em PDF ou o cancelamento na preparação mantém o escopo inteiro intacto', async () => {
  const scope = { kind: 'notes' as const, title: '', ids: ['a'] }
  const api = { noteOcrSources: vi.fn().mockResolvedValue([image, pdf]), clearOcrSources: vi.fn() } as unknown as DesktopAPI
  const commit = vi.fn()
  vi.mocked(inspectPdfOcr).mockResolvedValueOnce({ total: 2, failed: 1, pages: [{ page: 1, hash }] })
  await expect(clearScopedOcr(api, new Map(), scope, signal, vi.fn(), commit)).rejects.toThrow()
  const abort = new AbortController()
  await expect(clearScopedOcr(api, new Map(), scope, abort.signal, () => abort.abort(), commit)).rejects.toThrow()
  expect(commit).not.toHaveBeenCalled()
  expect(api.clearOcrSources).not.toHaveBeenCalled()
})

it('atualiza pendências sem renderizar todo o PDF após cada leitura', async () => {
  vi.mocked(inspectPdfOcr).mockClear().mockResolvedValueOnce({ total: 4, failed: 0, pages: [{ page: 3, hash }] })
  const api = { inspectPdfOcrPages: vi.fn().mockResolvedValueOnce([false]).mockResolvedValueOnce([true]) } as unknown as DesktopAPI
  const before = await inspectOcrFile(api, { src: pdf }, signal, vi.fn())
  expect(before.pending).toEqual([3])
  const after = await inspectOcrFile(api, before.file, signal, vi.fn(), before)
  expect(after).toMatchObject({ pending: [], scanned: 1 })
  expect(inspectPdfOcr).toHaveBeenCalledTimes(1)
})
