import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { defaults } from '../electron/preferences'
import type { DesktopAPI, PageSnapshot } from '../src/shared/api'
import { FIND_LIMITS, type FindApplyRequest } from '../src/shared/find-apply'
import { applyFindBatch, canShowFindHits, previewFindApply } from '../src/ui/find-apply-pages'
import { undoPageFormatting } from '../src/ui/format-pages'
import { loadSession, type PageSession } from '../src/ui/PageSession'

const request: FindApplyRequest = {
  query: { terms: [{ find: 'alvo', replace: 'novo' }], action: { kind: 'replace' }, position: 'any',
    caseSensitive: false, accentSensitive: false, wholeWord: false, filter: { kind: 'all' } },
  scope: { kind: 'library' }, period: { kind: 'all' },
}

const openEditors = new Set<PageSession>()
beforeEach(() => vi.stubGlobal('crypto', webcrypto))
afterEach(() => {
  for (const tab of openEditors) if (!tab.editor.isDestroyed) tab.editor.destroy()
  openEditors.clear()
  vi.unstubAllGlobals()
})

function library(notes: Record<string, string>) {
  const disk = new Map<string, PageSnapshot>()
  const createdAt = '2026-01-01T12:00:00Z'
  for (const [id, markdown] of Object.entries(notes)) disk.set(id, { markdown, createdAt, revision: 'r0' })
  let writes = 0
  const read = async (id: string) => ({ ...disk.get(id)! })
  const api = {
    listSearchCandidates: vi.fn<DesktopAPI['listSearchCandidates']>(async () =>
      Array.from(disk.keys(), id => ({ id, name: id, path: '/Caderno/' + id, createdAt, snippet: '' }))),
    readPage: vi.fn(read), readPageForSearch: vi.fn(read),
    savePage: vi.fn<DesktopAPI['savePage']>(async (id, markdown, expected) => {
      const note = disk.get(id)!
      if (note.revision !== expected) throw Error('O arquivo mudou no disco.')
      if (markdown !== null) note.markdown = markdown
      return note.revision = 'r' + ++writes
    }),
    saveYoutubePositions: vi.fn(), openLink: vi.fn(), importImage: vi.fn(), importClipboardImages: vi.fn(),
  }
  const sessions = new Map<string, PageSession>()
  async function open(id: string) {
    const tab = await loadSession(api, id, {
      mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
    }, vi.fn(), vi.fn())
    sessions.set(id, tab)
    openEditors.add(tab)
    return tab
  }
  return { api, disk, sessions, open, progress: vi.fn(), prefs: defaults,
    format: defaults.listFormat, listMarkersByLevel: defaults.listMarkersByLevel, viewport: document.createElement('div') }
}
const signal = () => new AbortController().signal

test('aplicar na pasta ignora páginas movidas para fora e páginas que chegaram depois da prévia', async () => {
  const context = library({ A: 'alvo', B: 'alvo', C: 'alvo' })
  const candidates = await context.api.listSearchCandidates({ kind: 'library' }, { kind: 'all' })
  context.api.listSearchCandidates.mockResolvedValueOnce(candidates.slice(0, 2))
  const batch = await previewFindApply(context, { ...request, scope: { kind: 'folder', id: 'pasta' } }, signal())
  context.api.listSearchCandidates.mockResolvedValueOnce(candidates.slice(1))
  const result = await applyFindBatch(context, batch, undefined, signal())
  expect(result.undo.map(page => page.item.id)).toEqual(['B'])
  expect(result.errors).toEqual([expect.stringContaining('/Caderno/A')])
  expect(context.disk.get('C')!.markdown).toBe('alvo')
})

test('alterar o espaçamento do marcador preserva a prévia filtrada por glifo', async () => {
  const context = library({ A: '- alvo' })
  const query = { ...request.query, filter: { kind: 'bullet', style: 'disc' } as const }
  const batch = await previewFindApply(context, { ...request, query }, signal())
  const changed = { ...context, format: { ...context.format, gapCm: 0.5 } }
  const result = await applyFindBatch(changed, batch, undefined, signal())
  expect(result.changed).toBe(1)
  expect(result.errors).toEqual([])
})

