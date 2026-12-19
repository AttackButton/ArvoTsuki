import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { afterEach, expect, it, vi } from 'vitest'
import { parseDocument, serializeMarkdown } from '../src/editor/codec'
import { readHeadingFolds, restoreHeadingFolds } from '../src/editor/heading-fold'
import { editorExtensions, safeLink, sanitizeClipboardHTML } from '../src/editor/schema'
import { libraryDestination, notebookLink, noteIdFromLink, noteLink, tableLink } from '../src/shared/note-link'
import { findTextLinks } from '../src/shared/web-links'
import { loadSession } from '../src/ui/PageSession'
import { ensureTableLink, jumpToTable, tableAnchorPosition } from '../src/ui/table-links'

const page = { id: '01999999-0000-4000-8000-000000000013', name: 'Matérias' }
const anchor = '01999999-0000-4000-8000-000000000014'
const linked = '<table data-table-id="' + anchor + '"><tr><td>Azul</td></tr></table>'
let editor: Editor
afterEach(() => editor?.destroy())

it('reconhece destinos de tabela apenas em notas, inclusive ao colar em uma célula', () => {
  const href = tableLink(page.id, anchor)
  expect(libraryDestination(href)).toEqual({ kind: 'table', id: page.id, anchorId: anchor })
  expect(findTextLinks('Ver ' + href + '.')).toMatchObject([{ href }])
  expect(noteIdFromLink(href)).toBeNull()
  expect(safeLink(href)).toBe(true)
  const html = '<table><tr><td><p><a href="' + href + '">Azul</a></p></td></tr></table>'
  expect(sanitizeClipboardHTML(html)).toContain(href)
  const doc = parseDocument(html)
  expect(parseDocument(serializeMarkdown(doc)).eq(doc)).toBe(true)
  expect(serializeMarkdown(doc)).toContain(href)
  for (const value of [notebookLink(page.id) + '#table-' + anchor, href + '\n', noteLink(page.id) + '#table-livre', href + '?a=1'])
    expect(safeLink(value)).toBe(false)
  expect(() => tableLink(page.id, 'inválido')).toThrow()
})

it('cria o endereço sob revisão, reutiliza a âncora e recusa uma troca de tabela ou conflito', async () => {
  let markdown = '# Título\n\n| Nome | Valor |\n| --- | --- |\n| Azul | 1 |'
  let revision = 'inicial'
  const api = {
    readPage: vi.fn(async () => ({ markdown, revision, headingFolds: [], youtubePositions: {}, createdAt: '' })),
    savePage: vi.fn(async (_id: string, data: string | null, expected: string | null) => {
      expect(expected).toBe(revision)
      markdown = data!
      revision += '+'
      return revision
    }),
    saveYoutubePositions: vi.fn(), openLink: vi.fn(), importImage: vi.fn(), importClipboardImages: vi.fn(),
  }
  const session = await loadSession(api, page.id, {
    mediaPreferences: () => ({ includeImageSourceLink: false, resumeYoutubeOnReturn: false }),
  }, vi.fn(), vi.fn())
  editor = session.editor
  const context = { api, sessions: new Map([[page.id, session]]) }
  const pos = editor.state.doc.firstChild!.nodeSize
  const original = editor.state.doc.nodeAt(pos)!
  const result = await ensureTableLink(context, page, pos, original)
  const id = editor.state.doc.nodeAt(pos)!.attrs.tableId
  expect(result.label).toBe('Tabela 1 · Matérias')
  expect(result.href).toBe(tableLink(page.id, id))
  expect(markdown).toContain('data-table-id="' + id + '"')
  expect(tableAnchorPosition(parseDocument(markdown), id)).toBe(pos)
  expect(await ensureTableLink(context, page, pos, editor.state.doc.nodeAt(pos)!)).toEqual(result)
  await expect(ensureTableLink(context, page, pos, original)).rejects.toThrow('A tabela mudou')
  revision = 'externa'
  await expect(ensureTableLink(context, page, pos, editor.state.doc.nodeAt(pos)!)).rejects.toThrow('A nota mudou')
  expect(api.savePage).toHaveBeenCalledTimes(1)
})

it('mantém o alvo ao copiar antes da original, recortar na mesma nota e desfazer', () => {
  editor = new Editor({ extensions: editorExtensions(), content: linked + '<p>Fim</p>' })
  const original = editor.state.doc.firstChild!
  editor.view.dispatch(editor.state.tr.insert(0, original).setMeta('paste', true))
  expect(editor.state.doc.firstChild!.attrs.tableId).toBeNull()
  expect(tableAnchorPosition(editor.state.doc, anchor)).toBe(original.nodeSize)
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, original.nodeSize)))
  editor.view.dom.addEventListener('cut', e => { e.preventDefault(); e.stopImmediatePropagation() }, { once: true, capture: true })
  editor.view.dom.dispatchEvent(new Event('cut', { bubbles: true, cancelable: true }))
  editor.view.dispatch(editor.state.tr.deleteSelection())
  expect(() => tableAnchorPosition(editor.state.doc, anchor)).toThrow('já não está')
  editor.view.dispatch(editor.state.tr.insert(0, original).setMeta('paste', true))
  expect(tableAnchorPosition(editor.state.doc, anchor)).toBe(0)
  editor.commands.undo()
  expect(() => tableAnchorPosition(editor.state.doc, anchor)).toThrow('já não está')
  editor.commands.redo()
  expect(tableAnchorPosition(editor.state.doc, anchor)).toBe(0)
})

it('alcança uma tabela aninhada em seção recolhida e recusa identificadores ambíguos', () => {
  editor = new Editor({ extensions: editorExtensions(), content:
    '<h2>Ramo</h2><table><tr><td><p>Antes</p>' + linked + '</td></tr></table><p>Fim</p>' })
  const pos = tableAnchorPosition(editor.state.doc, anchor)
  restoreHeadingFolds(editor.view, [0])
  expect(readHeadingFolds(editor.state)).toEqual([0])
  jumpToTable(editor.view, pos)
  expect(readHeadingFolds(editor.state)).toEqual([])
  expect(editor.state.selection.$from.parent.textContent).toBe('Azul')
  expect(editor.state.selection.empty).toBe(true)
  expect(() => tableAnchorPosition(parseDocument(linked + '\n\n' + linked), anchor)).toThrow('Mais de uma tabela')
})
