import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { defaults } from '../electron/preferences'
import { parseDocument } from '../src/editor/codec'
import type { DesktopAPI, PageSnapshot, TreeItem } from '../src/shared/api'
import { undoPageFormatting } from '../src/ui/format-pages'
import { loadSession, type PageSession } from '../src/ui/PageSession'
import { applyYoutubeTitles, scanYoutubeTitles, youtubeTitleKey } from '../src/ui/youtube-title-pages'

const videoId = 'M7lc1UVf-VE'
const generic = 'Vídeo do YouTube'
const poster = 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg'
const short = 'https://www.youtube.com/shorts/' + videoId + '?t=17'
const card = (title = generic) => '[![' + title + '](' + poster + ')](' + short + ')'
const figure = '<figure data-video-id="' + videoId + '" data-resume="false"><a href="https://www.youtube.com/watch?v=' +
  videoId + '&amp;t=191s"><img src="' + poster + '" alt="YouTube video" width="340"></a></figure>'
const signal = () => new AbortController().signal
const tabs = new Set<PageSession>()
beforeEach(() => vi.stubGlobal('crypto', webcrypto))
afterEach(() => {
  for (const tab of tabs) if (!tab.editor.isDestroyed) tab.editor.destroy()
  tabs.clear()
  vi.unstubAllGlobals()
})

function library(notes: Record<string, string>) {
  const disk = new Map<string, PageSnapshot>()
  const items: TreeItem[] = [{ id: 'root', kind: 'notebook', name: 'Caderno', parentId: null, position: 0 }]
  for (const [id, markdown] of Object.entries(notes)) {
    disk.set(id, { markdown, revision: 'r0', createdAt: '2026-01-01' })
    items.push({ id, kind: 'page', name: id, parentId: 'root', position: items.length })
  }
  const read = async (id: string) => ({ ...disk.get(id)! })
  let writes = 0
  const api = {
    readPage: vi.fn(read), readPageForSearch: vi.fn(read),
    savePage: vi.fn<DesktopAPI['savePage']>(async (id, markdown, expected) => {
      const note = disk.get(id)!
      if (note.revision !== expected) throw Error('Conflito')
      if (markdown !== null) note.markdown = markdown
      return note.revision = 'r' + ++writes
    }),
    saveHeadingFolds: vi.fn<DesktopAPI['saveHeadingFolds']>(), saveYoutubePositions: vi.fn(),
    openLink: vi.fn(), importImage: vi.fn(), importClipboardImages: vi.fn(),
  }
  const sessions = new Map<string, PageSession>()
  async function open(id: string) {
    const session = await loadSession(api, id, {
      mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
    }, vi.fn(), vi.fn())
    sessions.set(id, session)
    tabs.add(session)
    return session
  }
  return { api, items, disk, sessions, open, progress: vi.fn(), prefs: defaults,
    viewport: document.createElement('div'), readOnlyPageIds: [] as string[] }
}

test('a prévia local encontra só cartões genéricos, inclusive vazios e aninhados, e pula notas protegidas', async () => {
  const context = library({
    A: [card(), '> ' + card(''), figure, card('Vídeo do YouTube 2'), card('Meu vídeo'), short, '~~~\n' + card() + '\n~~~'].join('\n\n'),
    B: card('Personalizado'), C: card(),
  })
  context.readOnlyPageIds.push('C')
  const scan = await scanYoutubeTitles(context, context.items.slice(1), signal())
  expect(scan.errors).toEqual([])
  expect(scan.readOnly).toBe(1)
  expect(scan.pages).toHaveLength(1)
  expect(scan.pages[0].path).toBe('Caderno / A')
  expect(scan.pages[0].cards.map(({ title, start }) => [title, start])).toEqual([[generic, 17], ['', 17], ['YouTube video', 191]])
  expect(context.api.readPageForSearch.mock.calls).toEqual([['A'], ['B']])
  expect(context.api.readPage).not.toHaveBeenCalled()
  expect(context.api.savePage).not.toHaveBeenCalled()
})

