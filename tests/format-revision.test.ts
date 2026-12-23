import { afterEach, expect, test, vi } from 'vitest'
import { defaults } from '../electron/preferences'
import type { DesktopAPI, TreeItem } from '../src/shared/api'
import { formatPages, formatSummary, undoPageFormatting } from '../src/ui/format-pages'
import { loadSession, type PageSession } from '../src/ui/PageSession'

const item: TreeItem = { id: 'nota', kind: 'page', name: 'Nota', parentId: 'pai', position: 0 }
const operation = { kind: 'case', mode: 'upper' } as const
let tab: PageSession
async function open(original: string) {
  const disk = { markdown: original, revision: 'r0', createdAt: '2026-01-01' }
  let writes = 0
  const api = {
    readPage: vi.fn<DesktopAPI['readPage']>(async () => ({ ...disk })),
    savePage: vi.fn<DesktopAPI['savePage']>(async (_id, markdown, expected) => {
      if (disk.revision !== expected) throw Error('O arquivo mudou no disco.')
      if (markdown !== null) disk.markdown = markdown
      return disk.revision = 'r' + ++writes
    }),
    saveYoutubePositions: vi.fn(), openLink: vi.fn(), importImage: vi.fn(), importClipboardImages: vi.fn(), readAnimation: vi.fn(),
  }
  tab = await loadSession(api, item.id, {
    mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
  }, vi.fn(), vi.fn())
  return { api, disk, sessions: new Map([[item.id, tab]]), prefs: defaults,
    viewport: document.createElement('div'), progress: () => {} }
}
afterEach(() => { tab?.editor.destroy() })

test.each([true, false])('um conflito durante a escrita conserva o arquivo, a aba (editável %s) e seu histórico', async editable => {
  const context = await open('Grafia __original__.')
  tab.editor.setEditable(editable, false)
  const original = tab.editor.state.doc
  context.api.savePage.mockImplementationOnce(async () => {
    context.disk.markdown = 'Edição em outro programa'
    context.disk.revision = 'externa'
    throw Error('O arquivo mudou no disco.')
  })
  const result = await formatPages(context, operation, 'custom', [item])
  expect(result.changed).toBe(0)
  expect(result.errors).toHaveLength(1)
  expect(result.undo).toEqual([])
  expect(context.disk.markdown).toBe('Edição em outro programa')
  expect(tab.editor.state.doc).toBe(original)
  expect(tab.editor.can().undo()).toBe(false)
  expect(tab.editor.isEditable).toBe(editable)
  expect(tab.writer.savedRevision).toBe('r0')
  await tab.writer.flush()
  expect(context.api.savePage).toHaveBeenCalledTimes(1)
})

test('a aba publica a transação depois da escrita, restaura o Markdown exato no desfazer e adota a revisão seguinte', async () => {
  const original = 'Grafia __original__.\n\n\n'
  const context = await open(original)
  let written!: () => void
  context.api.savePage.mockImplementationOnce(async (_id, markdown, expected) => {
    expect(expected).toBe('r0')
    await new Promise<void>(resolve => { written = resolve })
    context.disk.markdown = markdown!
    return context.disk.revision = 'lote'
  })
  const processing = formatPages(context, operation, 'custom', [item])
  await vi.waitFor(() => expect(written).toBeTypeOf('function'))
  expect(tab.editor.isEditable).toBe(false)
  expect(tab.editor.getText()).toBe('Grafia original.')
  tab.editor.commands.insertContent('Não entra')
  written()
  const result = await processing
  expect(result.errors).toEqual([])
  expect(result.changed).toBe(1)
  expect(tab.editor.getText()).toBe('GRAFIA ORIGINAL.')
  expect(tab.editor.isEditable).toBe(true)
  expect(tab.writer.savedRevision).toBe('lote')
  const undone = await undoPageFormatting(context, result.undo)
  expect(undone.errors).toEqual([])
  expect(context.disk.markdown).toBe(original)
  expect(tab.editor.getText()).toBe('Grafia original.')
  expect(tab.writer.savedRevision).toBe(context.disk.revision)
  expect(context.api.savePage).toHaveBeenCalledTimes(2)
  tab.editor.commands.insertContentAt(1, 'Nova ')
  await tab.writer.flush()
  expect(context.disk.markdown).toBe('Nova Grafia **original**.\n')
})