test('a busca pelo glifo de um subitem acompanha a preferência e exige nova prévia ao mudar de modo', async () => {
  const context = library({ A: '- pai\n  - alvo' })
  const query = { ...request.query, filter: { kind: 'bullet', style: 'disc' } as const }
  expect((await previewFindApply(context, { ...request, query }, signal())).total).toBe(0)
  const singleStyle = { ...context, listMarkersByLevel: false }
  const batch = await previewFindApply(singleStyle, { ...request, query }, signal())
  expect(batch.total).toBe(1)
  await expect(applyFindBatch(context, batch, undefined, signal())).rejects.toThrow('Os estilos de lista mudaram')
  const result = await applyFindBatch(singleStyle, batch, undefined, signal())
  expect(result.changed).toBe(1)
  expect(context.disk.get('A')!.markdown).toContain('novo')
})

async function pendingSearchDraft() {
  // The first edit after a pause goes straight to disk. Exercise the next
  // edit, still waiting for the typing pause when the preview is requested.
  const context = library({ A: 'riginal' })
  const tab = await context.open('A')
  tab.editor.commands.insertContentAt(1, 'o')
  await tab.writer.flush()
  context.api.savePage.mockClear()
  tab.editor.commands.insertContentAt(1, 'alvo ')
  expect(tab.writer.savedRevision).toBeNull()
  return { context, tab }
}

test.each(['aberta', 'fechada'])('o rascunho da aba %s pode ser aplicado após o salvamento automático', async status => {
  const { context, tab } = await pendingSearchDraft()
  const preview = await previewFindApply(context, request, signal())
  expect(preview.issues).toEqual([])
  expect(preview.total).toBe(1)
  expect(await canShowFindHits(preview.pages[0], tab)).toBe(true)
  expect(context.api.savePage).not.toHaveBeenCalled()
  await tab.writer.flush()
  const original = context.disk.get('A')!.markdown
  if (status === 'fechada') {
    context.sessions.delete('A')
    tab.editor.destroy()
  }
  const result = await applyFindBatch(context, preview, undefined, signal())
  expect(result.errors).toEqual([])
  expect(result.changed).toBe(1)
  expect(context.disk.get('A')!.markdown).toBe('novo original\n')
  const visible = status === 'fechada' ? await context.open('A') : tab
  expect(visible.editor.getText()).toBe('novo original')
  const undone = await undoPageFormatting(context, result.undo)
  expect(undone.errors).toEqual([])
  expect(context.disk.get('A')!.markdown).toBe(original)
  expect(visible.editor.getText()).toBe('alvo original')
})

test('uma edição local posterior à prévia conserva o rascunho e invalida suas posições', async () => {
  const { context, tab } = await pendingSearchDraft()
  const preview = await previewFindApply(context, request, signal())
  tab.editor.commands.insertContentAt(1, 'Outro ')
  expect(await canShowFindHits(preview.pages[0], tab)).toBe(false)
  const result = await applyFindBatch(context, preview, undefined, signal())
  expect(result.errors[0]).toContain('prévia')
  expect(result.undo).toEqual([])
  expect(context.api.savePage).not.toHaveBeenCalled()
  await tab.writer.flush()
  expect(context.disk.get('A')!.markdown).toBe('Outro alvo original\n')
})

test('a escrita respeita revisões por página e o desfazer conserva uma edição independente posterior', async () => {
  const context = library({ A: 'alvo', B: '__alvo__ antigo.\r\n\r\n', C: 'alvo' })
  const preview = await previewFindApply(context, request, signal())
  context.disk.set('A', { ...context.disk.get('A')!, markdown: 'alteração externa', revision: 'externa' })
  const result = await applyFindBatch(context, preview, undefined, signal())
  expect(result.changed).toBe(2)
  expect(result.errors).toHaveLength(1)
  expect(result.errors[0]).toContain('/Caderno/A')
  expect(context.api.savePage.mock.calls.map(call => call[0])).toEqual(['B', 'C'])
  context.disk.set('C', { ...context.disk.get('C')!, markdown: 'edição posterior', revision: 'atualizada' })
  const undone = await undoPageFormatting(context, result.undo)
  expect(undone.changed).toBe(1)
  expect(undone.errors).toHaveLength(1)
  expect(undone.undo.map(change => change.item.id)).toEqual(['C'])
  expect([...context.disk.values()].map(note => note.markdown)).toEqual([
    'alteração externa', '__alvo__ antigo.\r\n\r\n', 'edição posterior',
  ])
})