test('a gravação altera só os cartões confirmados, preserva Markdown, tamanhos e recolhimentos e permite desfazer', async () => {
  const original = ['# Anotações', 'Texto __original__.\r\n', card(), card(), figure, card('Meu vídeo')].join('\r\n\r\n')
  const context = library({ A: original, B: card() })
  context.disk.get('A')!.headingFolds = [0]
  const { pages } = await scanYoutubeTitles(context, context.items, signal())
  const [, second, rich] = pages[0].cards
  const changes = new Map([[youtubeTitleKey('A', second.pos), ' Meu Short '], [youtubeTitleKey('A', rich.pos), 'A & "B"']])
  const result = await applyYoutubeTitles(context, pages, changes)
  expect(result.errors).toEqual([])
  expect(result.changed).toBe(1)
  expect(result.undo).toHaveLength(1)
  const expected = original.replace(card() + '\r\n\r\n' + figure, card('Meu Short') + '\r\n\r\n' +
    figure.replace('YouTube video', 'A &amp; &quot;B&quot;'))
  expect(context.api.savePage.mock.calls).toEqual([['A', expected, 'r0', true]])
  expect(context.api.saveHeadingFolds).toHaveBeenCalledWith('A', 'r1', [0])
  expect(context.api.saveYoutubePositions).not.toHaveBeenCalled()
  expect(context.disk.get('A')!.markdown).toBe(expected)
  expect(context.disk.get('B')!.markdown).toBe(card())
  const undo = await undoPageFormatting(context, result.undo)
  expect(undo).toMatchObject({ errors: [], changed: 1 })
  expect(context.disk.get('A')!.markdown).toBe(original)
  expect(context.api.saveHeadingFolds).toHaveBeenLastCalledWith('A', 'r2', [0])
})

test('uma cópia literal no código não recebe o título e a pontuação do novo nome sobrevive à reabertura', async () => {
  const context = library({ A: '~~~\n' + card() + '\n~~~\n\n' + card() })
  const { pages } = await scanYoutubeTitles(context, context.items, signal())
  const title = 'Teste [clique](https://example.org/) & <título> "B"'
  const result = await applyYoutubeTitles(context, pages, new Map([[youtubeTitleKey('A', pages[0].cards[0].pos), title]]))
  expect(result).toMatchObject({ changed: 1, errors: [] })
  const doc = parseDocument(context.disk.get('A')!.markdown)
  expect(doc.firstChild!.textContent).toBe(card())
  expect(doc.lastChild!.attrs.title).toBe(title)
})

test.each([true, false])('a prévia respeita o rascunho antes e depois do salvamento automático (%s)', async saved => {
  const context = library({ A: 'exto\n\n' + card() })
  const tab = await context.open('A')
  // The first edit after a pause is saved immediately. Start the preview
  // while the next edit is still waiting in the normal autosave queue.
  tab.editor.commands.insertContentAt(1, 'T')
  await tab.writer.flush()
  context.api.savePage.mockClear()
  tab.editor.commands.insertContentAt(1, 'Novo ')
  const { pages } = await scanYoutubeTitles(context, context.items, signal())
  expect(pages[0].draftHash).toBeTruthy()
  expect(context.api.savePage).not.toHaveBeenCalled()
  if (saved) await tab.writer.flush()
  const result = await applyYoutubeTitles(context, pages, new Map([[youtubeTitleKey('A', pages[0].cards[0].pos), 'Título']]))
  expect(result).toMatchObject({ changed: 1, errors: [] })
  expect(context.api.savePage.mock.calls.at(-1)![3]).toBe(true)
  expect(tab.editor.state.doc.lastChild!.attrs.title).toBe('Título')
  expect(tab.editor.getText()).toContain('Novo Texto')
  const undo = await undoPageFormatting(context, result.undo)
  expect(undo).toMatchObject({ changed: 1, errors: [] })
  expect(tab.editor.state.doc.lastChild!.attrs.title).toBe(generic)
  expect(tab.editor.getText()).toContain('Novo Texto')
})

test('conflitos e novas proteções são isolados por nota, sem sobrescrever uma edição local ou externa', async () => {
  const context = library({ A: card(), B: card(), C: card(), D: card() })
  const tab = await context.open('A')
  const { pages } = await scanYoutubeTitles(context, context.items, signal())
  tab.editor.view.dispatch(tab.editor.state.tr.setNodeAttribute(0, 'title', 'Nome manual'))
  await tab.writer.flush()
  context.api.savePage.mockClear()
  context.disk.set('B', { ...context.disk.get('B')!, revision: 'externa', markdown: card('Nome externo') })
  context.readOnlyPageIds.push('C')
  const changes = new Map(pages.map(page => [youtubeTitleKey(page.id, 0), 'Sugestão']))
  const result = await applyYoutubeTitles(context, pages, changes)
  expect(result.errors).toHaveLength(3)
  expect(result.undo.map(change => change.item.id)).toEqual(['D'])
  expect(context.api.savePage.mock.calls.map(args => args[0])).toEqual(['D'])
  expect(context.disk.get('B')!.markdown).toBe(card('Nome externo'))
  expect(tab.editor.state.doc.firstChild!.attrs.title).toBe('Nome manual')
})

test('cancelar durante a leitura encerra a prévia sem gravar nem ler a nota seguinte', async () => {
  const context = library({ A: card(), B: card() })
  const controller = new AbortController()
  context.api.readPageForSearch.mockImplementationOnce(async id => {
    controller.abort()
    return { ...context.disk.get(id)! }
  })
  await expect(scanYoutubeTitles(context, context.items, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(context.api.readPageForSearch).toHaveBeenCalledTimes(1)
  expect(context.api.savePage).not.toHaveBeenCalled()
})