test('o desfazer de um lote respeita uma revisão independente da aba e mantém a edição posterior', async () => {
  const context = await open('texto')
  const result = await formatPages(context, operation, 'custom', [item])
  tab.editor.commands.insertContentAt(1, 'Novo ')
  const undone = await undoPageFormatting(context, result.undo)
  expect(undone.changed).toBe(0)
  expect(undone.errors).toHaveLength(1)
  expect(context.disk.markdown).toBe('Novo TEXTO\n')
  expect(tab.editor.getText()).toBe('Novo TEXTO')
})

const cleanup = { kind: 'blankLines' } as const

test('apagar linhas em branco não regrava notas sem linhas a apagar', async () => {
  const context = await open('Texto __formatado__.\n\n<ol start="3"><li><p></p></li></ol>\n')
  const result = await formatPages(context, cleanup, 'page', [item])
  expect(result).toMatchObject({ changed: 0, removedLines: 0, errors: [], undo: [] })
  expect(formatSummary(result)).toBe('Nenhuma linha em branco para apagar.')
  expect(context.api.savePage).not.toHaveBeenCalled()
  expect(tab.editor.can().undo()).toBe(false)
})

test('a limpeza em lote conta apenas linhas salvas e preserva uma edição externa ao desfazer', async () => {
  const original = 'Acima\n\n<p></p>\n\nAbaixo\n'
  const context = await open(original)
  const other = { ...item, id: 'outra', name: 'Outra' }
  context.api.savePage.mockRejectedValueOnce(Error('Conflito de revisão.'))
  const result = await formatPages(context, cleanup, 'selected', [other, item])
  expect(result.errors).toEqual(['Outra — Conflito de revisão.'])
  expect(formatSummary(result)).toBe('1 linha em branco apagada em 1 nota.')
  expect(result.undo.map(entry => entry.item.id)).toEqual([item.id])
  expect(context.disk.markdown).toBe('Acima\n\nAbaixo\n')
  context.disk.revision = 'outra'
  context.disk.markdown = 'Edição externa'
  const undo = await undoPageFormatting(context, result.undo)
  expect(undo.errors).toHaveLength(1)
  expect(undo.changed).toBe(0)
  expect(context.disk.markdown).toBe('Edição externa')
})

test('a limpeza e o desfazer preservam a seção recolhida de uma nota fechada', async () => {
  const original = 'Topo\n\n<p></p>\n\n# Título\n\n<p></p>\n\nCorpo\n\n<p></p>\n'
  const context = await open(original)
  context.sessions.clear()
  const saveHeadingFolds = vi.fn<DesktopAPI['saveHeadingFolds']>()
  context.api.readPage.mockResolvedValueOnce({ ...context.disk, headingFolds: [8] })
  const batch = { ...context, api: { ...context.api, saveHeadingFolds } }
  const result = await formatPages(batch, cleanup, 'folder', [item])
  expect(result.errors).toEqual([])
  expect(result.removedLines).toBe(3)
  expect(saveHeadingFolds).toHaveBeenCalledWith(item.id, 'r1', [6])
  const undo = await undoPageFormatting(batch, result.undo)
  expect(undo.errors).toEqual([])
  expect(context.disk.markdown).toBe(original)
  expect(saveHeadingFolds).toHaveBeenLastCalledWith(item.id, 'r2', [8])
})

test('a limpeza em lote remapeia o fim da dobra antes do texto externo e o desfazer restaura o limite', async () => {
  const original = 'Topo\n\n<p></p>\n\n# Título\n\n<p></p>\n\nCorpo\n\nFora\n'
  const context = await open(original)
  context.sessions.clear()
  const saveHeadingFolds = vi.fn<DesktopAPI['saveHeadingFolds']>()
  context.api.readPage.mockResolvedValueOnce({ ...context.disk, headingFolds: [8], headingFoldEnds: { 8: 25 } })
  const batch = { ...context, api: { ...context.api, saveHeadingFolds } }
  const result = await formatPages(batch, cleanup, 'folder', [item])
  expect(result.errors).toEqual([])
  expect(result.removedLines).toBe(2)
  expect(saveHeadingFolds).toHaveBeenCalledWith(item.id, 'r1', [6], { 6: 21 })
  const undo = await undoPageFormatting(batch, result.undo)
  expect(undo.errors).toEqual([])
  expect(context.disk.markdown).toBe(original)
  expect(saveHeadingFolds).toHaveBeenLastCalledWith(item.id, 'r2', [8], { 8: 25 })
})