test('limita ocorrências, exibe as abas sem hits e permite aplicar apenas uma ocorrência da prévia parcial', async () => {
  const context = library({ primeira: 'sem correspondência', segunda: 'alvo '.repeat(FIND_LIMITS.pageHits + 1) })
  const preview = await previewFindApply(context, { ...request, scope: { kind: 'tabs', ids: ['primeira', 'segunda'] } }, signal())
  expect(preview.pages.map(page => [page.id, page.hits.length])).toEqual([['primeira', 0], ['segunda', FIND_LIMITS.pageHits]])
  expect(preview.incomplete).toBe(true)
  expect(preview.issues[0]).toContain('1.000')
  await expect(applyFindBatch(context, preview, undefined, signal())).rejects.toThrow('incompleta')
  expect(context.api.savePage).not.toHaveBeenCalled()
  const item = await applyFindBatch(context, preview, { pageId: 'segunda', index: 2 }, signal())
  expect(item.changed).toBe(1)
  expect(context.disk.get('segunda')!.markdown).toMatch(/^alvo alvo novo alvo /)
})

test('um cancelamento durante a prévia interrompe a leitura das próximas notas sem gravar', async () => {
  const context = library({ A: 'alvo', B: 'alvo' })
  const controller = new AbortController()
  context.api.readPageForSearch.mockImplementationOnce(async id => {
    controller.abort()
    return { ...context.disk.get(id)! }
  })
  await expect(previewFindApply(context, request, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(context.api.readPageForSearch.mock.calls.map(([id]) => id)).toEqual(['A'])
  expect(context.api.savePage).not.toHaveBeenCalled()
})

test('ao atingirem juntas o limite do lote, as páginas não ampliam a prévia além de 10.000 ocorrências', async () => {
  const count = FIND_LIMITS.batchHits / FIND_LIMITS.pageHits
  const notes = Object.fromEntries(Array.from({ length: count }, (_, i) => ['p' + i, 'alvo '.repeat(FIND_LIMITS.pageHits)]))
  const context = library({ ...notes, excesso: 'alvo' })
  const query = { ...request.query, terms: [{ find: 'alvo', replace: 'alvo' }] }
  const preview = await previewFindApply(context, { ...request, query }, signal())
  expect(preview.total).toBe(FIND_LIMITS.batchHits)
  expect(preview.incomplete).toBe(true)
  expect(preview.issues).toEqual([expect.stringContaining('10.000')])
  await expect(applyFindBatch(context, preview, undefined, signal())).rejects.toThrow('incompleta')
  expect(context.api.savePage).not.toHaveBeenCalled()
})

test('o cancelamento após a primeira gravação deixa as demais páginas intactas e permite desfazer a primeira', async () => {
  const context = library({ A: 'alvo', B: 'alvo' })
  const preview = await previewFindApply(context, request, signal())
  const controller = new AbortController()
  const save = context.api.savePage.getMockImplementation()!
  context.api.savePage.mockImplementationOnce(async (...args) => {
    const revision = await save(...args)
    controller.abort()
    return revision
  })
  const result = await applyFindBatch(context, preview, undefined, controller.signal)
  expect(result.changed).toBe(1)
  expect(result.errors[0]).toContain('cancelada')
  expect(result.undo.map(page => page.item.id)).toEqual(['A'])
  expect(context.disk.get('B')!.revision).toBe('r0')
  const undone = await undoPageFormatting(context, result.undo)
  expect(undone.changed).toBe(1)
  expect(context.disk.get('A')!.markdown).toBe('alvo')
})
