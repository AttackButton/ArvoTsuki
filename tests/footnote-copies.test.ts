import { expect, test, vi } from 'vitest'
import { parseDocument } from '../src/editor/codec'
import type { DesktopAPI, PageSnapshot, TreeItem } from '../src/shared/api'
import { copyFootnoteToPage } from '../src/ui/footnote-copies'
import { loadSession, type PageSession } from '../src/ui/PageSession'

const item: TreeItem = { id: 'destino', kind: 'page', parentId: null, name: 'Bibliografia', position: 0 }
const copy = { id: 'copia-1', text: 'Explicação da referência.', excerpt: 'Trecho\nselecionado' }
function library(initialMarkdown: string) {
  let version = 0
  const file: PageSnapshot = { createdAt: '2026-01-01T12:00:00Z', markdown: initialMarkdown, revision: 'r0' }
  const api = {
    readPage: vi.fn(async () => ({ ...file })),
    savePage: vi.fn<DesktopAPI['savePage']>(async (id, markdown, revision) => {
      if (id !== item.id || revision !== file.revision) throw Error('Conflito de revisão.')
      if (markdown !== null) file.markdown = markdown
      return file.revision = 'r' + ++version
    }),
    saveYoutubePositions: vi.fn(), openLink: vi.fn(), importImage: vi.fn(), importClipboardImages: vi.fn(),
  }
  return { api, file, sessions: new Map<string, PageSession>() }
}

test('copiar acrescenta o trecho e o rodapé na nota fechada uma única vez mesmo após repetir', async () => {
  const { api, file, sessions } = library('# Bibliografia\n\nTexto anterior.')
  await copyFootnoteToPage(api, sessions, item, copy)
  const result = parseDocument(file.markdown)
  expect(result.childCount).toBe(3)
  expect(result.lastChild?.firstChild?.text).toBe('Trecho selecionado')
  expect(result.lastChild?.lastChild?.attrs).toEqual({ id: copy.id, text: copy.text })
  await copyFootnoteToPage(api, sessions, item, copy)
  expect(api.savePage).toHaveBeenCalledTimes(1)
})

test('a cópia preserva alterações pendentes na aba e rejeita uma revisão externa sem sobrescrevê-la', async () => {
  const { api, file, sessions } = library('Primeira linha.')
  const tab = await loadSession(api, item.id, {
    mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
  }, vi.fn(), vi.fn())
  sessions.set(item.id, tab)
  try {
    tab.editor.commands.insertContentAt(1, 'Rascunho. ')
    await copyFootnoteToPage(api, sessions, item, copy)
    expect(tab.editor.state.doc).toMatchObject({ textContent: 'Rascunho. Primeira linha.Trecho selecionado' })
    expect(parseDocument(file.markdown, tab.editor.schema).eq(tab.editor.state.doc)).toBe(true)
    file.markdown = 'Edição feita fora do aplicativo.'
    file.revision = 'r-externa'
    await expect(copyFootnoteToPage(api, sessions, item, { ...copy, id: 'copia-2' })).rejects.toThrow('mudou')
    expect(file.markdown).toBe('Edição feita fora do aplicativo.')
    expect(api.savePage).toHaveBeenCalledTimes(2)
  } finally {
    tab.editor.destroy()
  }
})
